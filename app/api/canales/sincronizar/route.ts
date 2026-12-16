import { createAdminClient } from '@/utils/supabase-admin';
import { autenticarApiKeyCanales } from '@/utils/canales-externos';
import { sincronizarFeedsEmpresa } from '@/utils/canales-sincronizacion';
import { limitar, obtenerIp } from '@/utils/rate-limit';

/**
 * POST /api/canales/sincronizar (THE TRIBE Bloque E, 0042).
 * Autenticado por API key de empresa (Bearer o x-api-key). Descarga los feeds
 * `.ics` activos de la empresa, guarda `reservas_externas` y bloquea (o libera)
 * la `disponibilidad` de cada barco. Pensado para un cron externo.
 * Cuerpo opcional: `{ "feedId": "<uuid>" }` (o `?feedId=`) para uno solo.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request): Promise<Response> {
  const gate = limitar(`canales-sincronizar:${obtenerIp(req.headers)}`, 30, 60_000);
  if (!gate.permitido) return json({ error: 'Demasiadas solicitudes. Inténtalo en unos minutos.' }, 429);

  const admin = createAdminClient();
  const auth = await autenticarApiKeyCanales(admin, req.headers);
  if (!auth) return json({ error: 'API key no válida o revocada.' }, 401);

  const url = new URL(req.url);
  let feedId = url.searchParams.get('feedId')?.trim() || undefined;
  if (!feedId) {
    const texto = await req.text();
    if (texto.trim()) {
      try {
        const cuerpo = JSON.parse(texto) as { feedId?: unknown; feed_id?: unknown };
        const crudo = cuerpo.feedId ?? cuerpo.feed_id;
        if (typeof crudo === 'string' && crudo.trim()) feedId = crudo.trim();
      } catch {
        return json({ error: 'El cuerpo debe ser JSON válido.' }, 400);
      }
    }
  }
  if (feedId && !uuidRe.test(feedId)) return json({ error: 'feedId no es un UUID válido.' }, 400);

  const resultado = await sincronizarFeedsEmpresa(admin, auth.empresaId, feedId);
  if (!resultado.ok) return json({ error: resultado.error }, 400);
  return json({ ok: true, ...resultado.resumen });
}
