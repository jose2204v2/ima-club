/**
 * Constantes y tipos compartidos del módulo de incidencias operativas
 * (v3 §3.3 y §10). Viven fuera de `app/actions/incidencias.ts` porque un módulo
 * `"use server"` solo puede exportar funciones asíncronas.
 */

/** Tipos de incidencia admitidos por `incidencias.tipo` (migración 0025). */
export const TIPOS_INCIDENCIA = [
  { valor: 'meteorologia', etiqueta: 'Meteorología / No zarpó' },
  { valor: 'no_show', etiqueta: 'Cliente no asistió (No-Show)' },
  { valor: 'averia', etiqueta: 'Avería' },
  { valor: 'retraso_cliente', etiqueta: 'Retraso grave del cliente' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const;

export type TipoIncidencia = (typeof TIPOS_INCIDENCIA)[number]['valor'];

export const ETIQUETA_TIPO_INCIDENCIA: Record<TipoIncidencia, string> = {
  meteorologia: 'Meteorología',
  no_show: 'No-Show',
  averia: 'Avería',
  retraso_cliente: 'Retraso del cliente',
  otro: 'Otro',
};

/** Resoluciones pactadas de un contratiempo (`incidencias.resolucion`, 0025). */
export const RESOLUCIONES_INCIDENCIA = [
  {
    valor: 'pendiente',
    etiqueta: 'Pendiente',
    descripcion: 'Aún no se ha acordado nada con el cliente.',
  },
  {
    valor: 'reprogramada',
    etiqueta: 'Reprogramada',
    descripcion: 'Se mueve la salida a otra fecha sin coste para el cliente.',
  },
  {
    valor: 'reembolso_fuerza_mayor',
    etiqueta: 'Reembolso por fuerza mayor',
    descripcion: 'Se devuelve el importe según la política de cancelación (v3 §8).',
  },
  {
    valor: 'sin_reembolso_noshow',
    etiqueta: 'Sin reembolso (No-Show)',
    descripcion: 'El cliente no se presentó: se aplica la política por defecto.',
  },
  {
    valor: 'penalizacion',
    etiqueta: 'Penalización aplicada',
    descripcion: 'Se retiene un importe acordado como penalización.',
  },
] as const;

export type ResolucionIncidencia = (typeof RESOLUCIONES_INCIDENCIA)[number]['valor'];

export const ETIQUETA_RESOLUCION_INCIDENCIA: Record<ResolucionIncidencia, string> = {
  pendiente: 'Pendiente',
  reprogramada: 'Reprogramada',
  reembolso_fuerza_mayor: 'Reembolso fuerza mayor',
  sin_reembolso_noshow: 'Sin reembolso (No-Show)',
  penalizacion: 'Penalización',
};

/** Estados del enum `incident_status` de PostgreSQL. */
export const ETIQUETA_ESTADO_INCIDENCIA: Record<string, string> = {
  abierta: 'Abierta',
  en_revision: 'En revisión',
  resuelta: 'Resuelta',
};
