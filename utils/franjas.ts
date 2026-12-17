import type { Database } from '@/utils/database.types';

/**
 * Franjas horarias configurables por armador (v3 §4 #8 y §5.3).
 *
 * La `clave` es la fuente de verdad que comparten la UI, `disponibilidad`
 * (`clave_franja`) y el motor de TBC (`reservar_tbc`), así que su formato es
 * siempre `HH:MM-HH:MM (Nombre)`.
 *
 * Vive fuera de `app/actions/franjas.ts` porque un módulo `"use server"` solo
 * puede exportar funciones asíncronas.
 */

export type FranjaHoraria = {
  id: string;
  empresaId: string | null;
  puerto: string | null;
  nombre: string;
  clave: string;
  horaInicio: string;
  horaFin: string;
};

type FranjaRow = Database['public']['Tables']['franjas_horarias']['Row'];

/** Columnas mínimas que necesita la UI (el `select` no trae created_at/updated_at). */
type FranjaBase = Pick<
  FranjaRow,
  'id' | 'empresa_id' | 'puerto' | 'nombre' | 'clave' | 'hora_inicio' | 'hora_fin'
>;

/** Puertos habituales del piloto (el armador puede escribir otros). */
export const PUERTOS_HABITUALES = [
  'San Antonio',
  'Ibiza ciudad',
  'Marina Ibiza',
  'Botafoc',
  'Santa Eulalia',
  'Cala Llonga',
];

/**
 * Catálogo de plataforma que ya usaban Propuestas y Calendario. Se mantiene como
 * respaldo para que la UI siga funcionando si un barco aún no tiene franjas
 * propias cargadas (compatibilidad con las existentes).
 */
export const FRANJAS_POR_DEFECTO: FranjaHoraria[] = [
  {
    id: 'def-morning',
    empresaId: null,
    puerto: 'San Antonio',
    nombre: 'Morning',
    clave: '10:00-13:30 (Morning)',
    horaInicio: '10:00',
    horaFin: '13:30',
  },
  {
    id: 'def-afternoon',
    empresaId: null,
    puerto: 'San Antonio',
    nombre: 'Afternoon',
    clave: '14:00-17:30 (Afternoon)',
    horaInicio: '14:00',
    horaFin: '17:30',
  },
  {
    id: 'def-sunset',
    empresaId: null,
    puerto: 'San Antonio',
    nombre: 'Sunset',
    clave: '18:00-21:30 (Sunset)',
    horaInicio: '18:00',
    horaFin: '21:30',
  },
  {
    id: 'def-full-day-tarde',
    empresaId: null,
    puerto: 'San Antonio',
    nombre: 'Full Day Tarde',
    clave: '14:00-21:00 (Full Day Tarde)',
    horaInicio: '14:00',
    horaFin: '21:00',
  },
  {
    id: 'def-full-day-manana',
    empresaId: null,
    puerto: 'San Antonio',
    nombre: 'Full Day Mañana',
    clave: '10:00-17:00 (Full Day Mañana)',
    horaInicio: '10:00',
    horaFin: '17:00',
  },
];

/** `10:00:00` → `10:00`. */
export function normalizarHora(hora: string | null | undefined): string {
  return (hora ?? '').slice(0, 5);
}

/** Convierte una fila de `franjas_horarias` al tipo de la UI. */
export function filaAFranja(fila: FranjaBase): FranjaHoraria {
  return {
    id: fila.id,
    empresaId: fila.empresa_id,
    puerto: fila.puerto,
    nombre: fila.nombre,
    clave: fila.clave,
    horaInicio: normalizarHora(fila.hora_inicio),
    horaFin: normalizarHora(fila.hora_fin),
  };
}

/** Construye la clave exacta que espera `disponibilidad.clave_franja`. */
export function claveFranja(nombre: string, horaInicio: string, horaFin: string): string {
  return `${horaInicio}-${horaFin} (${nombre})`;
}

/** Separa una clave en horas (`10:00–13:30`) y etiqueta (`Morning`). */
export function formatearClaveFranja(clave: string): {
  horas: string;
  etiqueta: string | null;
} {
  const match = clave.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})\s*(?:\((.*)\))?/);
  if (!match) return { horas: clave, etiqueta: null };
  return {
    horas: `${match[1]}–${match[2]}`,
    etiqueta: match[3]?.trim() || null,
  };
}

/**
 * Ordena las franjas como se lee un día (hora de inicio y, a igualdad, de fin).
 * Los tramos de temporada agrupan por `half` / `full`, así que la UI que pinta
 * una rejilla horaria necesita este orden natural.
 */
export function ordenarFranjasPorHora(franjas: FranjaHoraria[]): FranjaHoraria[] {
  return [...franjas].sort(
    (a, b) =>
      a.horaInicio.localeCompare(b.horaInicio) ||
      a.horaFin.localeCompare(b.horaFin) ||
      a.nombre.localeCompare(b.nombre)
  );
}

/** Duración en horas entre dos horas `HH:MM` (0 si no es válida). */
export function duracionHorasFranja(horaInicio: string, horaFin: string): number {
  const [h1, m1] = horaInicio.split(':').map(Number);
  const [h2, m2] = horaFin.split(':').map(Number);
  if (![h1, m1, h2, m2].every((valor) => Number.isFinite(valor))) return 0;
  const minutos = h2 * 60 + m2 - (h1 * 60 + m1);
  if (minutos <= 0) return 0;
  return Math.round((minutos / 60) * 100) / 100;
}

/** `4` → `4 h`; `3.5` → `3.5 h`. */
export function formatearDuracion(horas: number): string {
  if (!Number.isFinite(horas) || horas <= 0) return '—';
  return `${Number.isInteger(horas) ? horas : horas.toFixed(1)} h`;
}
