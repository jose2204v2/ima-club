import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database, Json } from '@/utils/database.types';
import { descargarIcal, diasCubiertosPorEvento, parsearEventosIcs } from '@/utils/ical-entrante';

/**
 * Sincronización ENTRANTE de canales (THE TRIBE Bloque E, 0042).
 * - `canales_feeds_ical`: calendarios `.ics` que publican Click&Boat, Viator o
 *   terceros. THE TRIBE los descarga y bloquea `disponibilidad`.
 * - `reservas_externas`: una fila por reserva/bloqueo externo (origen `ical` o
 *   `webhook`). Cada bloqueo de `disponibilidad` apunta a su fila con
 *   `reserva_externa_id`, así al cancelar se liberan solo esas franjas.
 * - El webhook (`POST /api/canales/reservas`) se autentica con `canales_api_keys`.
 *
 * Los bloqueos externos se guardan con `estado = 'reservado'` y `franja_id`
 * NULL: el índice único `(barco_id, fecha, franja_id)` no choca con las
 * reservas reales, que sí rellenan `franja_id`.
 */

type Admin = SupabaseClient<Database>;

export type FeedEntrante = Database['public']['Tables']['canales_feeds_ical']['Row'];
export type ReservaExterna = Database['public']['Tables']['reservas_externas']['Row'];

export type ResumenFeed = {
  feedId: string;
  nombre: string;
  barcoId: string;
  plataforma: string;
  ok: boolean;
  error: string | null;
  eventos: number;
  bloqueos: number;
  cancelados: number;
};

export type ResumenSincronizacion = {
  feeds: number;
  eventos: number;
  bloqueos: number;
  cancelados: number;
  errores: number;
  detalles: ResumenFeed[];
};

export type ResultadoSincronizacion =
  | { ok: true; resumen: ResumenSincronizacion }
  | { ok: false; error: string };

function hoyISO(): string {
  return new Date().toISOString().slice(0, 10);
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

/** Días naturales entre dos fechas `YYYY-MM-DD` (ambas incluidas), acotado. */
export function diasDelRango(desde: string, hasta: string, maximoDias = 120): string[] {
  const dias: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) return dias;
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [a2, m2, d2] = hasta.split('-').map(Number);
  let cursor = Date.UTC(a1, m1 - 1, d1);
  const fin = Date.UTC(a2, m2 - 1, d2);
  if (!Number.isFinite(cursor) || !Number.isFinite(fin) || cursor > fin) return dias;
  while (cursor <= fin && dias.length < maximoDias) {
    const f = new Date(cursor);
    dias.push(`${f.getUTCFullYear()}-${dosDigitos(f.getUTCMonth() + 1)}-${dosDigitos(f.getUTCDate())}`);
    cursor += 24 * 60 * 60 * 1000;
  }
  return dias;
}

/** Franjas que hay que bloquear: las propias de la empresa mandan sobre el catálogo global. */
async function clavesDeBloqueo(admin: Admin, empresaId: string): Promise<string[]> {
  const { data } = await admin
    .from('franjas_horarias')
    .select('clave, empresa_id')
    .or(`empresa_id.eq.${empresaId},empresa_id.is.null`);
  const propias = new Set<string>();
  const globales = new Set<string>();
  for (const fila of data ?? []) {
    const clave = (fila.clave ?? '').trim();
    if (!clave) continue;
    if (fila.empresa_id === empresaId) propias.add(clave);
    else globales.add(clave);
  }
  return [...(propias.size > 0 ? propias : globales)].sort();
}

/** Marca las franjas de un rango de días como ocupadas por una reserva externa. */
async function aplicarBloqueos(
  admin: Admin,
  datos: { barcoId: string; reservaExternaId: string; dias: string[]; claves: string[] }
): Promise<{ ok: true; filas: number } | { ok: false; error: string }> {
  if (datos.claves.length === 0) {
    return { ok: false, error: 'La empresa no tiene franjas horarias configuradas para bloquear.' };
  }
  const filas = datos.dias.flatMap((fecha) =>
    datos.claves.map((clave_franja) => ({
      barco_id: datos.barcoId,
      fecha,
      clave_franja,
      estado: 'reservado' as const,
      reserva_externa_id: datos.reservaExternaId,
      expires_at: null,
      agencia_reservada_id: null,
    }))
  );
  if (filas.length === 0) return { ok: true, filas: 0 };
  const { data, error } = await admin
    .from('disponibilidad')
    .upsert(filas, { onConflict: 'barco_id,fecha,clave_franja' })
    .select('id');
  if (error) return { ok: false, error: error.message };
  return { ok: true, filas: data?.length ?? 0 };
}

