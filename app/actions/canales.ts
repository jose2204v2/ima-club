'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  esTripulacion,
  tieneTipo,
  type ContextoSesion,
} from '@/utils/sesion';
import { generarClaveApi, generarTokenIcal } from '@/utils/canales-externos';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Centro de Canales Externos (THE TRIBE Bloque E, 0039): API keys por empresa
 * armadora (Click&Boat/Viator) y tokens iCal por barco.
 * Solo Marc (armador) y el admin de plataforma; la RLS es la ultima barrera.
 * La clave completa se devuelve una sola vez, al crearla.
 */
const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Identificador invalido');

function zodMessage(error: z.ZodError): string {
  return error.issues.map((i) => i.message).join(' · ');
}

function guardCanales(contexto: ContextoSesion | null): { permitido: true; empresaId: string } | { permitido: false; error: string } {
  if (!contexto) return { permitido: false, error: 'Sesion no valida.' };
  const empresa = contexto.empresaActiva;
  if (!empresa) return { permitido: false, error: 'Selecciona una empresa activa.' };
  if (contexto.esAdminPlataforma) return { permitido: true, empresaId: empresa.empresaId };
  if (esTripulacion(empresa.puesto) || contexto.rol === 'capitan') {
    return { permitido: false, error: 'La tripulacion no tiene acceso al Centro de Canales.' };
  }
  if (!tieneTipo(empresa, 'armador')) {
    return { permitido: false, error: 'El Centro de Canales es exclusivo de Marc (armador) y el administrador.' };
  }
  return { permitido: true, empresaId: empresa.empresaId };
}

const crearKeySchema = z.object({
  nombre: z.string().trim().min(2, 'Ponle un nombre a la clave (ej. Click&Boat)').max(80, 'Nombre demasiado largo'),
});
export type CrearApiKeyCanalesInput = z.input<typeof crearKeySchema>;

const keyIdSchema = z.object({ keyId: uuidSchema });
export type ApiKeyCanalesIdInput = z.input<typeof keyIdSchema>;

const barcoIdSchema = z.object({ barcoId: uuidSchema });
export type BarcoCanalesIdInput = z.input<typeof barcoIdSchema>;

/** Crea una API key: devuelve la clave completa UNA sola vez. */
export async function crearApiKeyCanales(input: CrearApiKeyCanalesInput): Promise<ResultadoAccion<{ keyId: string; clave: string; prefijo: string }>> {
  const parsed = crearKeySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const generada = generarClaveApi();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from('canales_api_keys')
    .insert({
      empresa_id: guard.empresaId,
      nombre: parsed.data.nombre.trim(),
      key_prefijo: generada.prefijo,
      key_hash: generada.hash,
    })
    .select('id')
    .single();
  if (error) return { ok: false, error: error.message };
  revalidatePath('/dashboard/canales');
  return { ok: true, data: { keyId: data.id, clave: generada.clave, prefijo: generada.prefijo } };
}

/** Revoca una API key (activa = false). */
export async function revocarApiKeyCanales(input: ApiKeyCanalesIdInput): Promise<ResultadoAccion<{ keyId: string }>> {
  const parsed = keyIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const { data: fila } = await supabase
    .from('canales_api_keys')
    .select('id, empresa_id')
    .eq('id', parsed.data.keyId)
    .maybeSingle();
  if (!fila) return { ok: false, error: 'API key no encontrada.' };
  if (fila.empresa_id !== guard.empresaId) return { ok: false, error: 'Esta API key no pertenece a la empresa activa.' };
  const { error } = await supabase
    .from('canales_api_keys')
    .update({ activa: false })
    .eq('id', fila.id)
    .eq('empresa_id', guard.empresaId);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/dashboard/canales');
  return { ok: true, data: { keyId: fila.id } };
}

/** Regenera el token iCal de un barco de la empresa activa. */
export async function regenerarTokenIcalBarco(input: BarcoCanalesIdInput): Promise<ResultadoAccion<{ barcoId: string; token: string }>> {
  const parsed = barcoIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const { data: barco } = await supabase
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();
  if (!barco) return { ok: false, error: 'Barco no encontrado.' };
  if (barco.empresa_id !== guard.empresaId) return { ok: false, error: 'Este barco no pertenece a la empresa activa.' };
  const token = generarTokenIcal();
  const { error } = await supabase
    .from('barcos')
    .update({ ical_token: token })
    .eq('id', barco.id)
    .eq('empresa_id', guard.empresaId);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/dashboard/canales');
  return { ok: true, data: { barcoId: barco.id, token } };
}
