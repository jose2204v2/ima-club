import { createAdminClient } from '@/utils/supabase-admin';
import { normalizarTelefonoMeta } from '@/utils/meta-whatsapp';
import { limitar, obtenerIp } from '@/utils/rate-limit';

/**
 * Webhook Meta WhatsApp Cloud API (THE TRIBE Bloque E, 0039).
 * GET: verificacion hub.verify_token. POST: ingesta entrante resolviendo la
 * empresa por phone_number_id (service role, sin exponer errores internos).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN ?? '';

type MensajeMeta = {
  from?: string;
  id?: string;
  timestamp?: string;
  type?: string;
  text?: { body?: string };
  image?: { caption?: string; id?: string };
  document?: { filename?: string; caption?: string; id?: string };
  audio?: { id?: string };
  voice?: { id?: string };
  video?: { caption?: string; id?: string };
  location?: { name?: string; address?: string };
};
type CambioWebhook = {
  field?: string;
  value?: {
    messaging_product?: string;
    metadata?: { phone_number_id?: string; display_phone_number?: string };
    contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
    messages?: MensajeMeta[];
  };
};

function cuerpoDe(m: MensajeMeta): string {
  if (typeof m.text?.body === 'string' && m.text.body.trim()) return m.text.body.trim();
  if (m.type === 'image') return m.image?.caption?.trim() ? `[Imagen] ${m.image.caption}` : '[Imagen recibida por WhatsApp]';
  if (m.type === 'document') return m.document?.filename ? `[Documento] ${m.document.filename}` : '[Documento recibido por WhatsApp]';
  if (m.type === 'audio' || m.type === 'voice') return '[Audio recibido por WhatsApp]';
  if (m.type === 'video') return m.video?.caption?.trim() ? `[Video] ${m.video.caption}` : '[Video recibido por WhatsApp]';
  if (m.type === 'location') return m.location?.name ? `[Ubicacion] ${m.location.name}` : '[Ubicacion compartida por WhatsApp]';
  if (m.type && m.type !== 'text') return `[${m.type}] Mensaje recibido por WhatsApp`;
  return '';
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const mode = url.searchParams.get('hub.mode');
  const token = url.searchParams.get('hub.verify_token');
  const challenge = url.searchParams.get('hub.challenge');
  if (mode === 'subscribe' && VERIFY_TOKEN && token === VERIFY_TOKEN && challenge) {
    return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('Forbidden', { status: 403 });
}

export async function POST(req: Request): Promise<Response> {
  let body: { entry?: Array<{ changes?: CambioWebhook[] }> };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
  const ip = obtenerIp(req.headers);
  const gate = limitar(`whatsapp-webhook:${ip}`, 120, 60_000);
  if (!gate.permitido) return new Response('Too Many Requests', { status: 429 });

  try {
    const admin = createAdminClient();
    for (const entry of body.entry ?? []) {
      for (const change of entry.changes ?? []) {
        if (change.field && change.field !== 'messages') continue;
        const value = change.value;
        const phoneNumberId = value?.metadata?.phone_number_id?.trim();
        if (!phoneNumberId) continue;
        const { data: empresa } = await admin
          .from('empresas')
          .select('id')
          .eq('meta_phone_number_id', phoneNumberId)
          .maybeSingle();
        if (!empresa) continue;
        for (const mensaje of value?.messages ?? []) {
          const telefono = normalizarTelefonoMeta(mensaje.from ?? '');
          const cuerpo = cuerpoDe(mensaje);
          if (telefono.length < 7 || !cuerpo) continue;
          const nombre = value?.contacts?.find((c) => normalizarTelefonoMeta(c.wa_id) === telefono)?.profile?.name?.trim() || null;
          const { data: conv, error: convError } = await admin
            .from('whatsapp_conversaciones')
            .upsert(
              { empresa_id: empresa.id, telefono_cliente: telefono, nombre_cliente: nombre, ultimo_mensaje: cuerpo, ultimo_mensaje_el: new Date().toISOString(), no_leidos: 0 },
              { onConflict: 'empresa_id,telefono_cliente' }
            )
            .select('id')
            .single();
          if (convError || !conv) continue;
          await admin.from('whatsapp_mensajes').insert({
            conversacion_id: conv.id,
            direccion: 'entrante',
            cuerpo,
            meta_message_id: mensaje.id ?? null,
          });
          const { data: actual } = await admin.from('whatsapp_conversaciones').select('no_leidos').eq('id', conv.id).maybeSingle();
          await admin.from('whatsapp_conversaciones').update({ no_leidos: (actual?.no_leidos ?? 0) + 1 }).eq('id', conv.id);
        }
      }
    }
  } catch (error) {
    console.error('whatsapp webhook', error instanceof Error ? error.message : 'error');
  }
  return new Response('EVENT_RECEIVED', { status: 200, headers: { 'Content-Type': 'text/plain' } });
}
