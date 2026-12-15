/**
 * Tipos serializables que el Server Component del portal pasa al componente
 * cliente. Nunca incluyen datos internos (capitán, comisiones, márgenes).
 */

export type PortalLinea = {
  tipo: string;
  concepto: string;
  destinatario: string;
  importe: number;
  pctDeposito: number | null;
};

export type PortalMensaje = {
  id: string;
  remitente: 'client' | 'agent' | string;
  contenido: string;
  creadoEl: string;
};

/** Modalidad de tarifa del barco (`barcos.modalidad_tarifa`, 0031). */
export type PortalModalidadTarifa = 'todo_incluido' | 'solo_barco' | 'pendiente_confirmar';

export type PortalPropuesta = {
  id: string;
  barcoNombre: string;
  barcoCapacidad: number | null;
  /** Modalidad de tarifa: decide el aviso de incluido/aparte en el resumen. */
  modalidadTarifa?: PortalModalidadTarifa;
  agenciaNombre: string;
  fecha: string;
  claveFranja: string;
  estado: string;
};

export type PortalTbc = {
  estado: string;
  expiraEl: string | null;
} | null;

/** Extra gratuito incluido de serie en el barco (`barco_incluidos`, 0036). */
export type PortalIncluido = {
  nombre: string;
};

export type PortalReserva = {
  id: string;
  estado: string;
  total: number;
} | null;

/** Foto de la galería del barco (bucket `barcos-media`) — Fase 5. */
export type PortalGaleria = string[];

/** Experiencia a bordo (`barcos.experiencias`) que el armador quiere mostrar. */
export type PortalExperiencia = {
  titulo: string;
  descripcion: string;
  imagenUrl: string | null;
};

/**
 * Asesor que firma la propuesta: la foto editorial «diseñada para ti» de la
 * cabecera. Nunca incluye datos internos (comisiones, tarifas del armador).
 */
export type PortalAsesor = {
  nombre: string;
  avatarUrl: string | null;
} | null;

import type { DisenoPropuesta } from '@/utils/captacion-visual';

/**
 * Diseño visual de la agencia aplicado a esta página (ampliación de Fase 9).
 * Solo cambia presentación: nunca incluye importes ni datos internos.
 */
export type PortalDiseno = DisenoPropuesta;
