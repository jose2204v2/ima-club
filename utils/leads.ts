import { FRANJAS_POR_DEFECTO, type FranjaHoraria } from '@/utils/franjas';

/**
 * Embudo comercial de Leads (v3 §3.3 y §5.2).
 *
 * Utilidades **puras** compartidas por el formulario público
 * (`/inquire/[agenciaId]`), el CRM (`/dashboard/leads`) y las Server Actions de
 * conversión asistida. Vive fuera de `app/actions/*` porque un módulo
 * `"use server"` solo puede exportar funciones asíncronas.
 */

/** Franjas que puede pedir un cliente potencial en el formulario público. */
export const FRANJAS_PREFERIDAS = [
  { valor: 'Full Day', etiqueta: 'Full Day', detalle: 'Día completo' },
  { valor: 'Morning', etiqueta: 'Morning', detalle: 'Mañana' },
  { valor: 'Afternoon', etiqueta: 'Afternoon', detalle: 'Tarde' },
  { valor: 'Sunset', etiqueta: 'Sunset', detalle: 'Atardecer' },
] as const;

export type FranjaPreferida = (typeof FRANJAS_PREFERIDAS)[number]['valor'];

export const FRANJAS_PREFERIDAS_VALORES = FRANJAS_PREFERIDAS.map(
  (franja) => franja.valor
) as [FranjaPreferida, ...FranjaPreferida[]];

/** Palabras que identifican cada preferencia dentro de `franjas_horarias`. */
const CLAVES_PREFERENCIA: Record<FranjaPreferida, string[]> = {
  'Full Day': ['full day', 'full-day', 'dia completo', 'día completo'],
  Morning: ['morning', 'mañana', 'manana'],
  Afternoon: ['afternoon', 'tarde'],
  Sunset: ['sunset', 'atardecer', 'sunrise'],
};

/** ¿El texto es una de las franjas preferidas del formulario público? */
export function esFranjaPreferida(valor: string | null | undefined): valor is FranjaPreferida {
  if (!valor) return false;
  return FRANJAS_PREFERIDAS_VALORES.includes(valor as FranjaPreferida);
}

/** Normaliza la preferencia guardada en el lead (`Sunset `, `full day`…). */
export function normalizarFranjaPreferida(
  valor: string | null | undefined
): FranjaPreferida | null {
  if (!valor) return null;
  const limpio = valor.trim().toLowerCase();
  if (!limpio) return null;

  const encontrada = FRANJAS_PREFERIDAS.find(
    (franja) =>
      franja.valor.toLowerCase() === limpio || franja.etiqueta.toLowerCase() === limpio
  );
  if (encontrada) return encontrada.valor;

  const porPalabra = (Object.keys(CLAVES_PREFERENCIA) as FranjaPreferida[]).find((clave) =>
    CLAVES_PREFERENCIA[clave].some((palabra) => limpio.includes(palabra))
  );
  return porPalabra ?? null;
}

/** `Ana María López` → `{ nombre: 'Ana', apellidos: 'María López' }`. */
export function dividirNombreCompleto(completo: string): {
  nombre: string;
  apellidos: string;
} {
  const limpio = (completo ?? '').trim().replace(/\s+/g, ' ');
  if (!limpio) return { nombre: '', apellidos: '' };

  const [nombre, ...resto] = limpio.split(' ');
  return { nombre, apellidos: resto.join(' ') };
}

/**
 * Clave exacta de `disponibilidad.clave_franja` más parecida a la franja que
 * pidió el cliente (`Full Day` → `10:00-17:00 (Full Day Mañana)`).
 *
 * Nunca inventa una clave: si no hay coincidencia devuelve la primera franja
 * disponible del catálogo, que es una clave real del motor de TBC.
 */
export function franjaDePreferencia(
  preferencia: string | null | undefined,
  franjas: FranjaHoraria[] = FRANJAS_POR_DEFECTO
): string {
  const catalogo = franjas.length > 0 ? franjas : FRANJAS_POR_DEFECTO;
  const clave = normalizarFranjaPreferida(preferencia);

  if (clave) {
    const palabras = CLAVES_PREFERENCIA[clave];
    const coincidencias = catalogo
      .filter((franja) => {
        const texto = `${franja.nombre} ${franja.clave}`.toLowerCase();
        return palabras.some((palabra) => texto.includes(palabra));
      })
      .sort((a, b) => a.horaInicio.localeCompare(b.horaInicio));

    if (coincidencias.length > 0) return coincidencias[0].clave;
  }

  return catalogo[0].clave;
}

/** Etiqueta corta de la franja pedida, para avisos en el CRM. */
export function etiquetaFranjaPreferida(valor: string | null | undefined): string | null {
  const clave = normalizarFranjaPreferida(valor);
  if (!clave) return null;
  return FRANJAS_PREFERIDAS.find((franja) => franja.valor === clave)?.etiqueta ?? clave;
}

/* =============================================================================
 * Mensaje de bienvenida al lead (Bloque 3 de la Fase 7)
 * ============================================================================= */

/**
 * Plantilla de bienvenida por defecto cuando la agencia no ha personalizado
 * `empresas.plantilla_bienvenida_lead` en `/dashboard/config`.
 * Marcadores disponibles: `{nombre}`, `{barco}`, `{fecha}` y `{agencia}`.
 */
export const PLANTILLA_BIENVENIDA_POR_DEFECTO =
  '¡Hola {nombre}! Soy tu asesor en {agencia}. ¿Te ayudo a preparar tu charter de {fecha}?';

export type DatosPlantillaBienvenida = {
  nombre?: string | null;
  barco?: string | null;
  fecha?: string | null;
  agencia?: string | null;
};

/**
 * Rellena los marcadores de la plantilla de bienvenida.
 *
 * Si un dato no existe se usa un texto neutro en lugar de un hueco vacío, así el
 * mismo mensaje sirve para el email (Resend) y para WhatsApp (Meta Cloud API) y
 * la vista previa de Configuración muestra exactamente lo que recibirá el lead.
 */
export function renderizarPlantillaBienvenida(
  plantilla: string | null | undefined,
  datos: DatosPlantillaBienvenida
): string {
  const base = (plantilla ?? '').trim() || PLANTILLA_BIENVENIDA_POR_DEFECTO;
  const nombre = (datos.nombre ?? '').trim() || 'viajero/a';
  const barco = (datos.barco ?? '').trim() || 'nuestros barcos';
  const fecha = (datos.fecha ?? '').trim() || 'tu próxima escapada';
  const agencia = (datos.agencia ?? '').trim() || 'Boating Ibiza';

  return base
    .replace(/\{nombre\}/g, nombre)
    .replace(/\{barco\}/g, barco)
    .replace(/\{fecha\}/g, fecha)
    .replace(/\{agencia\}/g, agencia);
}


/** Sugerencia editable que devuelve la Server Action (nada guardado todavía). */
export type SugerenciaPropuesta = {
  leadId: string;
  barcoId: string;
  barcoNombre: string;
  capacidad: number | null;
  fecha: string;
  claveFranja: string;
  franjaHoras: string;
  precioBase: number;
  margen: number;
  total: number;
  mensaje: string;
  origen: 'ia' | 'heuristica';
  motivo: string;
};

/** Resultado de convertir un lead en propuesta con TBC. */
export type ConversionLeadResultado = {
  propuestaId: string;
  clienteId: string | null;
  portalUrl: string;
  mensaje: string;
  barcoNombre: string;
  tbcExpiraEl: string | null;
  aviso: string | null;
};
