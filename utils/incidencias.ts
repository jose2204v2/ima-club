/**
 * Constantes y tipos compartidos del módulo de incidencias operativas
 * (v3 §3.3 y §10). Viven fuera de `app/actions/incidencias.ts` porque un módulo
 * `"use server"` solo puede exportar funciones asíncronas.
 */

/** Tipos de incidencia admitidos por `incidencias.tipo` (migración 0021). */
export const TIPOS_INCIDENCIA = [
  { valor: 'meteorologia', etiqueta: 'Meteorología' },
  { valor: 'averia', etiqueta: 'Avería' },
  { valor: 'retraso_cliente', etiqueta: 'Retraso del cliente' },
  { valor: 'otro', etiqueta: 'Otro' },
] as const;

export type TipoIncidencia = (typeof TIPOS_INCIDENCIA)[number]['valor'];

export const ETIQUETA_TIPO_INCIDENCIA: Record<TipoIncidencia, string> = {
  meteorologia: 'Meteorología',
  averia: 'Avería',
  retraso_cliente: 'Retraso del cliente',
  otro: 'Otro',
};

/** Estados del enum `incident_status` de PostgreSQL. */
export const ETIQUETA_ESTADO_INCIDENCIA: Record<string, string> = {
  abierta: 'Abierta',
  en_revision: 'En revisión',
  resuelta: 'Resuelta',
};
