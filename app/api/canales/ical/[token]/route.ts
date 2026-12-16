import { createAdminClient } from '@/utils/supabase-admin';
import {
  escaparTextoIcs,
  formatearDiaIcs,
  formatearFechaHoraIcs,
  obtenerOcupaciones,
} from '@/utils/canales-externos';
import { limitar, obtenerIp } from '@/utils/rate-limit';

/**
 * GET /api/canales/ical/[token] (THE TRIBE Bloque E, 0039).
 * Feed iCalendar por barco (token `barcos.ical_token`, admite sufijo `.ics`):
 * un VEVENT por cada reserva confirmada/en curso y bloqueo TBC activo.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CRLF = '\r\n';

function plegar(linea: string): string {
  if (linea.length <= 75) return linea;
  const partes: string[] = [];
  let resto = linea;
  while (resto.length > 75) {
    partes.push(resto.slice(0, 75));
    resto = ` ${resto.slice(75)}`;
  }
  partes.push(resto);
  return partes.join(CRLF);
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ token: string }> }
): Promise<Response> {
  const gate = limitar(`canales-ical:${obtenerIp(req.headers)}`, 180, 60_000);
  if (!gate.permitido) return new Response('Too Many Requests', { status: 429 });

  const { token: tokenCrudo } = await params;
  const token = tokenCrudo.replace(/\.ics$/i, '').trim();
  if (!/^[0-9a-f]{24,}$/i.test(token)) {
    return new Response('Not Found', { status: 404 });
  }

  const admin = createAdminClient();
  const { data: barco } = await admin
    .from('barcos')
    .select('id, nombre, empresa_id, activo')
    .eq('ical_token', token)
    .maybeSingle();
  if (!barco || !barco.activo || !barco.empresa_id) {
    return new Response('Not Found', { status: 404 });
  }

  const ocupaciones = await obtenerOcupaciones(admin, barco.empresa_id, [barco.id]);
  const lista = ocupaciones.get(barco.id) ?? [];
  const ahora = formatearFechaHoraIcs(new Date().toISOString().slice(0, 10), '00:00') ?? '19700101T000000Z';
  const lineas: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//THE TRIBE//Boating Ibiza//Canales//ES',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escaparTextoIcs(`THE TRIBE · ${barco.nombre}`)}`,
  ];

  for (const ocupacion of lista) {
    const esReserva = ocupacion.tipo === 'reserva';
    const titulo = esReserva
      ? `Reservado · ${barco.nombre}`
      : ocupacion.tipo === 'tbc'
        ? `TBC · ${barco.nombre}`
        : `Bloqueado · ${barco.nombre}`;
    const inicioHora = formatearFechaHoraIcs(ocupacion.fecha, ocupacion.hora_inicio);
    const finHora = formatearFechaHoraIcs(ocupacion.fecha, ocupacion.hora_fin);
    lineas.push('BEGIN:VEVENT', `UID:${ocupacion.tipo}-${ocupacion.id}@thetribe.boatingibiza`);
    if (inicioHora && finHora && finHora > inicioHora) {
      lineas.push(`DTSTART:${inicioHora}`, `DTEND:${finHora}`);
    } else {
      const dia = formatearDiaIcs(ocupacion.fecha);
      if (!dia) continue;
      lineas.push('DTSTART;VALUE=DATE:' + dia.inicio, 'DTEND;VALUE=DATE:' + dia.fin);
    }
    lineas.push(
      `DTSTAMP:${ahora}`,
      `SUMMARY:${escaparTextoIcs(titulo)}`,
      `DESCRIPTION:${escaparTextoIcs(`${ocupacion.clave_franja} · ${ocupacion.estado}`)}`,
      'STATUS:CONFIRMED',
      'TRANSP:OPAQUE',
      'END:VEVENT'
    );
  }
  lineas.push('END:VCALENDAR');

  const cuerpo = lineas.map(plegar).join(CRLF) + CRLF;
  return new Response(cuerpo, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': `inline; filename="the-tribe-${barco.id}.ics"`,
      'Cache-Control': 'no-store',
    },
  });
}
