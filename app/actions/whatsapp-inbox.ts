'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { enviarWhatsAppCloudApi } from '@/utils/meta-whatsapp';
import {
  esAgenteSimple,
  esTripulacion,
  tieneTipo,
  type ContextoSesion,
} from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Bandeja WhatsApp en vivo (THE TRIBE Bloque E, 0039).
 * Permiso exclusivo: admin, armador (Marc) o agencia VIP (Joel). Se bloquea
 * explicitamente a agente_simple y a tripulacion; la RLS es la ultima barrera.
 */
const uuidSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, 'Identificador invalido');

function zodMessage(error: z.ZodError): string {
  return error.issues.map((i) => i.message).join(' · ');
}

function guardWhatsapp(contexto: ContextoSesion | null): { permitido: true; empresaId: string } | { permitido: false; error: string } {
  if (!contexto) return { permitido: false, error: 'Sesion no valida.' };
  const empresa = contexto.empresaActiva;
  if (!empresa) return { permitido: false, error: 'Selecciona una empresa activa.' };
  if (contexto.esAdminPlataforma) return { permitido: true, empresaId: empresa.empresaId };
  if (esTripulacion(empresa.puesto) || contexto.rol === 'capitan') {
    return { permitido: false, error: 'La tripulacion no tiene acceso a la bandeja WhatsApp.' };
  }
  if (tieneTipo(empresa, 'armador')) return { permitido: true, empresaId: empresa.empresaId };
  if (tieneTipo(empresa, 'agencia')) {
    if (esAgenteSimple(empresa) || empresa.nivelAgente !== 'vip') {
      return { permitido: false, error: 'La bandeja WhatsApp es exclusiva de Joel (agencia VIP), Marc y el administrador.' };
    }
    return { permitido: true, empresaId: empresa.empresaId };
  }
  return { permitido: false, error: 'La bandeja WhatsApp es exclusiva de Joel (agencia VIP), Marc y el administrador.' };
}

const conversacionSchema = z.object({ conversacionId: uuidSchema });
const responderSchema = z.object({
  conversacionId: uuidSchema,
  texto: z.string().trim().min(1, 'Escribe un mensaje').max(4096, 'Mensaje demasiado largo'),
});

/** Marca una conversacion como leida (no_leidos = 0). */
export async function marcarConversacionLeida(input: unknown): Promise<ResultadoAccion<{ conversacionId: string }>> {
  const parsed = conversacionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardWhatsapp(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const { data: conv } = await supabase
    .from('whatsapp_conversaciones')
    .select('id, empresa_id')
    .eq('id', parsed.data.conversacionId)
    .maybeSingle();
  if (!conv) return { ok: false, error: 'Conversacion no encontrada.' };
  if (conv.empresa_id !== guard.empresaId) return { ok: false, error: 'Esta conversacion no pertenece a la empresa activa.' };
  const { error } = await supabase
    .from('whatsapp_conversaciones')
    .update({ no_leidos: 0 })
    .eq('id', conv.id)
    .eq('empresa_id', guard.empresaId);
  if (error) return { ok: false, error: error.message };
  revalidatePath('/dashboard/whatsapp');
  return { ok: true, data: { conversacionId: conv.id } };
}

/** Responde por WhatsApp Cloud API y guarda el mensaje saliente en la bandeja. */
export async function responderWhatsapp(input: unknown): Promise<ResultadoAccion<{ mensajeId: string }>> {
  const parsed = responderSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardWhatsapp(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const { data: conv } = await supabase
    .from('whatsapp_conversaciones')
    .select('id, empresa_id, telefono_cliente')
    .eq('id', parsed.data.conversacionId)
    .maybeSingle();
  if (!conv) return { ok: false, error: 'Conversacion no encontrada.' };
  if (conv.empresa_id !== guard.empresaId) return { ok: false, error: 'Esta conversacion no pertenece a la empresa activa.' };
  const { data: empresaMeta } = await supabase
    .from('empresas')
    .select('meta_phone_number_id, meta_whatsapp_token')
    .eq('id', guard.empresaId)
    .maybeSingle();
  const envio = await enviarWhatsAppCloudApi(
    { telefono: conv.telefono_cliente, texto: parsed.data.texto },
    empresaMeta ?? undefined
  );
  if (!envio.enviado) return { ok: false, error: envio.motivo ?? 'No se pudo enviar el WhatsApp.' };
  const ahora = new Date().toISOString();
  const { data: mensaje, error: msgError } = await supabase
    .from('whatsapp_mensajes')
    .insert({
      conversacion_id: conv.id,
      direccion: 'saliente',
      cuerpo: parsed.data.texto,
      meta_message_id: envio.id ?? null,
      enviado_por: contexto!.usuarioId,
    })
    .select('id')
    .single();
  if (msgError) return { ok: false, error: msgError.message };
  await supabase
    .from('whatsapp_conversaciones')
    .update({ ultimo_mensaje: parsed.data.texto, ultimo_mensaje_el: ahora, no_leidos: 0 })
    .eq('id', conv.id)
    .eq('empresa_id', guard.empresaId);
  revalidatePath('/dashboard/whatsapp');
  return { ok: true, data: { mensajeId: mensaje.id } };
}
