import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/utils/database.types';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  enviarAlertaInternaPreEmbarque,
  enviarPreEmbarque48h,
  enviarRecordatorioPreCharter24h,
  enviarSeguimientoPostCharter24h,
  type ResultadoEmail,
} from '@/utils/emails';
import { HORAS_ALERTA_24H, HORAS_PREEMBARQUE_48H, ventanaSalidas } from '@/utils/brief-v1';

/**
 * Endpoint cron del motor ARM (Fase 4, v3 §11).
 *
 * - **24 h antes**: reservas `confirmada` que salen mañana → recordatorio con
 *   puerto, horario, saldo pendiente a abonar en puerto y pase QR.
 * - **24 h después**: reservas `completada` de ayer → agradecimiento e
 *   invitación a valorar la experiencia.
 *
 * Idempotencia: cada envío se "reclama" insertando en `automatizaciones_log`
 * con `estado = 'pendiente'`. El índice único `(tipo_evento, entidad_id)` hace
 * que un segundo cron no pueda reclamar la misma reserva. Si el envío falla, la
 * fila queda en `error` y se reintenta en la siguiente ejecución.
 *
 * Autenticación: `Authorization: Bearer ${CRON_SECRET}` cuando existe el
 * secreto (Vercel lo envía automáticamente) o sesión de admin de plataforma.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const TIPO_RECORDATORIO = 'recordatorio_pre_charter_24h';
const TIPO_SEGUIMIENTO = 'seguimiento_post_charter_24h';
/** Brief Técnico v1.0: pre-embarque a T-48h y alerta interna a T-24h. */
const TIPO_PREEMBARQUE = 'pre_embarque_48h';
const TIPO_ALERTA_PREEMBARQUE = 'alerta_preembarque_24h';

type Cliente = SupabaseClient<Database>;
type Contadores = { enviados: number; omitidos: number; errores: number };
type Evento = { reservaId: string; estado: string; motivo: string | null };

/** Fecha `YYYY-MM-DD` de hoy en Europe/Madrid (independiente de la TZ del servidor). */
function fechaMadridHoy(): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';

  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

