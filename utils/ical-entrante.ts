import 'server-only';

/**
 * Lectura de feeds iCal **entrantes** (THE TRIBE Bloque E, 0042):
 * Click&Boat, Viator y terceros que publican su calendario en formato
 * `.ics`. Extrae los `VEVENT` con sus fechas ya normalizadas al huso de
 * Ibiza (Europe/Ibiza) para bloquear `disponibilidad` sin doble reserva.
 *
 * Seguridad (v3 §3.3): solo `https://`, sin IPs privadas ni hosts locales
 * (evita SSRF contra la red interna), 10 s de tiempo máximo y 2 MB de cuerpo.
 * Sin dependencias externas: el parseo se hace a mano (RFC 5545 básico:
 * plegado de líneas, `DTSTART`/`DTEND`, `VALUE=DATE`, `TZID` y `STATUS`).
 */

const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10_000;
const ZONA_LOCAL = 'Europe/Ibiza';

export type FechaHoraIcs = { fecha: string; hora: string | null };

export type EventoIcsEntrante = {
  uid: string;
  resumen: string | null;
  descripcion: string | null;
  ubicacion: string | null;
  inicio: FechaHoraIcs;
  fin: FechaHoraIcs;
  todoElDia: boolean;
  estado: 'confirmado' | 'cancelado' | 'tentativo';
};

export type DescargaIcs = { ok: true; texto: string } | { ok: false; error: string };

function esIpPrivada(host: string): boolean {
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (host.includes(':')) {
    const limpio = host.replace(/^\[|\]$/g, '');
    if (limpio === '::1' || limpio === '::') return true;
    return /^(fc|fd|fe80|ff)/i.test(limpio);
  }
  return false;
}

/** Valida que la URL del feed sea segura de descargar (https, host público). */
export function urlIcalSegura(cruda: string): { ok: true; url: URL } | { ok: false; error: string } {
  let url: URL;
  try {
    url = new URL(cruda.trim());
  } catch {
    return { ok: false, error: 'La URL del feed no es válida.' };
  }
  if (url.protocol !== 'https:') {
    return { ok: false, error: 'La URL del feed debe empezar por https://' };
  }
  const host = url.hostname.toLowerCase();
  if (!host) return { ok: false, error: 'La URL del feed no tiene dominio.' };
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'La URL del feed apunta a un host interno.' };
  }
  if (esIpPrivada(host)) {
    return { ok: false, error: 'La URL del feed apunta a una dirección privada.' };
  }
  return { ok: true, url };
}

/** Descarga un feed iCal con https obligatorio, tiempo máximo y tamaño acotado. */
export async function descargarIcal(urlCruda: string): Promise<DescargaIcs> {
  const segura = urlIcalSegura(urlCruda);
  if (!segura.ok) return { ok: false, error: segura.error };

  const control = new AbortController();
  const temporizador = setTimeout(() => control.abort(), TIMEOUT_MS);
  try {
    const respuesta = await fetch(segura.url.toString(), {
      method: 'GET',
      signal: control.signal,
      cache: 'no-store',
      headers: {
        Accept: 'text/calendar, text/plain;q=0.9, */*;q=0.5',
        'User-Agent': 'THE-TRIBE-Canales/1.0 (+https://boatingibiza.com)',
      },
    });
    if (!respuesta.ok) {
      return { ok: false, error: `El feed respondió con error ${respuesta.status}.` };
    }
    const longitud = Number(respuesta.headers.get('content-length') ?? '0');
    if (Number.isFinite(longitud) && longitud > MAX_BYTES) {
      return { ok: false, error: 'El feed supera el tamaño máximo permitido (2 MB).' };
    }
    const texto = await respuesta.text();
    if (texto.length > MAX_BYTES) {
      return { ok: false, error: 'El feed supera el tamaño máximo permitido (2 MB).' };
    }
    if (!/BEGIN:VCALENDAR/i.test(texto)) {
      return { ok: false, error: 'La respuesta no es un calendario iCal válido.' };
    }
    return { ok: true, texto };
  } catch {
    return {
      ok: false,
      error: control.signal.aborted
        ? 'El feed tardó demasiado en responder (10 s).'
        : 'No se pudo descargar el feed.',
    };
  } finally {
    clearTimeout(temporizador);
  }
}

