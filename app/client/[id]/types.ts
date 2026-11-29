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

export type PortalPropuesta = {
  id: string;
  barcoNombre: string;
  barcoCapacidad: number | null;
  agenciaNombre: string;
  fecha: string;
  claveFranja: string;
  estado: string;
};

export type PortalTbc = {
  estado: string;
  expiraEl: string | null;
} | null;

export type PortalReserva = {
  id: string;
  estado: string;
  total: number;
} | null;