/** Libera las franjas bloqueadas por una reserva externa (cancelación). */
export async function liberarBloqueosDeReserva(admin: Admin, reservaExternaId: string): Promise<number> {
  const { data, error } = await admin
    .from('disponibilidad')
    .delete()
    .eq('reserva_externa_id', reservaExternaId)
    .select('id');
  if (error) return 0;
  return data?.length ?? 0;
}

/** Descarga un feed, guarda sus eventos y bloquea la disponibilidad. */
async function sincronizarUnFeed(admin: Admin, feed: FeedEntrante): Promise<ResumenFeed> {
  const sello = new Date().toISOString();
  const base = { feedId: feed.id, nombre: feed.nombre, barcoId: feed.barco_id, plataforma: feed.plataforma };
  const descarga = await descargarIcal(feed.url_ical);
  if (!descarga.ok) {
    await admin
      .from('canales_feeds_ical')
      .update({ ultima_sincronizacion_el: sello, ultimo_estado: 'error', ultimo_error: descarga.error, updated_at: sello })
      .eq('id', feed.id);
    return { ...base, ok: false, error: descarga.error, eventos: 0, bloqueos: 0, cancelados: 0 };
  }

  const eventos = parsearEventosIcs(descarga.texto);
  const claves = await clavesDeBloqueo(admin, feed.empresa_id);
  const errores: string[] = [];
  const vistos = new Set<string>();
  let bloqueos = 0;
  let cancelados = 0;

  for (const evento of eventos) {
    const dias = diasCubiertosPorEvento(evento);
    if (dias.length === 0) continue;
    const uid = evento.uid.slice(0, 300);
    vistos.add(uid);
    const cancelada = evento.estado === 'cancelado';
    const { data: fila, error } = await admin
      .from('reservas_externas')
      .upsert(
        {
          empresa_id: feed.empresa_id,
          barco_id: feed.barco_id,
          feed_id: feed.id,
          plataforma: feed.plataforma,
          uid_externo: uid,
          resumen: evento.resumen,
          fecha_inicio: dias[0],
          fecha_fin: dias[dias.length - 1],
          hora_inicio: evento.todoElDia ? null : evento.inicio.hora,
          hora_fin: evento.todoElDia ? null : evento.fin.hora,
          clave_franja: claves.length === 1 ? claves[0] : null,
          estado: cancelada ? 'cancelada' : 'confirmada',
          origen: 'ical',
          datos_origen: { ...evento } as unknown as Json,
          updated_at: sello,
        },
        { onConflict: 'barco_id,plataforma,uid_externo' }
      )
      .select('id')
      .single();
    if (error || !fila) {
      errores.push(error?.message ?? 'No se pudo guardar el evento del feed.');
      continue;
    }
    if (cancelada) {
      await liberarBloqueosDeReserva(admin, fila.id);
      cancelados += 1;
      continue;
    }
    const bloqueo = await aplicarBloqueos(admin, {
      barcoId: feed.barco_id,
      reservaExternaId: fila.id,
      dias,
      claves,
    });
    if (!bloqueo.ok) {
      errores.push(bloqueo.error);
      continue;
    }
    bloqueos += bloqueo.filas;
  }

  // Reservas vigentes del feed que ya no están en el .ics: se cancelaron en el canal.
  const { data: vigentes } = await admin
    .from('reservas_externas')
    .select('id, uid_externo')
    .eq('feed_id', feed.id)
    .eq('estado', 'confirmada')
    .gte('fecha_fin', hoyISO());
  for (const previa of vigentes ?? []) {
    if (vistos.has(previa.uid_externo)) continue;
    await admin.from('reservas_externas').update({ estado: 'cancelada', updated_at: sello }).eq('id', previa.id);
    await liberarBloqueosDeReserva(admin, previa.id);
    cancelados += 1;
  }

  const ok = errores.length === 0;
  await admin
    .from('canales_feeds_ical')
    .update({
      ultima_sincronizacion_el: sello,
      ultimo_estado: ok ? 'ok' : 'error',
      ultimo_error: ok ? null : errores.slice(0, 3).join(' · ').slice(0, 500),
      ultimo_resumen: { eventos: eventos.length, bloqueos, cancelados, errores: errores.length } as unknown as Json,
      updated_at: sello,
    })
    .eq('id', feed.id);

  return { ...base, ok, error: ok ? null : (errores[0] ?? null), eventos: eventos.length, bloqueos, cancelados };
}

