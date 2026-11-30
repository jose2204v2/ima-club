'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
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
