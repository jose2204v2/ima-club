'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { TIPOS_INCIDENCIA, ETIQUETA_TIPO_INCIDENCIA, RESOLUCIONES_INCIDENCIA } from '@/utils/incidencias';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Incidencias operativas con enrutamiento automÃ¡tico (Fase 4, v3 Â§3.3 y Â§10).
 *
 * - CapitÃ¡n asignado, armador, agencia o admin abren la incidencia sobre una
 *   reserva que pueden ver (`private.reserva_accesible`).
 * - La incidencia se guarda con el cliente de sesiÃ³n (RLS), pero las
 *   notificaciones internas se crean con la **service role** porque
 *   `notificaciones` solo permite insertar para uno mismo.
 * - El enrutamiento (agencia + armador) queda auditado en
 *   `automatizaciones_log`, asÃ­ el panel admin muestra el evento ARM.
 * - Solo el armador/coordinador (o el admin de plataforma) puede cerrarla,
 *   tal como fija la matriz de permisos de v3 Â§3.3.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador UUID invÃ¡lido'
  );

const TIPOS = TIPOS_INCIDENCIA.map((tipo) => tipo.valor) as [
  (typeof TIPOS_INCIDENCIA)[number]['valor'],
  ...(typeof TIPOS_INCIDENCIA)[number]['valor'][],
];

const RESOLUCIONES = RESOLUCIONES_INCIDENCIA.map((resolucion) => resolucion.valor) as [
  (typeof RESOLUCIONES_INCIDENCIA)[number]['valor'],
  ...(typeof RESOLUCIONES_INCIDENCIA)[number]['valor'][],
];

const abrirIncidenciaSchema = z.object({
  reservaId: uuidSchema,
  tipo: z.enum(TIPOS),
  descripcion: z
    .string()
    .trim()
    .min(5, 'Describe la incidencia con al menos 5 caracteres')
    .max(2000, 'La descripciÃ³n es demasiado larga'),
  esFuerzaMayor: z.boolean().optional().default(false),
  resolucion: z.enum(RESOLUCIONES).default('pendiente'),
});

const resolverIncidenciaSchema = z.object({
  incidenciaId: uuidSchema,
});

export type AbrirIncidenciaInput = z.input<typeof abrirIncidenciaSchema>;
export type ResolverIncidenciaInput = z.input<typeof resolverIncidenciaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' Â· ');
}

function revalidarIncidencias() {
  revalidatePath('/dashboard/operacion');
  revalidatePath('/dashboard/capitan');
  revalidatePath('/dashboard/reservations');
  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard/clients');
}

type DatosReserva = {
  id: string;
  status: string | null;
  fecha: string;
  clave_franja: string;
  barco_id: string | null;
  proposal_id: string | null;
};

/**
 * Abre una incidencia sobre una reserva y avisa a la agencia y al armador.
 */
