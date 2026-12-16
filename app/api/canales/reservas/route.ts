import { createAdminClient } from '@/utils/supabase-admin';
import { autenticarApiKeyCanales } from '@/utils/canales-externos';
import { aplicarReservaExternaWebhook, reservaExternaWebhookSchema } from '@/utils/canales-sincronizacion';
import { limitar, obtenerIp } from '@/utils/rate-limit';

/**
 * POST /api/canales/reservas (THE TRIBE Bloque E, 0042).
 * Webhook autenticado por API key (Bearer o x-api-key) para que Click&Boat,
 * Viator o un tercero notifiquen una reserva o su cancelación sin esperar al
 * feed `.ics`. `estado: "cancelada"` libera las franjas bloqueadas.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function POST(req: Request): Promise<Response> {
  const gate = limitar(`canales-reservas:${obtenerIp(req.headers)}`, 120, 60_000);
  if (!gate.permitido) return json({ error: 'Demasiadas solicitudes. Inténtalo en unos minutos.' }, 429);

  const admin = createAdminClient();
  const auth = await autenticarApiKeyCanales(admin, req.headers);
  if (!auth) return json({ error: 'API key no válida o revocada.' }, 401);

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return json({ error: 'El cuerpo debe ser JSON válido.' }, 400);
  }

  const parsed = reservaExternaWebhookSchema.safeParse(cuerpo);
  if (!parsed.success) {
    const detalle = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'cuerpo'}: ${issue.message}`)
      .join(' · ');
    return json({ error: detalle }, 422);
  }

  const resultado = await aplicarReservaExternaWebhook(admin, auth.empresaId, parsed.data);
  if (!resultado.ok) return json({ error: resultado.error }, resultado.estadoHttp);
  return json({ ok: true, reserva: resultado.data }, resultado.data.estado === 'cancelada' ? 200 : 201);
}