/** Despliega las líneas plegadas del `.ics` (RFC 5545 §3.1). */
export function desplegarIcs(texto: string): string[] {
  const lineas = texto.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const salida: string[] = [];
  for (const linea of lineas) {
    if (/^[ \t]/.test(linea) && salida.length > 0) {
      salida[salida.length - 1] += linea.slice(1);
    } else {
      salida.push(linea);
    }
  }
  return salida;
}

type PropiedadIcs = { nombre: string; parametros: Record<string, string>; valor: string };

function parsearPropiedad(linea: string): PropiedadIcs | null {
  const separador = linea.indexOf(':');
  if (separador <= 0) return null;
  const cabecera = linea.slice(0, separador);
  const valor = linea.slice(separador + 1);
  const [nombre, ...resto] = cabecera.split(';');
  const parametros: Record<string, string> = {};
  for (const trozo of resto) {
    const igual = trozo.indexOf('=');
    if (igual > 0) {
      parametros[trozo.slice(0, igual).trim().toUpperCase()] = trozo.slice(igual + 1).trim();
    }
  }
  return { nombre: nombre.trim().toUpperCase(), parametros, valor };
}

function desescaparTexto(valor: string): string {
  return valor
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function partesEnZona(instanteMs: number, zona: string) {
  const partes = new Intl.DateTimeFormat('en-GB', {
    timeZone: zona,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(instanteMs));
  const valor = (tipo: string) => Number(partes.find((p) => p.type === tipo)?.value ?? 0);
  return {
    anio: valor('year'),
    mes: valor('month'),
    dia: valor('day'),
    hh: valor('hour'),
    mm: valor('minute'),
    ss: valor('second'),
  };
}

function zonaValida(zona: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zona });
    return true;
  } catch {
    return false;
  }
}

/** Hora de pared en `zona` → instante UTC (dos pasadas para saltos de DST). */
function instanteDesdeLocal(
  anio: number,
  mes: number,
  dia: number,
  hh: number,
  mm: number,
  ss: number,
  zona: string
): number {
  const objetivo = Date.UTC(anio, mes - 1, dia, hh, mm, ss);
  let instante = objetivo;
  for (let i = 0; i < 2; i += 1) {
    const p = partesEnZona(instante, zona);
    const comoUtc = Date.UTC(p.anio, p.mes - 1, p.dia, p.hh, p.mm, p.ss);
    instante -= comoUtc - objetivo;
  }
  return instante;
}

const dos = (n: number) => String(n).padStart(2, '0');

function fechaHoraDesdeInstante(instanteMs: number): FechaHoraIcs {
  const p = partesEnZona(instanteMs, ZONA_LOCAL);
  return { fecha: `${p.anio}-${dos(p.mes)}-${dos(p.dia)}`, hora: `${dos(p.hh)}:${dos(p.mm)}` };
}

const RE_FECHA_ICS = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?(Z)?$/i;

