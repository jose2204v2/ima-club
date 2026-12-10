import { NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/utils/database.types';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  enviarRecordatorioPreCharter24h,
  enviarSeguimientoPostCharter24h,
  type ResultadoEmail,
} from '@/utils/emails';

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

    const [preRes, postRes] = await Promise.all([
      admin.from('reservas').select('id').eq('status', 'confirmada').eq('fecha', manana),
      admin.from('reservas').select('id').eq('status', 'completada').eq('fecha', ayer),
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

    eventos.push(
      ...eventosRecordatorio.map((evento) => ({ ...evento, tipo: TIPO_RECORDATORIO })),
      ...eventosSeguimiento.map((evento) => ({ ...evento, tipo: TIPO_SEGUIMIENTO }))
    );

    return NextResponse.json({
      ok: true,
      fechas: { hoy, manana, ayer },
      recordatorios,
      seguimiento,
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

