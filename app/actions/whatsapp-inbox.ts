'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { enviarWhatsAppCloudApi } from '@/utils/meta-whatsapp';
import { digitosWhatsapp } from '@/utils/whatsapp-comercial';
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

/** Fila minima de `whatsapp_mensajes` que pinta el chat de una propuesta. */
export type MensajeHiloWhatsapp = {
  id: string;
  direccion: string;
  cuerpo: string;
  created_at: string | null;
};

/** Hilo real de WhatsApp de una propuesta (por telefono del cliente). */
export type HiloWhatsappPropuesta = {
  telefono: string | null;
  nombreCliente: string | null;
  conversacionId: string | null;
  mensajes: MensajeHiloWhatsapp[];
};

const conversacionSchema = z.object({ conversacionId: uuidSchema });
const responderSchema = z.object({
  conversacionId: uuidSchema,
  texto: z.string().trim().min(1, 'Escribe un mensaje').max(4096, 'Mensaje demasiado largo'),
});
const propuestaSchema = z.object({ propuestaId: uuidSchema });
const enviarPropuestaSchema = z.object({
  propuestaId: uuidSchema,
  texto: z.string().trim().min(1, 'Escribe un mensaje').max(4096, 'Mensaje demasiado largo'),
});

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

/**
 * Telefono de WhatsApp del cliente de una propuesta: `clientes.phone` y, si
 * falta, el ultimo telefono de un lead vinculado a ese cliente. Devuelve solo
 * digitos internacionales (formato de Meta) o `null` si no hay ninguno valido.
 */
async function telefonoDePropuesta(
  supabase: ClienteSupabase,
  propuestaId: string
): Promise<
  | { ok: true; telefono: string | null; nombre: string | null }
  | { ok: false; error: string }
> {
  const { data: propuesta, error: propuestaError } = await supabase
    .from('propuestas')
    .select('id, cliente_id')
    .eq('id', propuestaId)
    .maybeSingle();
  if (propuestaError) return { ok: false, error: propuestaError.message };
  if (!propuesta) return { ok: false, error: 'Propuesta no encontrada.' };
  if (!propuesta.cliente_id) return { ok: true, telefono: null, nombre: null };

  const { data: cliente, error: clienteError } = await supabase
    .from('clientes')
    .select('id, nombre, apellidos, phone')
    .eq('id', propuesta.cliente_id)
    .maybeSingle();
  if (clienteError) return { ok: false, error: clienteError.message };
  if (!cliente) return { ok: true, telefono: null, nombre: null };

  const nombre = [cliente.nombre, cliente.apellidos].filter(Boolean).join(' ').trim() || null;
  let telefono = digitosWhatsapp(cliente.phone);
  if (!telefono) {
    const { data: lead } = await supabase
      .from('leads')
      .select('phone')
      .eq('client_id', cliente.id)
      .not('phone', 'is', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    telefono = digitosWhatsapp(lead?.phone ?? null);
  }
  return { ok: true, telefono, nombre };
}

/**
 * Envio compartido por la bandeja y el chat de Propuestas: sale por Meta
 * WhatsApp Cloud API con las credenciales de la empresa activa y queda guardado
 * como saliente en `whatsapp_mensajes`.
 */
async function enviarEnConversacion(
  supabase: ClienteSupabase,
  usuarioId: string,
  empresaId: string,
  conversacion: { id: string; telefono_cliente: string },
  texto: string
): Promise<ResultadoAccion<{ mensajeId: string }>> {
  const { data: empresaMeta } = await supabase
    .from('empresas')
    .select('meta_phone_number_id, meta_whatsapp_token')
    .eq('id', empresaId)
    .maybeSingle();
  const envio = await enviarWhatsAppCloudApi(
    { telefono: conversacion.telefono_cliente, texto },
    empresaMeta ?? undefined
  );
  if (!envio.enviado) return { ok: false, error: envio.motivo ?? 'No se pudo enviar el WhatsApp.' };
  const ahora = new Date().toISOString();
  const { data: mensaje, error: msgError } = await supabase
    .from('whatsapp_mensajes')
    .insert({
      conversacion_id: conversacion.id,
      direccion: 'saliente',
      cuerpo: texto,
      meta_message_id: envio.id ?? null,
      enviado_por: usuarioId,
    })
    .select('id')
    .single();
  if (msgError) return { ok: false, error: msgError.message };
  await supabase
    .from('whatsapp_conversaciones')
    .update({ ultimo_mensaje: texto, ultimo_mensaje_el: ahora, no_leidos: 0 })
    .eq('id', conversacion.id)
    .eq('empresa_id', empresaId);
  revalidatePath('/dashboard/whatsapp');
  revalidatePath('/dashboard/proposals');
  return { ok: true, data: { mensajeId: mensaje.id } };
}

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
  return enviarEnConversacion(supabase, contexto!.usuarioId, guard.empresaId, conv, parsed.data.texto);
}