/** Convierte un `DTSTART`/`DTEND` iCal a fecha y hora locales de Ibiza. */
export function leerFechaHoraIcs(
  propiedad: PropiedadIcs | undefined
): { valor: FechaHoraIcs; todoElDia: boolean } | null {
  if (!propiedad) return null;
  const crudo = propiedad.valor.trim();
  if (propiedad.parametros.VALUE?.toUpperCase() === 'DATE' || /^\d{8}$/.test(crudo)) {
    const m = RE_FECHA_ICS.exec(crudo.slice(0, 8));
    if (!m) return null;
    return { valor: { fecha: `${m[1]}-${m[2]}-${m[3]}`, hora: null }, todoElDia: true };
  }
  const m = RE_FECHA_ICS.exec(crudo);
  if (!m) return null;
  const [anio, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const hh = Number(m[4] ?? 0);
  const mm = Number(m[5] ?? 0);
  const ss = Number(m[6] ?? 0);
  const tzid = propiedad.parametros.TZID?.trim() ?? '';
  if (m[7] || tzid.toUpperCase() === 'UTC') {
    return { valor: fechaHoraDesdeInstante(Date.UTC(anio, mes - 1, dia, hh, mm, ss)), todoElDia: false };
  }
  if (!tzid || /ibiza|madrid/i.test(tzid) || !zonaValida(tzid)) {
    return { valor: { fecha: `${m[1]}-${m[2]}-${m[3]}`, hora: `${dos(hh)}:${dos(mm)}` }, todoElDia: false };
  }
  return {
    valor: fechaHoraDesdeInstante(instanteDesdeLocal(anio, mes, dia, hh, mm, ss, tzid)),
    todoElDia: false,
  };
}

function sumarDias(fechaISO: string, dias: number): string {
  const [anio, mes, dia] = fechaISO.split('-').map(Number);
  const base = new Date(Date.UTC(anio, mes - 1, dia));
  const resultado = new Date(base.getTime() + dias * 24 * 60 * 60 * 1000);
  return `${resultado.getUTCFullYear()}-${dos(resultado.getUTCMonth() + 1)}-${dos(resultado.getUTCDate())}`;
}


function construirEvento(propiedades: Map<string, PropiedadIcs>): EventoIcsEntrante | null {
  const inicio = leerFechaHoraIcs(propiedades.get('DTSTART'));
  if (!inicio) return null;
  const finCrudo = leerFechaHoraIcs(propiedades.get('DTEND'));
  const fin = finCrudo ?? {
    valor: inicio.todoElDia
      ? { fecha: sumarDias(inicio.valor.fecha, 1), hora: null }
      : { ...inicio.valor },
    todoElDia: inicio.todoElDia,
  };
  const crudoEstado = propiedades.get('STATUS')?.valor.trim().toUpperCase() ?? '';
  const estado = crudoEstado === 'CANCELLED' ? 'cancelado' : crudoEstado === 'TENTATIVE' ? 'tentativo' : 'confirmado';
  const resumen = propiedades.get('SUMMARY');
  const descripcion = propiedades.get('DESCRIPTION');
  const ubicacion = propiedades.get('LOCATION');
  const uidProp = propiedades.get('UID')?.valor.trim();
  const uid =
    uidProp && uidProp.length > 0
      ? uidProp
      : `sin-uid-${inicio.valor.fecha}-${inicio.valor.hora ?? 'dia'}-${(resumen ? desescaparTexto(resumen.valor) : 'evento').slice(0, 24)}`;
  return {
    uid,
    resumen: resumen ? desescaparTexto(resumen.valor).slice(0, 200) : null,
    descripcion: descripcion ? desescaparTexto(descripcion.valor).slice(0, 1000) : null,
    ubicacion: ubicacion ? desescaparTexto(ubicacion.valor).slice(0, 200) : null,
    inicio: inicio.valor,
    fin: fin.valor,
    todoElDia: inicio.todoElDia,
    estado,
  };
}

/** Extrae los `VEVENT` de un `.ics` (despliega antes el plegado RFC 5545). */
export function parsearEventosIcs(texto: string): EventoIcsEntrante[] {
  const eventos: EventoIcsEntrante[] = [];
  let actual: Map<string, PropiedadIcs> | null = null;
  for (const linea of desplegarIcs(texto)) {
    const propiedad = parsearPropiedad(linea);
    if (!propiedad) continue;
    const valor = propiedad.valor.trim().toUpperCase();
    if (propiedad.nombre === 'BEGIN' && valor === 'VEVENT') {
      actual = new Map();
      continue;
    }
    if (propiedad.nombre === 'END' && valor === 'VEVENT') {
      if (actual) {
        const evento = construirEvento(actual);
        if (evento) eventos.push(evento);
      }
      actual = null;
      continue;
    }
    if (!actual) continue;
    if (!actual.has(propiedad.nombre)) actual.set(propiedad.nombre, propiedad);
  }
  return eventos;
}

/**
 * Días naturales (YYYY-MM-DD) que ocupa un evento en el huso de Ibiza.
 * El `DTEND` iCal es exclusivo: un día completo 15→16 ocupa solo el 15 y una
 * salida 15 10:00→16 00:00 ocupa también solo el 15.
 */
export function diasCubiertosPorEvento(evento: EventoIcsEntrante): string[] {
  const dias: string[] = [];
  const inicio = evento.inicio.fecha;
  let finInclusivo = evento.fin.fecha;
  if (evento.fin.fecha > inicio && (evento.todoElDia || evento.fin.hora === '00:00')) {
    finInclusivo = sumarDias(evento.fin.fecha, -1);
  }
  if (finInclusivo < inicio) finInclusivo = inicio;
  let cursor = inicio;
  for (let i = 0; i < 180 && cursor <= finInclusivo; i += 1) {
    dias.push(cursor);
    cursor = sumarDias(cursor, 1);
  }
  return dias;
}