/** Sincroniza todos los feeds activos de la empresa (o solo uno si se indica `feedId`). */
export async function sincronizarFeedsEmpresa(
  admin: Admin,
  empresaId: string,
  feedId?: string
): Promise<ResultadoSincronizacion> {
  let consulta = admin
    .from('canales_feeds_ical')
    .select('*')
    .eq('empresa_id', empresaId)
    .eq('activo', true)
    .order('created_at', { ascending: true });
  if (feedId) consulta = consulta.eq('id', feedId);
  const { data, error } = await consulta;
  if (error) return { ok: false, error: error.message };
  const feeds = data ?? [];
  if (feeds.length === 0) {
    return {
      ok: false,
      error: feedId
        ? 'Ese calendario entrante no existe o está desactivado.'
        : 'No hay calendarios entrantes activos. Añade el primero para sincronizar.',
    };
  }
  const detalles: ResumenFeed[] = [];
  for (const feed of feeds) detalles.push(await sincronizarUnFeed(admin, feed));
  return {
    ok: true,
    resumen: {
      feeds: detalles.length,
      eventos: detalles.reduce((total, d) => total + d.eventos, 0),
      bloqueos: detalles.reduce((total, d) => total + d.bloqueos, 0),
      cancelados: detalles.reduce((total, d) => total + d.cancelados, 0),
      errores: detalles.filter((d) => !d.ok).length,
      detalles,
    },
  };
}

/**
 * Sincroniza TODOS los feeds activos de la plataforma (cron de plataforma 0043,
 * `pg_cron` cada 5 minutos vía `POST /api/canales/sincronizar` con el secreto
 * `CRON_SECRET`). Si no hay feeds activos devuelve resumen vacío en vez de error.
 */
export async function sincronizarTodosLosFeeds(admin: Admin): Promise<ResultadoSincronizacion> {
  const { data, error } = await admin
    .from('canales_feeds_ical')
    .select('*')
    .eq('activo', true)
    .order('created_at', { ascending: true });
  if (error) return { ok: false, error: error.message };
  const feeds = data ?? [];
  const detalles: ResumenFeed[] = [];
  for (const feed of feeds) detalles.push(await sincronizarUnFeed(admin, feed));
  return {
    ok: true,
    resumen: {
      feeds: detalles.length,
      eventos: detalles.reduce((total, d) => total + d.eventos, 0),
      bloqueos: detalles.reduce((total, d) => total + d.bloqueos, 0),
      cancelados: detalles.reduce((total, d) => total + d.cancelados, 0),
      errores: detalles.filter((d) => !d.ok).length,
      detalles,
    },
  };
}

/** Cancela las reservas externas vivas de un feed y libera sus bloqueos. */
export async function cancelarReservasDeFeed(admin: Admin, feedId: string): Promise<number> {
  const sello = new Date().toISOString();
  const { data } = await admin
    .from('reservas_externas')
    .select('id')
    .eq('feed_id', feedId)
    .eq('estado', 'confirmada');
  let canceladas = 0;
  for (const fila of data ?? []) {
    await admin.from('reservas_externas').update({ estado: 'cancelada', updated_at: sello }).eq('id', fila.id);
    await liberarBloqueosDeReserva(admin, fila.id);
    canceladas += 1;
  }
  return canceladas;
}

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const fechaRe = /^\d{4}-\d{2}-\d{2}$/;
const horaRe = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