export async function abrirIncidencia(
  input: AbrirIncidenciaInput
): Promise<ResultadoAccion<{ incidenciaId: string; notificados: number }>> {
  const parsed = abrirIncidenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'SesiÃ³n no vÃ¡lida.' };

  const supabase = await createClient();
  const { reservaId, tipo, descripcion, esFuerzaMayor, resolucion } = parsed.data;

  // El RLS de `reservas` decide si el usuario puede ver la reserva.
  const { data: reserva, error: reservaError } = await supabase
    .from('reservas')
    .select('id, status, fecha, clave_franja, barco_id, proposal_id')
    .eq('id', reservaId)
    .maybeSingle<DatosReserva>();

  if (reservaError) return { ok: false, error: reservaError.message };
  if (!reserva) return { ok: false, error: 'No tienes acceso a esta reserva.' };
  if (reserva.status === 'cancelada') {
    return { ok: false, error: 'La reserva estÃ¡ cancelada: no admite incidencias.' };
  }

  const admin = createAdminClient();

  const [{ data: barco }, { data: propuesta }] = await Promise.all([
    reserva.barco_id
      ? admin.from('barcos').select('nombre, empresa_id').eq('id', reserva.barco_id).maybeSingle()
      : Promise.resolve({ data: null }),
    reserva.proposal_id
      ? admin.from('propuestas').select('agencia_id').eq('id', reserva.proposal_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const empresaArmador = barco?.empresa_id ?? null;
  const empresaAgencia = propuesta?.agencia_id ?? null;

  const esMiembro = contexto.membresias.some(
    (membresia) =>
      membresia.activo &&
      ((empresaArmador !== null && membresia.empresaId === empresaArmador) ||
        (empresaAgencia !== null && membresia.empresaId === empresaAgencia))
  );

  // El capitÃ¡n/tripulaciÃ³n asignado tambiÃ©n puede reportar (v3 Â§3.3 y Â§10).
  const { data: asignacion } = await admin
    .from('asignaciones')
    .select('id')
    .eq('reserva_id', reservaId)
    .eq('usuario_id', contexto.usuarioId)
    .maybeSingle();

  if (!contexto.esAdminPlataforma && !esMiembro && !asignacion) {
    return {
      ok: false,
      error: 'Solo el armador, la agencia o el equipo asignado a la salida pueden abrir la incidencia.',
    };
  }

  const { data: incidencia, error: incidenciaError } = await supabase
    .from('incidencias')
    .insert({
      reservation_id: reservaId,
      usuario_id: contexto.usuarioId,
      description: descripcion,
      tipo,
      es_fuerza_mayor: esFuerzaMayor,
      resolucion,
      status: 'abierta',
    })
    .select('id')
    .single();

  if (incidenciaError) return { ok: false, error: incidenciaError.message };
  if (!incidencia) return { ok: false, error: 'La base de datos no devolviÃ³ la incidencia.' };

  // Enrutamiento automÃ¡tico: agencia propietaria + armador del barco.
  const destinatarios = new Set<string>();
  const empresasAvisar = [empresaAgencia, empresaArmador].filter(
    (empresaId): empresaId is string => Boolean(empresaId)
  );

  for (const empresaId of empresasAvisar) {
    const { data: miembros } = await admin
      .from('membresias')
      .select('usuario_id')
      .eq('empresa_id', empresaId)
      .eq('activo', true);

    (miembros ?? []).forEach((miembro) => {
      if (miembro.usuario_id !== contexto.usuarioId) destinatarios.add(miembro.usuario_id);
    });
  }

  const etiquetaTipo = ETIQUETA_TIPO_INCIDENCIA[tipo];
  const contenido =
    `ðŸš¨ Incidencia ${etiquetaTipo.toLowerCase()}${esFuerzaMayor ? ' (FUERZA MAYOR)' : ''}: ` +
    `${barco?.nombre ?? 'Barco'} Â· ${reserva.fecha} Â· ${reserva.clave_franja}. ` +
    descripcion.slice(0, 240);

  if (destinatarios.size > 0) {
    const { error: notificacionError } = await admin.from('notificaciones').insert(
      [...destinatarios].map((usuarioId) => ({
        usuario_id: usuarioId,
        type: 'incidencia',
        content: contenido,
        is_read: false,
      }))
    );

    if (notificacionError) {
      console.error('Incidencia creada, pero fallÃ³ el enrutamiento de notificaciones:', notificacionError);
    }
  }

  // Traza ARM del enrutamiento (idempotente por id de incidencia).
  await admin.from('automatizaciones_log').insert({
    tipo_evento: 'incidencia_abierta',
    entidad_tipo: 'incidencia',
    entidad_id: incidencia.id,
    estado: 'ejecutado',
    detalle: {
      incidencia_id: incidencia.id,
      reserva_id: reservaId,
      barco: barco?.nombre ?? null,
      fecha: reserva.fecha,
      clave_franja: reserva.clave_franja,
      tipo,
      es_fuerza_mayor: esFuerzaMayor,
      resolucion,
      notificados: destinatarios.size,
    },
  });

  revalidarIncidencias();

  return { ok: true, data: { incidenciaId: incidencia.id, notificados: destinatarios.size } };
}

/**
 * Cierra una incidencia (`status = 'resuelta'`).
 * Solo armador/coordinador o admin de plataforma (v3 Â§3.3).
 */
export async function resolverIncidencia(
  input: ResolverIncidenciaInput
): Promise<ResultadoAccion<{ incidenciaId: string; estado: string; yaResuelta: boolean }>> {
  const parsed = resolverIncidenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'SesiÃ³n no vÃ¡lida.' };

  const supabase = await createClient();
  const { incidenciaId } = parsed.data;

  const { data: incidencia, error: incidenciaError } = await supabase
    .from('incidencias')
    .select('id, reservation_id, status, usuario_id')
    .eq('id', incidenciaId)
    .maybeSingle();

  if (incidenciaError) return { ok: false, error: incidenciaError.message };
  if (!incidencia) return { ok: false, error: 'No tienes acceso a esta incidencia.' };

  if (incidencia.status === 'resuelta') {
    return { ok: true, data: { incidenciaId, estado: 'resuelta', yaResuelta: true } };
  }

  const admin = createAdminClient();
  const { data: reserva } = incidencia.reservation_id
    ? await admin
        .from('reservas')
        .select('id, barco_id')
        .eq('id', incidencia.reservation_id)
        .maybeSingle()
    : { data: null };

  const { data: barco } = reserva?.barco_id
    ? await admin.from('barcos').select('empresa_id').eq('id', reserva.barco_id).maybeSingle()
    : { data: null };

  const membresiaArmador = contexto.membresias.find(
    (membresia) => membresia.activo && membresia.empresaId === barco?.empresa_id
  );

  const puesto = (membresiaArmador?.puesto ?? '').toLowerCase();
  const puedeCerrar =
    contexto.esAdminPlataforma ||
    puesto.includes('coordinador') ||
    puesto.includes('armador') ||
    puesto === 'admin';

  if (!puedeCerrar) {
    return {
      ok: false,
      error: 'Solo el armador o su coordinador pueden cerrar la incidencia.',
    };
  }

  const { error: updateError } = await supabase
    .from('incidencias')
    .update({ status: 'resuelta', resolved_by: contexto.usuarioId })
    .eq('id', incidenciaId);

  if (updateError) return { ok: false, error: updateError.message };

  if (incidencia.usuario_id && incidencia.usuario_id !== contexto.usuarioId) {
    await admin.from('notificaciones').insert({
      usuario_id: incidencia.usuario_id,
      type: 'incidencia_resuelta',
      content: 'âœ… Tu incidencia ha sido marcada como resuelta por el armador.',
      is_read: false,
    });
  }

  await admin.from('automatizaciones_log').insert({
    tipo_evento: 'incidencia_resuelta',
    entidad_tipo: 'incidencia',
    entidad_id: incidenciaId,
    estado: 'ejecutado',
    detalle: {
      incidencia_id: incidenciaId,
      reserva_id: incidencia.reservation_id,
      resuelta_por: contexto.usuarioId,
    },
  });

  revalidarIncidencias();

  return { ok: true, data: { incidenciaId, estado: 'resuelta', yaResuelta: false } };
}


