import type { Database } from '@/utils/database.types';

/**
 * Constantes y tipos compartidos por la operación diaria (v3 §3.2 y §10).
 * Vive fuera de `app/actions/operacion.ts` porque un módulo `"use server"`
 * solo puede exportar funciones asíncronas.
 */

/** Puestos que se asignan a una salida (v3 §3.2). */
export const PUESTOS_OPERACION = [
  'capitán',
  'marinero/azafata',
  'coordinador de oficina',
  'mantenimiento/limpieza',
  'comercial',
  'personal de servicio',
] as const;

export type PuestoOperacion = (typeof PUESTOS_OPERACION)[number];

/** Métodos de cobro manual del saldo admitidos por `cobrar_saldo_manual`. */
export const METODOS_COBRO_SALDO = [
  { valor: 'efectivo', etiqueta: 'Efectivo' },
  { valor: 'tpv', etiqueta: 'TPV (tarjeta)' },
] as const;

export type MetodoCobroSaldo = (typeof METODOS_COBRO_SALDO)[number]['valor'];

/** Fila de `public.operacion_salidas(...)` (v3 §10). */
export type SalidaOperacion =
  Database['public']['Functions']['operacion_salidas']['Returns'][number];

/** Trabajador asignable a una salida. */
export type TrabajadorOperacion = {
  id: string;
  nombre: string;
  puesto: string | null;
  email: string | null;
};

/** Roles de salida THE TRIBE (`reserva_tripulacion.rol_en_salida`, 0033). */
export const ROLES_TRIPULACION_SALIDA = ['marinero', 'azafata', 'otro'] as const;
export type RolTripulacionSalida = (typeof ROLES_TRIPULACION_SALIDA)[number];

export type ResultadoAccion<T> = { ok: true; data: T } | { ok: false; error: string };

/** Fecha de hoy en formato `YYYY-MM-DD` (hora local del navegador). */
export function fechaHoyISO(): string {
  const ahora = new Date();
  const mes = String(ahora.getMonth() + 1).padStart(2, '0');
  const dia = String(ahora.getDate()).padStart(2, '0');
  return `${ahora.getFullYear()}-${mes}-${dia}`;
}

/** Desplaza una fecha ISO `YYYY-MM-DD` un número de días. */
export function desplazarFechaISO(fechaISO: string, dias: number): string {
  const base = new Date(`${fechaISO}T00:00:00`);
  base.setDate(base.getDate() + dias);
  const mes = String(base.getMonth() + 1).padStart(2, '0');
  const dia = String(base.getDate()).padStart(2, '0');
  return `${base.getFullYear()}-${mes}-${dia}`;
}

/** `10:00:00` → `10:00`. */
export function formatearHora(hora: string | null): string {
  if (!hora) return '—';
  return hora.slice(0, 5);
}

/** Etiqueta legible de una franja: `10:00–13:30` o la clave si no hay horas. */
export function formatearFranja(salida: Pick<SalidaOperacion, 'hora_inicio' | 'hora_fin' | 'clave_franja'>): string {
  if (!salida.hora_inicio || !salida.hora_fin) return salida.clave_franja;
  return `${formatearHora(salida.hora_inicio)}–${formatearHora(salida.hora_fin)}`;
}

/**
 * Extrae las horas de una clave de franja `HH:MM-HH:MM (Nombre)`.
 * La usan las pantallas que solo tienen `reservas.clave_franja` (Reservas) para
 * pintar el horario en el itinerario tipo calendario.
 */
export function horasDeClaveFranja(clave: string | null | undefined): {
  inicio: string | null;
  fin: string | null;
} {
  if (!clave) return { inicio: null, fin: null };

  const coincidencia = clave.match(/^(\d{2}:\d{2})\s*[-–]\s*(\d{2}:\d{2})/);
  if (!coincidencia) return { inicio: null, fin: null };

  return { inicio: coincidencia[1], fin: coincidencia[2] };
}

/** Importe en euros con dos decimales. */
export function formatearEuros(importe: number | null): string {
  return `${Number(importe ?? 0).toFixed(2)} €`;
}