/** Cuerpo del webhook `POST /api/canales/reservas` (validado con Zod). */
export const reservaExternaWebhookSchema = z.object({
  uid_externo: z.string().trim().min(1, 'uid_externo es obligatorio').max(300, 'uid_externo demasiado largo'),
  barco_id: z.string().regex(uuidRe, 'barco_id debe ser un UUID'),
  plataforma: z.string().trim().min(1).max(60).optional(),
  resumen: z.string().trim().max(200).optional(),
  cliente_nombre: z.string().trim().max(160).optional(),
  cliente_email: z.string().trim().max(200).optional(),
  fecha_inicio: z.string().regex(fechaRe, 'fecha_inicio debe ser AAAA-MM-DD'),
  fecha_fin: z.string().regex(fechaRe, 'fecha_fin debe ser AAAA-MM-DD').optional(),
  hora_inicio: z.string().regex(horaRe, 'hora_inicio debe ser HH:MM').optional(),
  hora_fin: z.string().regex(horaRe, 'hora_fin debe ser HH:MM').optional(),
  clave_franja: z.string().trim().min(1).max(120).optional(),
  importe: z.coerce.number().min(0, 'importe no puede ser negativo').max(999_999).optional(),
  moneda: z.string().trim().length(3, 'moneda debe ser un código de 3 letras').optional(),
  estado: z.enum(['confirmada', 'cancelada']).optional(),
});
export type ReservaExternaWebhookInput = z.infer<typeof reservaExternaWebhookSchema>;

export type ReservaExternaAplicada = {
  id: string;
  barco_id: string;
  plataforma: string;
  uid_externo: string;
  estado: 'confirmada' | 'cancelada';
  fecha_inicio: string;
  fecha_fin: string;
  franjas: string[];
  bloqueos: number;
};

export type ResultadoWebhook =
  | { ok: true; data: ReservaExternaAplicada }
  | { ok: false; error: string; estadoHttp: number };

/**
 * Alta o cancelación de una reserva externa desde el webhook del canal:
 * guarda `reservas_externas` y bloquea (o libera) la disponibilidad del barco.
 */
export async function aplicarReservaExternaWebhook(
  admin: Admin,
  empresaId: string,
  entrada: ReservaExternaWebhookInput
): Promise<ResultadoWebhook> {
  const { data: barco } = await admin
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', entrada.barco_id)
    .maybeSingle();
  if (!barco || barco.empresa_id !== empresaId) {
    return { ok: false, error: 'El barco no existe o no pertenece a la empresa de la API key.', estadoHttp: 404 };
  }

  const dias = diasDelRango(entrada.fecha_inicio, entrada.fecha_fin ?? entrada.fecha_inicio);
  if (dias.length === 0) {
    return { ok: false, error: 'Rango de fechas no válido: fecha_fin no puede ser anterior a fecha_inicio.', estadoHttp: 400 };
  }

  const configuradas = await clavesDeBloqueo(admin, empresaId);
  const pedida = entrada.clave_franja?.trim() || null;
  if (pedida && configuradas.length > 0 && !configuradas.includes(pedida)) {
    return { ok: false, error: `clave_franja «${pedida}» no existe en las franjas de la empresa.`, estadoHttp: 400 };
  }
  const claves = pedida ? [pedida] : configuradas;
  const estado = entrada.estado ?? 'confirmada';
  const plataforma = entrada.plataforma?.trim() || 'Canal externo';
  const sello = new Date().toISOString();

  const { data: fila, error } = await admin
    .from('reservas_externas')
    .upsert(
      {
        empresa_id: empresaId,
        barco_id: barco.id,
        feed_id: null,
        plataforma,
        uid_externo: entrada.uid_externo,
        resumen: entrada.resumen ?? null,
        cliente_nombre: entrada.cliente_nombre ?? null,
        cliente_email: entrada.cliente_email ?? null,
        fecha_inicio: dias[0],
        fecha_fin: dias[dias.length - 1],
        hora_inicio: entrada.hora_inicio ?? null,
        hora_fin: entrada.hora_fin ?? null,
        clave_franja: pedida,
        importe: entrada.importe ?? null,
        moneda: (entrada.moneda ?? 'EUR').toUpperCase(),
        estado,
        origen: 'webhook',
        datos_origen: entrada as unknown as Json,
        updated_at: sello,
      },
      { onConflict: 'barco_id,plataforma,uid_externo' }
    )
    .select('id')
    .single();
  if (error || !fila) {
    return { ok: false, error: error?.message ?? 'No se pudo guardar la reserva externa.', estadoHttp: 500 };
  }

  const base = {
    id: fila.id,
    barco_id: barco.id,
    plataforma,
    uid_externo: entrada.uid_externo,
    estado,
    fecha_inicio: dias[0],
    fecha_fin: dias[dias.length - 1],
    franjas: claves,
  };

  if (estado === 'cancelada') {
    await liberarBloqueosDeReserva(admin, fila.id);
    return { ok: true, data: { ...base, bloqueos: 0 } };
  }

  const bloqueo = await aplicarBloqueos(admin, { barcoId: barco.id, reservaExternaId: fila.id, dias, claves });
  if (!bloqueo.ok) return { ok: false, error: bloqueo.error, estadoHttp: 400 };
  return { ok: true, data: { ...base, bloqueos: bloqueo.filas } };
}

