/**
 * Proveniencia y referidos del CRM (Bloque 3 de la Fase 7).
 *
 * Utilidades **puras** compartidas por el formulario público
 * (`/inquire/[agenciaId]`), el CRM (`/dashboard/leads`, `/dashboard/clients`),
 * las Server Actions y el cuadro de mando de `/dashboard/reports`.
 *
 * El canal se guarda como texto en `leads.proveniencia` y
 * `clientes.proveniencia` (migración `0026`). Cuando el cliente elige «Otro»,
 * el motivo libre viaja en `proveniencia_detalle`, y `referido_por` guarda la
 * persona que lo trae (amigo, concierge del hotel o agencia colaboradora).
 */

export const PROVENIENCIAS = [
  {
    valor: 'Instagram',
    etiqueta: 'Instagram',
    detalle: 'Redes sociales y contenido de la agencia',
  },
  {
    valor: 'WhatsApp',
    etiqueta: 'WhatsApp',
    detalle: 'Conversación directa con el equipo',
  },
  {
    valor: 'Web / Buscador',
    etiqueta: 'Web / Buscador',
    detalle: 'Formulario de la web o búsqueda en Google',
  },
  {
    valor: 'Recomendación / Referido',
    etiqueta: 'Recomendación / Referido',
    detalle: 'Un cliente, amigo o concierge te recomienda',
  },
  {
    valor: 'Hotel / Concierge',
    etiqueta: 'Hotel / Concierge',
    detalle: 'Recepción o concierge de un hotel',
  },
  {
    valor: 'Agencia colaboradora',
    etiqueta: 'Agencia colaboradora',
    detalle: 'Otra agencia o partner de la plataforma',
  },
  {
    valor: 'Otro',
    etiqueta: 'Otro',
    detalle: 'Cuéntanos cómo nos conociste',
  },
] as const;

export type Proveniencia = (typeof PROVENIENCIAS)[number]['valor'];

export const PROVENIENCIAS_VALORES = PROVENIENCIAS.map(
  (proveniencia) => proveniencia.valor
) as [Proveniencia, ...Proveniencia[]];

/** Valor que usa el informe para los registros sin canal informado. */
export const SIN_PROVENIENCIA = 'Sin dato';

/** ¿El valor es uno de los canales del catálogo? */
export function esProveniencia(valor: string | null | undefined): valor is Proveniencia {
  if (!valor) return false;
  return PROVENIENCIAS_VALORES.includes(valor as Proveniencia);
}

/**
 * Normaliza lo que hay guardado (incluidos los leads históricos, que solo
 * tenían `leads.source`) a una etiqueta del catálogo.
 */
export function normalizarProveniencia(valor: string | null | undefined): Proveniencia | null {
  if (!valor) return null;

  const limpio = valor.trim().toLowerCase();
  if (!limpio) return null;

  const directa = PROVENIENCIAS.find(
    (proveniencia) =>
      proveniencia.valor.toLowerCase() === limpio || proveniencia.etiqueta.toLowerCase() === limpio
  );
  if (directa) return directa.valor;

  // Valores heredados: `leads.source` del CRM y del formulario público.
  if (limpio.includes('instagram')) return 'Instagram';
  if (limpio.includes('whatsapp')) return 'WhatsApp';
  if (limpio.includes('web') || limpio.includes('formulario') || limpio.includes('buscador')) {
    return 'Web / Buscador';
  }
  if (
    limpio.includes('referid') ||
    limpio.includes('recomend') ||
    limpio.includes('boca a boca')
  ) {
    return 'Recomendación / Referido';
  }
  if (limpio.includes('hotel') || limpio.includes('concierge')) return 'Hotel / Concierge';
  if (limpio.includes('agencia') || limpio.includes('partner')) return 'Agencia colaboradora';

  return null;
}

/** Etiqueta legible de un canal; `null` cuando no hay dato. */
export function etiquetaProveniencia(valor: string | null | undefined): string | null {
  const clave = normalizarProveniencia(valor);
  if (!clave) return null;
  return PROVENIENCIAS.find((proveniencia) => proveniencia.valor === clave)?.etiqueta ?? clave;
}

/** ¿Hay que pedir el detalle libre? Solo para el canal «Otro». */
export function requiereDetalleProveniencia(valor: string | null | undefined): boolean {
  return normalizarProveniencia(valor) === 'Otro';
}

/** Texto final de la celda: canal (+ detalle entre paréntesis). */
export function provenienciaLegible(
  proveniencia: string | null | undefined,
  detalle?: string | null
): string | null {
  const etiqueta = etiquetaProveniencia(proveniencia);
  if (!etiqueta) return null;

  const limpio = (detalle ?? '').trim();
  return etiqueta === 'Otro' && limpio ? `${etiqueta} · ${limpio}` : etiqueta;
}