/** Desplaza una fecha ISO `YYYY-MM-DD` sin depender de la zona horaria. */
function desplazarFecha(fecha: string, dias: number): string {
  const base = new Date(`${fecha}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

async function autorizado(request: Request): Promise<boolean> {
  const secreto = process.env.CRON_SECRET?.trim();
  if (secreto) {
    return request.headers.get('authorization') === `Bearer ${secreto}`;
  }

  try {
    const contexto = await obtenerContextoSesion();
    return Boolean(contexto?.esAdminPlataforma);
  } catch {
    return false;
  }
}

/** Reclama la reserva para este tipo de evento; `null` si ya se ejecutó antes. */
async function reclamarEnvio(
  admin: Cliente,
  tipoEvento: string,
  reservaId: string
): Promise<string | null> {
  const { data, error } = await admin
    .from('automatizaciones_log')
    .insert({
      tipo_evento: tipoEvento,
      entidad_tipo: 'reserva',
      entidad_id: reservaId,
      estado: 'pendiente',
      detalle: { reserva_id: reservaId, origen: 'cron/arm-emails' },
    })
    .select('id')
    .maybeSingle();

  if (error) {
    if (error.code === '23505') return null; // ya reclamado por otra ejecución
    throw new Error(error.message);
  }

  return data?.id ?? null;
}

async function procesarLote(
  admin: Cliente,
  tipoEvento: string,
  reservaIds: string[],
  enviar: (reservaId: string) => Promise<ResultadoEmail>,
  contadores: Contadores,
  eventos: Evento[]
): Promise<void> {
  for (const reservaId of reservaIds) {
    let logId: string | null = null;

    try {
      logId = await reclamarEnvio(admin, tipoEvento, reservaId);
    } catch (error) {
      console.error(`No se pudo reclamar ${tipoEvento} de ${reservaId}:`, error);
      contadores.errores += 1;
      continue;
    }

    if (!logId) {
      contadores.omitidos += 1;
      continue;
    }

    const resultado = await enviar(reservaId);

    await admin
      .from('automatizaciones_log')
      .update({
        estado: resultado.enviado ? 'ejecutado' : 'error',
        destinatario_email: resultado.destinatario ?? null,
        detalle: {
          reserva_id: reservaId,
          origen: 'cron/arm-emails',
          email_id: resultado.id ?? null,
          motivo: resultado.motivo ?? null,
        },
      })
      .eq('id', logId);

    if (resultado.enviado) contadores.enviados += 1;
    else contadores.errores += 1;

    eventos.push({
      reservaId,
      estado: resultado.enviado ? 'ejecutado' : 'error',
      motivo: resultado.motivo ?? null,
    });
  }
}

/** Fecha `YYYY-MM-DD` de un sello ISO (las fechas de salida son `date`). */
function fechaDeSello(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * Qué le falta al pre-embarque de una reserva (Brief Técnico v1.0): contrato
 * firmado y lista de pasajeros. Lista vacía = pre-embarque completo.
 */
async function pendientesPreEmbarque(admin: Cliente, reservaId: string): Promise<string[]> {
  const [contratos, pasajeros] = await Promise.all([
    admin
      .from('reserva_contratos')
      .select('id')
      .eq('reserva_id', reservaId)
      .not('firmado_en', 'is', null)
      .limit(1),
    admin.from('pasajeros').select('id').eq('reserva_id', reservaId).limit(1),
  ]);

  const pendientes: string[] = [];
  if (!contratos.data || contratos.data.length === 0) pendientes.push('Contrato sin firmar');
  if (!pasajeros.data || pasajeros.data.length === 0) pendientes.push('Lista de pasajeros vacía');
  return pendientes;
}

export async function GET(request: Request) {
  if (!(await autorizado(request))) {
    return NextResponse.json({ ok: false, error: 'No autorizado' }, { status: 401 });
  }

  // Fase 10: ya no se exige la clave global del entorno. Cada envío resuelve
  // la clave de su empresa (propia o respaldo global) y degradando a
  // `{ enviado: false, motivo }` si ninguna está configurada.

  try {
    const admin = createAdminClient();
    const hoy = fechaMadridHoy();
    const manana = desplazarFecha(hoy, 1);
    const ayer = desplazarFecha(hoy, -1);

    // Los envíos fallidos se reintentan en la siguiente pasada diaria.
    await admin
      .from('automatizaciones_log')
      .delete()
      .in('tipo_evento', [TIPO_RECORDATORIO, TIPO_SEGUIMIENTO])
      .eq('estado', 'error');

    // 0051: los recordatorios y seguimientos solo aplican a reservas vivas; las
    // históricas importadas del PDF (`es_historica = true`) nunca reciben emails.
    const [preRes, postRes] = await Promise.all([
      admin
        .from('reservas')
        .select('id')
        .eq('status', 'confirmada')
        .eq('fecha', manana)
        .eq('es_historica', false),
      admin
        .from('reservas')
        .select('id')
        .eq('status', 'completada')
        .eq('fecha', ayer)
        .eq('es_historica', false),
    ]);

    if (preRes.error) throw new Error(preRes.error.message);
    if (postRes.error) throw new Error(postRes.error.message);

    const recordatorios: Contadores = { enviados: 0, omitidos: 0, errores: 0 };
    const seguimiento: Contadores = { enviados: 0, omitidos: 0, errores: 0 };
    const eventos: Array<Evento & { tipo: string }> = [];

    const eventosRecordatorio: Evento[] = [];
    await procesarLote(
      admin,
      TIPO_RECORDATORIO,
      (preRes.data ?? []).map((reserva) => reserva.id),
      enviarRecordatorioPreCharter24h,
      recordatorios,
      eventosRecordatorio
    );

    const eventosSeguimiento: Evento[] = [];
    await procesarLote(
      admin,
      TIPO_SEGUIMIENTO,
      (postRes.data ?? []).map((reserva) => reserva.id),
      enviarSeguimientoPostCharter24h,
      seguimiento,
      eventosSeguimiento
    );

    // Brief Técnico v1.0 · pre-embarque T-48h: contrato + lista de pasajeros.
    const ahora = new Date();
    const ventana48 = ventanaSalidas(ahora, HORAS_PREEMBARQUE_48H);
    const ventana24 = ventanaSalidas(ahora, HORAS_ALERTA_24H);

    const [preembarqueRes, alertaRes] = await Promise.all([
      admin
        .from('reservas')
        .select('id')
        .eq('status', 'confirmada')
        .eq('es_historica', false)
        .is('preembarque_48h_el', null)
        .gte('fecha', fechaDeSello(ventana48.desde))
        .lte('fecha', fechaDeSello(ventana48.hasta)),
      admin
        .from('reservas')
        .select('id')
        .eq('status', 'confirmada')
        .eq('es_historica', false)
        .is('alerta_24h_el', null)
        .gte('fecha', fechaDeSello(ventana24.desde))
        .lte('fecha', fechaDeSello(ventana24.hasta)),
    ]);

    if (preembarqueRes.error) throw new Error(preembarqueRes.error.message);
    if (alertaRes.error) throw new Error(alertaRes.error.message);

    const preembarque: Contadores = { enviados: 0, omitidos: 0, errores: 0 };
    const alertas: Contadores = { enviados: 0, omitidos: 0, errores: 0 };
    const eventosPreembarque: Evento[] = [];
    const eventosAlerta: Evento[] = [];

    for (const reserva of preembarqueRes.data ?? []) {
      const resultado = await enviarPreEmbarque48h(reserva.id);

      if (!resultado.enviado) {
        preembarque.errores += 1;
        eventosPreembarque.push({
          reservaId: reserva.id,
          estado: 'error',
          motivo: resultado.motivo ?? null,
        });
        continue;
      }

      await admin
        .from('reservas')
        .update({ preembarque_48h_el: new Date().toISOString() })
        .eq('id', reserva.id);

      preembarque.enviados += 1;
      eventosPreembarque.push({ reservaId: reserva.id, estado: 'ejecutado', motivo: null });
    }

    for (const reserva of alertaRes.data ?? []) {
      const pendientes = await pendientesPreEmbarque(admin, reserva.id);
      if (pendientes.length === 0) {
        alertas.omitidos += 1;
        continue;
      }

      const resultado = await enviarAlertaInternaPreEmbarque(reserva.id, pendientes);

      if (!resultado.enviado) {
        alertas.errores += 1;
        eventosAlerta.push({
          reservaId: reserva.id,
          estado: 'error',
          motivo: resultado.motivo ?? null,
        });
        continue;
      }

      await admin
        .from('reservas')
        .update({ alerta_24h_el: new Date().toISOString() })
        .eq('id', reserva.id);

      alertas.enviados += 1;
      eventosAlerta.push({
        reservaId: reserva.id,
        estado: 'ejecutado',
        motivo: pendientes.join(' · '),
      });
    }

    eventos.push(
      ...eventosRecordatorio.map((evento) => ({ ...evento, tipo: TIPO_RECORDATORIO })),
      ...eventosSeguimiento.map((evento) => ({ ...evento, tipo: TIPO_SEGUIMIENTO })),
      ...eventosPreembarque.map((evento) => ({ ...evento, tipo: TIPO_PREEMBARQUE })),
      ...eventosAlerta.map((evento) => ({ ...evento, tipo: TIPO_ALERTA_PREEMBARQUE }))
    );

    return NextResponse.json({
      ok: true,
      fechas: { hoy, manana, ayer },
      recordatorios,
      seguimiento,
      preembarque,
      alertas,
      eventos,
    });
  } catch (error) {
    console.error('Cron ARM falló:', error);
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : 'Error desconocido en el cron ARM',
      },
      { status: 500 }
    );
  }
}