/**
 * Chat de WhatsApp dentro de Propuestas: carga el hilo real del telefono del
 * cliente de la propuesta (empresa activa) y marca la conversacion como leida.
 * Mismo permiso que la bandeja: solo Joel VIP, Marc y admin.
 */
export async function cargarHiloWhatsappPropuesta(input: unknown): Promise<ResultadoAccion<HiloWhatsappPropuesta>> {
  const parsed = propuestaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardWhatsapp(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const cliente = await telefonoDePropuesta(supabase, parsed.data.propuestaId);
  if (!cliente.ok) return { ok: false, error: cliente.error };
  if (!cliente.telefono) {
    return {
      ok: true,
      data: { telefono: null, nombreCliente: cliente.nombre, conversacionId: null, mensajes: [] },
    };
  }
  const { data: conv } = await supabase
    .from('whatsapp_conversaciones')
    .select('id, nombre_cliente')
    .eq('empresa_id', guard.empresaId)
    .eq('telefono_cliente', cliente.telefono)
    .maybeSingle();
  if (!conv) {
    return {
      ok: true,
      data: {
        telefono: cliente.telefono,
        nombreCliente: cliente.nombre,
        conversacionId: null,
        mensajes: [],
      },
    };
  }
  const { data: mensajes } = await supabase
    .from('whatsapp_mensajes')
    .select('id, direccion, cuerpo, created_at')
    .eq('conversacion_id', conv.id)
    .order('created_at', { ascending: true })
    .limit(200);
  await supabase
    .from('whatsapp_conversaciones')
    .update({ no_leidos: 0 })
    .eq('id', conv.id)
    .eq('empresa_id', guard.empresaId);
  return {
    ok: true,
    data: {
      telefono: cliente.telefono,
      nombreCliente: conv.nombre_cliente ?? cliente.nombre,
      conversacionId: conv.id,
      mensajes: (mensajes ?? []) as MensajeHiloWhatsapp[],
    },
  };
}

/**
 * Envia un WhatsApp al cliente de una propuesta desde el chat de Propuestas.
 * Si el cliente aun no tiene conversacion en la empresa activa, la crea.
 */
export async function enviarWhatsappPropuesta(input: unknown): Promise<ResultadoAccion<{ mensajeId: string }>> {
  const parsed = enviarPropuestaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  const guard = guardWhatsapp(contexto);
  if (!guard.permitido) return { ok: false, error: guard.error };
  const supabase = await createClient();
  const cliente = await telefonoDePropuesta(supabase, parsed.data.propuestaId);
  if (!cliente.ok) return { ok: false, error: cliente.error };
  if (!cliente.telefono) {
    return {
      ok: false,
      error: 'Este cliente no tiene telefono de WhatsApp. Anadelo en Clientes para poder escribirle.',
    };
  }
  const { data: existente } = await supabase
    .from('whatsapp_conversaciones')
    .select('id, telefono_cliente')
    .eq('empresa_id', guard.empresaId)
    .eq('telefono_cliente', cliente.telefono)
    .maybeSingle();
  let conversacion: { id: string; telefono_cliente: string } | null = existente;
  if (!conversacion) {
    const { data: creada, error: crearError } = await supabase
      .from('whatsapp_conversaciones')
      .insert({
        empresa_id: guard.empresaId,
        telefono_cliente: cliente.telefono,
        nombre_cliente: cliente.nombre,
        no_leidos: 0,
      })
      .select('id, telefono_cliente')
      .single();
    if (crearError || !creada) {
      return { ok: false, error: crearError?.message ?? 'No se pudo crear la conversacion.' };
    }
    conversacion = creada;
  }
  return enviarEnConversacion(supabase, contexto!.usuarioId, guard.empresaId, conversacion, parsed.data.texto);
}
