/**
 * Formato determinista para el portal público `/client/[id]`.
 *
 * El portal se renderiza primero en el servidor (Vercel, zona horaria UTC) y
 * luego se hidrata en el navegador del cliente (Europe/Madrid). Cualquier
 * formateo que dependa de la zona horaria o del locale del runtime produce un
 * HTML distinto entre servidor y cliente y React lanza el error #418
 * (hydration mismatch).
 *
 * Reglas de este módulo:
 * - Todas las fechas y horas se formatean con `timeZone: 'Europe/Madrid'`.
 * - Las fechas `YYYY-MM-DD` se interpretan al mediodía UTC, así ningún
 *   desplazamiento horario puede cambiar el día mostrado.
 * - Los espacios no separables que inserta `Intl` se normalizan a un espacio
 *   normal para que el markup sea byte a byte idéntico en servidor y cliente.
 */

export const ZONA_HORARIA_PORTAL = 'Europe/Madrid';

const normalizarEspacios = (texto: string) => texto.replace(/[\u00a0\u2007\u202f\u2060]/g, ' ');

const formatoEuros = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const formatoFecha = new Intl.DateTimeFormat('es-ES', {
  timeZone: ZONA_HORARIA_PORTAL,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const formatoHora = new Intl.DateTimeFormat('es-ES', {
  timeZone: ZONA_HORARIA_PORTAL,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function aFecha(valor: string | null | undefined): Date | null {
  if (!valor) return null;
  const texto = valor.trim();
  if (!texto) return null;

  const date = /^\d{4}-\d{2}-\d{2}$/.test(texto)
    ? new Date(`${texto}T12:00:00Z`)
    : new Date(texto);

  return Number.isNaN(date.getTime()) ? null : date;
}

/** Importe en euros con separadores es-ES estables entre servidor y navegador. */
export function formatearEuros(importe: number): string {
  return normalizarEspacios(formatoEuros.format(Number.isFinite(importe) ? importe : 0));
}

/** Fecha `YYYY-MM-DD` (o ISO completa) en formato `dd/mm/aaaa` de Madrid. */
export function formatearFecha(fecha: string | null | undefined): string {
  const date = aFecha(fecha);
  if (!date) return fecha ?? '';
  return normalizarEspacios(formatoFecha.format(date));
}

/** Hora `HH:MM` (24 h) en zona Europe/Madrid a partir de un timestamp ISO. */
export function formatearHora(iso: string | null | undefined): string {
  const date = aFecha(iso);
  if (!date) return '';
  return normalizarEspacios(formatoHora.format(date));
}