/* -------------------------------------------------------------------------- */
/* Importador manual de `.ics` (Brief v1.0)                                    */
/* -------------------------------------------------------------------------- */

export type ResultadoImportacionIcs = {
  ok: boolean;
  error: string | null;
  eventos: number;
  bloqueos: number;
  omitidos: number;
};

/**
 * Importa un `.ics` pegado o subido a mano desde `/dashboard/canales`: guarda
 * una `reservas_externas` por evento (`origen = 'ical'`, `feed_id` NULL y la
 * plataforma indicada, por defecto `ical_manual`) y bloquea `disponibilidad` en
 * los días que ocupa cada evento. Los cancelados liberan sus bloqueos.
 */
export async function importarIcsManual(
  admin: Admin,
  datos: { empresaId: string; barcoId: string; plataforma: string; texto: string }
): Promise<ResultadoImportacionIcs> {
  const plataforma = datos.plataforma.trim().slice(0, 80) || 'ical_manual';
  const eventos = parsearEventosIcs(datos.texto);
  if (eventos.length === 0) {
    return {
      ok: false,
      error: 'El contenido no tiene ningún evento (VEVENT) válido.',
      eventos: 0,
      bloqueos: 0,
      omitidos: 0,
    };
  }

  const claves = await clavesDeBloqueo(admin, datos.empresaId);
  const sello = new Date().toISOString();
  let eventosImportados = 0;
  let bloqueos = 0;
  let omitidos = 0;
  let primerError: string | null = null;

  for (const evento of eventos) {
    const dias = diasCubiertosPorEvento(evento);
    if (dias.length === 0) {
      omitidos += 1;
      continue;
    }
    const uid = evento.uid.slice(0, 300);
    const cancelada = evento.estado === 'cancelado';
    const { data: fila, error } = await admin
      .from('reservas_externas')
      .upsert(
        {
          empresa_id: datos.empresaId,
          barco_id: datos.barcoId,
          feed_id: null,
          plataforma,
          uid_externo: uid,
          resumen: evento.resumen,
          fecha_inicio: dias[0],
          fecha_fin: dias[dias.length - 1],
          hora_inicio: evento.todoElDia ? null : evento.inicio.hora,
          hora_fin: evento.todoElDia ? null : evento.fin.hora,
          clave_franja: claves.length === 1 ? claves[0] : null,
          estado: cancelada ? 'cancelada' : 'confirmada',
          origen: 'ical',
          datos_origen: { ...evento } as unknown as Json,
          updated_at: sello,
        },
        { onConflict: 'barco_id,plataforma,uid_externo' }
      )
      .select('id')
      .single();
    if (error || !fila) {
      omitidos += 1;
      primerError = primerError ?? (error?.message ?? 'No se pudo guardar el evento importado.');
      continue;
    }
    eventosImportados += 1;
    if (cancelada) {
      await liberarBloqueosDeReserva(admin, fila.id);
      continue;
    }
    const bloqueo = await aplicarBloqueos(admin, {
      barcoId: datos.barcoId,
      reservaExternaId: fila.id,
      dias,
      claves,
    });
    if (!bloqueo.ok) {
      primerError = primerError ?? bloqueo.error;
      continue;
    }
    bloqueos += bloqueo.filas;
  }

  return { ok: primerError === null, error: primerError, eventos: eventosImportados, bloqueos, omitidos };
}
