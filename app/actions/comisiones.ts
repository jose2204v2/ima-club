'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { ERROR_PUESTO_SIN_PERMISO, contextoPuedeMutarFinanzas } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Liquidación manual de comisiones en dos pasos (v3 §3.3 y §7):
 *   1. El armador la marca como `pagada_armador` (fecha + referencia).
 *   2. La agencia confirma la recepción → `estado = 'pagada'`.
 *
 * La RLS de `comisiones` deja verlas a las dos partes de la reserva; el rol se
 * comprueba aquí contra `comisiones.owner_id` (armador) y `agency_id` (agencia).
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de comisión inválido'
  );

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD');

const marcarPagadaSchema = z.object({
  comisionId: uuidSchema,
  fecha: fechaSchema,
  referencia: z
    .string()
    .trim()
    .min(3, 'Indica una referencia del pago (transferencia, Bizum…)')
    .max(120, 'La referencia es demasiado larga'),
});

const confirmarRecibidaSchema = z.object({
  comisionId: uuidSchema,
});

export type MarcarPagadaInput = z.input<typeof marcarPagadaSchema>;
export type ConfirmarRecibidaInput = z.input<typeof confirmarRecibidaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Fecha del pago (mediodía UTC para evitar saltos de día). */
function fechaAPago(fecha: string): string {
  return `${fecha}T12:00:00.000Z`;
}

/**
 * El armador marca su comisión como pagada a la agencia (v3 §7).
 */
export async function marcarComisionPagadaArmador(
  input: MarcarPagadaInput
): Promise<ResultadoAccion<{ comisionId: string; estado: 'pagada_armador' }>> {
  const parsed = marcarPagadaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionId, fecha, referencia } = parsed.data;

  // Fase 8: liquidar una comisión es una mutación financiera; el comercial y la
  // tripulación quedan fuera aunque pertenezcan a la empresa.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .eq('id', comisionId)
    .maybeSingle();

  if (comisionError) return { ok: false, error: comisionError.message };
  if (!comision) return { ok: false, error: 'No tienes acceso a esta comisión.' };

  const esArmador = contexto.membresias.some((m) => m.empresaId === comision.owner_id);
  if (!esArmador) {
    return { ok: false, error: 'Solo el armador que debe la comisión puede marcarla como pagada.' };
  }

  if (comision.estado === 'pagada') {
    return { ok: false, error: 'La agencia ya confirmó esta comisión como recibida.' };
  }
  if (comision.estado !== 'pendiente') {
    return { ok: false, error: `La comisión está en estado "${comision.estado}".` };
  }

  const { error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
    })
    .eq('id', comisionId)
    .eq('estado', 'pendiente');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return { ok: true, data: { comisionId, estado: 'pagada_armador' } };
}

/**
 * La agencia confirma que ha recibido la comisión → `estado = 'pagada'` (v3 §7).
 */
export async function confirmarComisionRecibida(
  input: ConfirmarRecibidaInput
): Promise<ResultadoAccion<{ comisionId: string; estado: 'pagada' }>> {
  const parsed = confirmarRecibidaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionId } = parsed.data;

  // Fase 8: confirmar la recepción de una comisión es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .eq('id', comisionId)
    .maybeSingle();

  if (comisionError) return { ok: false, error: comisionError.message };
  if (!comision) return { ok: false, error: 'No tienes acceso a esta comisión.' };

  const esAgencia = contexto.membresias.some((m) => m.empresaId === comision.agency_id);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede confirmarla.' };
  }

  if (comision.estado !== 'pagada_armador') {
    return {
      ok: false,
      error: 'El armador todavía no ha marcado esta comisión como pagada.',
    };
  }

  const { error } = await supabase
    .from('comisiones')
    .update({ estado: 'pagada', confirmada_el: new Date().toISOString() })
    .eq('id', comisionId)
    .eq('estado', 'pagada_armador');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return { ok: true, data: { comisionId, estado: 'pagada' } };
}
const loteSchema = z.object({
  comisionesIds: z
    .array(uuidSchema)
    .min(1, 'Selecciona al menos una comisión')
    .max(200, 'Demasiadas comisiones en un solo lote'),
  fecha: fechaSchema,
  referencia: z
    .string()
    .trim()
    .min(3, 'Indica una referencia del pago (transferencia, Bizum…)')
    .max(120, 'La referencia es demasiado larga'),
});

