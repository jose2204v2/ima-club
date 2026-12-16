import { createAdminClient } from '@/utils/supabase-admin';
import { autenticarApiKeyCanales, obtenerOcupaciones } from '@/utils/canales-externos';
import { limitar, obtenerIp } from '@/utils/rate-limit';

/**
 * GET /api/canales/flota (THE TRIBE Bloque E, 0039).
 * Autenticado por API key de empresa (Bearer o x-api-key, SHA-256 en BD).
 * Devuelve la flota activa del armador con ocupaciones en tiempo real para
 * Click&Boat y Viator. Sin secretos internos: solo datos publicables.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const json = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

export async function GET(req: Request): Promise<Response> {
  const gate = limitar(`canales-flota:${obtenerIp(req.headers)}`, 120, 60_000);
  if (!gate.permitido) return json({ error: 'Demasiadas solicitudes. Inténtalo en unos minutos.' }, 429);

  const admin = createAdminClient();
  const auth = await autenticarApiKeyCanales(admin, req.headers);
  if (!auth) return json({ error: 'API key no válida o revocada.' }, 401);

  const [{ data: barcos }, { data: empresa }] = await Promise.all([
    admin
      .from('barcos')
      .select('id, nombre, capacidad, precio_base, descripcion, imagenes, modalidad_tarifa, ical_token, activo')
      .eq('empresa_id', auth.empresaId)
      .eq('activo', true)
      .order('nombre', { ascending: true }),
    admin.from('empresas').select('id, nombre').eq('id', auth.empresaId).maybeSingle(),
  ]);

  const lista = barcos ?? [];
  const barcoIds = lista.map((b) => b.id);
  const ocupaciones = await obtenerOcupaciones(admin, auth.empresaId, barcoIds);

  const [incluidosRes, tarifasRes] = await Promise.all([
    barcoIds.length > 0
      ? admin
          .from('barco_incluidos')
          .select('barco_id, extra_id, extras (id, name, description, price, es_gratuito)')
          .in('barco_id', barcoIds)
      : Promise.resolve({ data: [] as never[] }),
    barcoIds.length > 0
      ? admin
          .from('tarifas')
          .select('barco_id, duracion_horas, price, discount_pct, route, temporadas (name, start_date, end_date)')
          .in('barco_id', barcoIds)
          .order('duracion_horas', { ascending: true })
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const incluidosPorBarco = new Map<string, unknown[]>();
  for (const fila of incluidosRes.data ?? []) {
    if (!fila.barco_id) continue;
    const listaBarco = incluidosPorBarco.get(fila.barco_id) ?? [];
    listaBarco.push(fila.extras);
    incluidosPorBarco.set(fila.barco_id, listaBarco);
  }
  const tarifasPorBarco = new Map<string, unknown[]>();
  for (const tarifa of tarifasRes.data ?? []) {
    if (!tarifa.barco_id) continue;
    const listaBarco = tarifasPorBarco.get(tarifa.barco_id) ?? [];
    listaBarco.push({
      duracion_horas: Number(tarifa.duracion_horas),
      price: Number(tarifa.price),
      discount_pct: tarifa.discount_pct != null ? Number(tarifa.discount_pct) : null,
      route: tarifa.route,
      temporada: tarifa.temporadas,
    });
    tarifasPorBarco.set(tarifa.barco_id, listaBarco);
  }

  const url = new URL(req.url);
  const origen = `${url.protocol}//${url.host}`;

  return json({
    empresa: empresa ? { id: empresa.id, nombre: empresa.nombre } : null,
    generado_en: new Date().toISOString(),
    barcos: lista.map((barco) => ({
      id: barco.id,
      nombre: barco.nombre,
      capacidad: barco.capacidad,
      precio_base: Number(barco.precio_base),
      descripcion: barco.descripcion,
      fotos: barco.imagenes ?? [],
      modalidad_tarifa: barco.modalidad_tarifa,
      incluidos_gratuitos: incluidosPorBarco.get(barco.id) ?? [],
      tarifas: tarifasPorBarco.get(barco.id) ?? [],
      ical_url: barco.ical_token ? `${origen}/api/canales/ical/${barco.ical_token}.ics` : null,
      ocupaciones: ocupaciones.get(barco.id) ?? [],
    })),
  });
}
