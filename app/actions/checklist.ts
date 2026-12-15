'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Checklist de preparación del día anterior y extras incluidos por barco
 * (THE TRIBE 0036).
 *
 * La sincronización de `reserva_checklist_items` es automática por triggers
 * (`private.sincronizar_checklist_reserva`): incluidos del barco
 * (`barco_incluidos`) + extras de la reserva (`lineas_reserva` tipo `extra`
 * con `referencia_id`). Aquí solo se gestiona:
 *  - `guardarIncluidosBarco`: qué gratuitos van incluidos de serie en el barco
 *    (solo la empresa armadora del barco o admin de plataforma).
 *  - `marcarChecklist`: completar/descompletar un ítem con quién y cuándo.
 *    El RLS de `reserva_checklist_items` limita la escritura a la tripulación
 *    asignada, a la empresa del barco y a la agencia de la reserva.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const incluidosSchema = z.object({
  barcoId: uuidSchema,
  extraIds: z.array(uuidSchema).max(200),
});

const marcarSchema = z.object({
  itemId: uuidSchema,
  completado: z.boolean(),
});

export type GuardarIncluidosInput = z.input<typeof incluidosSchema>;
export type MarcarChecklistInput = z.input<typeof marcarSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/**
 * Sustituye el conjunto de extras gratuitos incluidos de serie en un barco.
 * Valida que el barco sea de la empresa activa (o admin) y que todos los
 * extras existan, estén activos y sean gratuitos. El trigger de
 * `barco_incluidos` propaga el cambio a las reservas futuras/pendientes.
 */
export async function guardarIncluidosBarco(
  input: GuardarIncluidosInput
): Promise<ResultadoAccion<{ barcoId: string; incluidos: number }>> {
  const parsed = incluidosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { barcoId, extraIds } = parsed.data;

  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco) return { ok: false, error: 'No tienes acceso a este barco.' };

  const esDeMiEmpresa = contexto.membresias.some((m) => m.empresaId === barco.empresa_id);
  if (!esDeMiEmpresa && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo el armador puede definir los incluidos de su barco.' };
  }

  const unicos = Array.from(new Set(extraIds));

  if (unicos.length > 0) {
    const { data: extras, error: extrasError } = await supabase
      .from('extras')
      .select('id, es_gratuito, is_active')
      .in('id', unicos);

    if (extrasError) return { ok: false, error: extrasError.message };
    if (!extras || extras.length !== unicos.length) {
      return { ok: false, error: 'Alguno de los extras seleccionados no existe.' };
    }
    const noValido = extras.find((extra) => extra.es_gratuito !== true || extra.is_active === false);
    if (noValido) {
      return {
        ok: false,
        error: 'Solo puedes incluir extras gratuitos y activos: marca primero el extra como gratuito en Mis extras.',
      };
    }
  }

  const { error: deleteError } = await supabase
    .from('barco_incluidos')
    .delete()
    .eq('barco_id', barcoId);

  if (deleteError) return { ok: false, error: deleteError.message };

  if (unicos.length > 0) {
    const { error: insertError } = await supabase.from('barco_incluidos').insert(
      unicos.map((extraId) => ({ barco_id: barcoId, extra_id: extraId }))
    );
    if (insertError) return { ok: false, error: insertError.message };
  }

  revalidatePath('/dashboard/boats');
  revalidatePath('/dashboard/capitan');
  revalidatePath('/dashboard/reservations');

  return { ok: true, data: { barcoId, incluidos: unicos.length } };
}

/**
 * Completa o descompleta un ítem de la checklist de una reserva.
 * Al completar se guarda quién (`completado_por` = usuario interno) y cuándo
 * (`completado_el`); al descompletar ambos quedan a null.
 */
export async function marcarChecklist(
  input: MarcarChecklistInput
): Promise<ResultadoAccion<{ itemId: string; completado: boolean }>> {
  const parsed = marcarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { itemId, completado } = parsed.data;

  const { data: item, error: itemError } = await supabase
    .from('reserva_checklist_items')
    .select('id')
    .eq('id', itemId)
    .maybeSingle();

  if (itemError) return { ok: false, error: itemError.message };
  if (!item) {
    return {
      ok: false,
      error: 'No tienes acceso a este ítem de la checklist (¿eres tripulación asignada?).',
    };
  }

  const { error } = await supabase
    .from('reserva_checklist_items')
    .update({
      completado,
      completado_por: completado ? contexto.usuarioId : null,
      completado_el: completado ? new Date().toISOString() : null,
    })
    .eq('id', itemId);

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: { itemId, completado } };
}
