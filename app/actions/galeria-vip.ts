'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { tieneTipo, type MembresiaEmpresa } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Galería propia del agente VIP por barco (migración 0046).
 *
 * `public.agencia_barco_media` guarda, para cada pareja agencia VIP ↔ barco:
 *   * `fotos_propias`: fotos subidas por el agente (bucket `barcos-media`,
 *     carpeta `<auth.uid()>/…`),
 *   * `seleccion_ordenada`: orden y subconjunto final de fotos (propias o base
 *     del armador) que se pintan en la ficha PDF A4 y en el portal
 *     `/client/[id]` de esa agencia. Vacía ⇒ se usan las fotos base del armador
 *     (`barcos.imagenes`) tal como hasta ahora.
 *
 * La galería base del armador nunca se modifica. Solo el agente VIP
 * (`agencia` con `nivel_agente = 'vip'`) y el `admin` de plataforma pueden
 * guardar; el RLS de la tabla aísla la fila por agencia.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const MAX_FOTOS = 40;

const galeriaVipSchema = z.object({
  barcoId: uuidSchema,
  fotosPropias: z
    .array(z.string().trim().min(1).max(1024))
    .max(MAX_FOTOS, `Máximo ${MAX_FOTOS} fotos propias por barco`)
    .default([]),
  seleccionOrdenada: z
    .array(z.string().trim().min(1).max(1024))
    .max(MAX_FOTOS, `Máximo ${MAX_FOTOS} fotos en la selección`)
    .default([]),
});

export type GaleriaVipInput = z.input<typeof galeriaVipSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Quita duplicados conservando el primer orden de aparición. */
function unicas(lista: string[]): string[] {
  return Array.from(new Set(lista.map((url) => url.trim()).filter((url) => url.length > 0)));
}

/**
 * Agencia VIP a la que pertenece la galería: la empresa activa si es agencia
 * VIP; el admin de plataforma sin agencia VIP activa usa la primera VIP (igual
 * que la vista previa de la ficha). `null` si el usuario no tiene permiso.
 */
async function resolverAgenciaVip(
  supabase: Awaited<ReturnType<typeof createClient>>,
  empresa: MembresiaEmpresa | null,
  esAdminPlataforma: boolean
): Promise<{ agenciaId: string } | { error: string }> {
  if (empresa && tieneTipo(empresa, 'agencia') && empresa.nivelAgente === 'vip') {
    return { agenciaId: empresa.empresaId };
  }

  if (!esAdminPlataforma) {
    return {
      error: 'La galería propia por barco es exclusiva del agente VIP (nivel agente VIP).',
    };
  }

  const { data, error } = await supabase
    .from('empresas')
    .select('id')
    .eq('nivel_agente', 'vip')
    .contains('tipos', ['agencia'])
    .order('nombre', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) return { error: error.message };
  if (!data) return { error: 'No hay ninguna agencia VIP configurada.' };
  return { agenciaId: data.id };
}

/**
 * Guarda la galería propia del agente VIP para un barco (upsert por
 * `(agencia_id, barco_id)`). `seleccionOrdenada` vacía borra la selección y la
 * ficha/portal vuelven a las fotos base del armador.
 */
export async function guardarGaleriaVipBarco(
  input: GaleriaVipInput
): Promise<ResultadoAccion<{ barcoId: string; fotosPropias: string[]; seleccionOrdenada: string[] }>> {
  const parsed = galeriaVipSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { barcoId } = parsed.data;
  const fotosPropias = unicas(parsed.data.fotosPropias);
  const seleccionOrdenada = unicas(parsed.data.seleccionOrdenada);

  const agencia = await resolverAgenciaVip(
    supabase,
    contexto.empresaActiva,
    contexto.esAdminPlataforma
  );
  if ('error' in agencia) return { ok: false, error: agencia.error };

  // El RLS de `barcos` solo deja leer la flota propia y la de los armadores con
  // acuerdo activo (el admin lo ve todo): este SELECT es la autorización.
  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id')
    .eq('id', barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco) return { ok: false, error: 'Ese barco no está en los acuerdos de flota de tu agencia.' };

  const { error } = await supabase.from('agencia_barco_media').upsert(
    {
      agencia_id: agencia.agenciaId,
      barco_id: barcoId,
      fotos_propias: fotosPropias,
      seleccion_ordenada: seleccionOrdenada,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'agencia_id,barco_id' }
  );

  if (error) return { ok: false, error: error.message };

  revalidatePath(`/dashboard/boats/${barcoId}/ficha-vip`);
  revalidatePath('/dashboard/boats');
  revalidatePath('/dashboard/proposals');

  return { ok: true, data: { barcoId, fotosPropias, seleccionOrdenada } };
}