const loteConfirmarSchema = z.object({
  comisionesIds: z
    .array(uuidSchema)
    .min(1, 'Selecciona al menos una comisión')
    .max(200, 'Demasiadas comisiones en un solo lote'),
});

export type MarcarLoteInput = z.input<typeof loteSchema>;
export type ConfirmarLoteInput = z.input<typeof loteConfirmarSchema>;

type ComisionLote = {
  id: string;
  owner_id: string | null;
  agency_id: string | null;
  estado: string;
};

/**
 * Carga las comisiones del lote y comprueba que **todas** pertenecen a la misma
 * parte (armador o agencia) del usuario. Es la barrera que impide mezclar
 * cuentas de armadores distintos en una sola liquidación.
 */
async function cargarLote(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ids: string[],
  lado: 'armador' | 'agencia'
): Promise<{ ok: true; filas: ComisionLote[]; empresaId: string } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .in('id', ids);

  if (error) return { ok: false, error: error.message };

  const filas = (data ?? []) as ComisionLote[];
  if (filas.length !== ids.length) {
    return { ok: false, error: 'Alguna de las comisiones seleccionadas no está disponible.' };
  }

  const columna = lado === 'armador' ? 'owner_id' : 'agency_id';
  const empresas = new Set(filas.map((fila) => fila[columna]));

  if (empresas.size !== 1 || empresas.has(null)) {
    return {
      ok: false,
      error:
        lado === 'armador'
          ? 'Solo puedes liquidar comisiones de un mismo armador a la vez.'
          : 'Solo puedes confirmar comisiones de una misma agencia a la vez.',
    };
  }

  return { ok: true, filas, empresaId: [...empresas][0] as string };
}

/**
 * El armador liquida **un bloque mensual completo** (o una comisión suelta) de
 * un único armador: pasa sus comisiones `pendiente` a `pagada_armador` con fecha
 * y referencia (v3 §7).
 */
export async function marcarComisionesPagadasArmador(
  input: MarcarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds, fecha, referencia } = parsed.data;

  const lote = await cargarLote(supabase, comisionesIds, 'armador');
  if (!lote.ok) return lote;

  // Fase 8: bloque mensual de comisiones = mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const esArmador = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esArmador) {
    return { ok: false, error: 'Solo el armador que debe la comisión puede liquidarla.' };
  }

  const pendientes = lote.filas.filter((fila) => fila.estado === 'pendiente').map((fila) => fila.id);
  if (pendientes.length === 0) {
    return { ok: false, error: 'Todas las comisiones seleccionadas ya estaban liquidadas.' };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
    })
    .in('id', pendientes)
    .eq('estado', 'pendiente')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}

/**
 * La agencia declara que el armador le pagó lo debido aunque él no lo hubiera
 * marcado: deja constancia con fecha y referencia y lo marca `pagada_armador`
 * (`declarada_por_agencia = true`) para poder confirmarlo a continuación.
 */
export async function declararCobroArmadorAgencia(
  input: MarcarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds, fecha, referencia } = parsed.data;

  const lote = await cargarLote(supabase, comisionesIds, 'agencia');
  if (!lote.ok) return lote;

  // Fase 8: declarar un cobro es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const esAgencia = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede declarar el cobro.' };
  }

  const pendientes = lote.filas.filter((fila) => fila.estado === 'pendiente').map((fila) => fila.id);
  if (pendientes.length === 0) {
    return { ok: false, error: 'No hay comisiones pendientes que declarar en esta selección.' };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
      declarada_por_agencia: true,
    })
    .in('id', pendientes)
    .eq('estado', 'pendiente')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}

/**
 * La agencia confirma la recepción de un bloque mensual completo (o de una
 * comisión suelta): `pagada_armador` → `pagada` (v3 §7).
 */
export async function confirmarComisionesRecibidas(
  input: ConfirmarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteConfirmarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds } = parsed.data;

  // Fase 8: confirmar comisiones recibidas es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const lote = await cargarLote(supabase, comisionesIds, 'agencia');
  if (!lote.ok) return lote;

  const esAgencia = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede confirmarla.' };
  }

  const declaradas = lote.filas
    .filter((fila) => fila.estado === 'pagada_armador')
    .map((fila) => fila.id);

  if (declaradas.length === 0) {
    return {
      ok: false,
      error: 'El armador todavía no ha marcado esas comisiones como pagadas.',
    };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({ estado: 'pagada', confirmada_el: new Date().toISOString() })
    .in('id', declaradas)
    .eq('estado', 'pagada_armador')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}


