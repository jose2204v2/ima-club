'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  esAgenciaVip,
  esMecanico,
  esTripulacion,
  tieneTipo,
  type ContextoSesion,
} from '@/utils/sesion';
import { generarClaveApi, generarTokenIcal } from '@/utils/canales-externos';
import { urlIcalSegura } from '@/utils/ical-entrante';
import {
  cancelarReservasDeFeed,
  sincronizarFeedsEmpresa,
  type ResumenSincronizacion,
} from '@/utils/canales-sincronizacion';
import { createAdminClient } from '@/utils/supabase-admin';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Centro de Canales Externos (THE TRIBE Bloque E, 0039): API keys por empresa
 * armadora (Click&Boat/Viator) y tokens iCal por barco.
 * El armador (Marc) y el admin de plataforma gestionan feeds, webhook e iCal;
 * la agencia VIP (Joel / IMA Club) solo crea y revoca sus API keys de agencia.
 * La RLS es la ultima barrera. La clave completa se devuelve una sola vez.
 */
const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Identificador invalido');

function zodMessage(error: z.ZodError): string {
  return error.issues.map((i) => i.message).join(' · ');
}

function guardCanales(
  contexto: ContextoSesion | null,
  opciones: { permitirAgenciaVip?: boolean } = {},
): { permitido: true; empresaId: string } | { permitido: false; error: string } {
  if (!contexto) return { permitido: false, error: 'Sesion no valida.' };
  const empresa = contexto.empresaActiva;
  if (!empresa) return { permitido: false, error: 'Selecciona una empresa activa.' };
  if (contexto.esAdminPlataforma) return { permitido: true, empresaId: empresa.empresaId };
  if (
    esTripulacion(empresa.puesto) ||
    esMecanico(empresa.puesto) ||
    contexto.rol === 'capitan' ||
    contexto.rol === 'mecanico'
  ) {
    return { permitido: false, error: 'La tripulacion no tiene acceso al Centro de Canales.' };
  }
  if (tieneTipo(empresa, 'armador')) return { permitido: true, empresaId: empresa.empresaId };
  if (esAgenciaVip(empresa)) {
    if (opciones.permitirAgenciaVip) return { permitido: true, empresaId: empresa.empresaId };
    return { permitido: false, error: 'Las agencias VIP solo pueden gestionar sus API keys y el widget de disponibilidad.' };
  }
  return { permitido: false, error: 'El Centro de Canales es exclusivo del armador, el administrador y las agencias VIP.' };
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
  const guard = guardCanales(contexto, { permitirAgenciaVip: true });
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
  const guard = guardCanales(contexto, { permitirAgenciaVip: true });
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

/* -------------------------------------------------------------------------- */
/* Sincronizacion entrante (0042): feeds iCal y reservas externas             */
/* -------------------------------------------------------------------------- */

const feedSchema = z.object({
  barcoId: uuidSchema,
  nombre: z.string().trim().min(2, 'Ponle un nombre al calendario (ej. Click&Boat Ibiza)').max(80, 'Nombre demasiado largo'),
  plataforma: z.enum(['Click&Boat', 'Viator', 'Otro']),
  urlIcal: z.string().trim().min(10, 'Pega la URL .ics del canal').max(1000, 'URL demasiado larga'),
});
export type CrearFeedIcalInput = z.input<typeof feedSchema>;

const feedIdSchema = z.object({ feedId: uuidSchema });
export type FeedIcalIdInput = z.input<typeof feedIdSchema>;

const activarFeedSchema = z.object({ feedId: uuidSchema, activo: z.boolean() });
export type ActivarFeedIcalInput = z.input<typeof activarFeedSchema>;

const sincronizarSchema = z.object({ feedId: uuidSchema.optional() });
export type SincronizarCanalesInput = z.input<typeof sincronizarSchema>;

/** Añade un calendario .ics entrante (Click&Boat / Viator / terceros) a un barco. */
export async function crearFeedIcal(input: CrearFeedIcalInput): Promise<ResultadoAccion<{ feedId: string }>> {
  const parsed = feedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const url = urlIcalSegura(parsed.data.urlIcal);
  if (!url.ok) return { ok: false, error: url.error };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const admin = createAdminClient();
  const { data: barco } = await admin
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();
  if (!barco || barco.empresa_id !== guard.empresaId) {
    return { ok: false, error: 'Este barco no pertenece a la empresa activa.' };
  }
  const { data, error } = await admin
    .from('canales_feeds_ical')
    .insert({
      empresa_id: guard.empresaId,
      barco_id: barco.id,
      nombre: parsed.data.nombre.trim(),
      plataforma: parsed.data.plataforma,
      url_ical: url.url.toString(),
    })
    .select('id')
    .single();
  if (error) {
    if (error.code === '23505') return { ok: false, error: 'Ese calendario ya esta anadido a este barco.' };
    return { ok: false, error: error.message };
  }
  revalidatePath('/dashboard/canales');
  return { ok: true, data: { feedId: data.id } };
}

/** Activa o pausa un calendario entrante; al pausarlo se liberan sus bloqueos. */
export async function alternarFeedIcal(input: ActivarFeedIcalInput): Promise<ResultadoAccion<{ feedId: string; activo: boolean; liberadas: number }>> {
  const parsed = activarFeedSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const admin = createAdminClient();
  const { data: feed } = await admin
    .from('canales_feeds_ical')
    .select('id, empresa_id')
    .eq('id', parsed.data.feedId)
    .maybeSingle();
  if (!feed || feed.empresa_id !== guard.empresaId) {
    return { ok: false, error: 'Calendario entrante no encontrado.' };
  }
  const { error } = await admin
    .from('canales_feeds_ical')
    .update({ activo: parsed.data.activo, updated_at: new Date().toISOString() })
    .eq('id', feed.id);
  if (error) return { ok: false, error: error.message };
  let liberadas = 0;
  if (!parsed.data.activo) liberadas = await cancelarReservasDeFeed(admin, feed.id);
  revalidatePath('/dashboard/canales');
  revalidatePath('/dashboard/calendar');
  return { ok: true, data: { feedId: feed.id, activo: parsed.data.activo, liberadas } };
}

/** Elimina un calendario entrante y libera las franjas que tenia bloqueadas. */
export async function eliminarFeedIcal(input: FeedIcalIdInput): Promise<ResultadoAccion<{ feedId: string; liberadas: number }>> {
  const parsed = feedIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const admin = createAdminClient();
  const { data: feed } = await admin
    .from('canales_feeds_ical')
    .select('id, empresa_id')
    .eq('id', parsed.data.feedId)
    .maybeSingle();
  if (!feed || feed.empresa_id !== guard.empresaId) {
    return { ok: false, error: 'Calendario entrante no encontrado.' };
  }
  const liberadas = await cancelarReservasDeFeed(admin, feed.id);
  const { error } = await admin.from('canales_feeds_ical').delete().eq('id', feed.id);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/dashboard/canales');
  revalidatePath('/dashboard/calendar');
  return { ok: true, data: { feedId: feed.id, liberadas } };
}

/** Descarga los .ics activos y bloquea la disponibilidad (manual o programado). */
export async function sincronizarCanalesIcal(input?: SincronizarCanalesInput): Promise<ResultadoAccion<ResumenSincronizacion>> {
  const parsed = sincronizarSchema.safeParse(input ?? {});
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardCanales(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const admin = createAdminClient();
  const resultado = await sincronizarFeedsEmpresa(admin, guard.empresaId, parsed.data.feedId);
  if (!resultado.ok) return { ok: false, error: resultado.error };
  revalidatePath('/dashboard/canales');
  revalidatePath('/dashboard/calendar');
  return { ok: true, data: resultado.resumen };
}
