'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { tieneTipo } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Presentación propia de la agencia por barco (Bloque 1 de mejoras, v3 §3.3 y
 * §5.2).
 *
 * `public.barco_media_agencia` guarda, para cada pareja agencia ↔ barco
 * autorizado por su acuerdo:
 *   * `imagenes`: las fotos **propias** de la agencia (bucket `barcos-media`,
 *     carpeta `<auth.uid()>/…`),
 *   * `incluir_fotos_armador`: si el portal suma las fotos del armador,
 *   * `mostrar_ficha_pdf`: si el cliente puede descargar la ficha técnica PDF.
 *
 * El RLS de la tabla solo permite leer y escribir al miembro de la agencia
 * dueña de la fila; estas acciones validan con Zod y resuelven la agencia en
 * servidor con la empresa activa (nunca la service role).
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const mediaAgenciaSchema = z.object({
  barcoId: uuidSchema,
  imagenes: z
    .array(z.string().trim().min(1).max(1024))
    .max(20, 'Máximo 20 fotos propias por barco')
    .default([]),
  incluirFotosArmador: z.boolean().default(true),
  mostrarFichaPdf: z.boolean().default(true),
});

const barcoIdSchema = z.object({ barcoId: uuidSchema });

export type MediaAgenciaBarcoInput = z.input<typeof mediaAgenciaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/**
 * Guarda la presentación de un barco para la agencia activa (upsert por
 * `(agencia_id, barco_id)`).
 */
export async function guardarMediaAgenciaBarco(
  input: MediaAgenciaBarcoInput
): Promise<ResultadoAccion<{ barcoId: string; imagenes: string[] }>> {
  const parsed = mediaAgenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa || (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma)) {
    return { ok: false, error: 'Solo una agencia puede personalizar la presentación de un barco.' };
  }

  const supabase = await createClient();
  const { barcoId, imagenes, incluirFotosArmador, mostrarFichaPdf } = parsed.data;

  // El RLS de `barcos` solo deja leer la flota propia y la de los armadores con
  // acuerdo activo, así que este SELECT es la comprobación de autorización.
  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id')
    .eq('id', barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco) {
    return { ok: false, error: 'Ese barco no está en los acuerdos de flota de tu agencia.' };
  }

  const { error } = await supabase.from('barco_media_agencia').upsert(
    {
      agencia_id: empresa.empresaId,
      barco_id: barcoId,
      imagenes,
      incluir_fotos_armador: incluirFotosArmador,
      mostrar_ficha_pdf: mostrarFichaPdf,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'agencia_id,barco_id' }
  );

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/boats');

  return { ok: true, data: { barcoId, imagenes } };
}

/** Elimina la personalización de la agencia activa para un barco. */
export async function eliminarMediaAgenciaBarco(
  input: z.input<typeof barcoIdSchema>
): Promise<ResultadoAccion<{ barcoId: string }>> {
  const parsed = barcoIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa || (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma)) {
    return { ok: false, error: 'Solo una agencia puede personalizar la presentación de un barco.' };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('barco_media_agencia')
    .delete()
    .eq('agencia_id', empresa.empresaId)
    .eq('barco_id', parsed.data.barcoId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/boats');

  return { ok: true, data: { barcoId: parsed.data.barcoId } };
}
