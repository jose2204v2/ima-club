'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import type { Database } from '@/utils/database.types';

/**
 * Acciones de disponibilidad y TBC (v3 §5.2 paso 3 y §5.3).
 * Toda la lógica de negocio (fechas pasadas, solapes, expiración) vive en las
 * funciones PostgreSQL `reservar_tbc`, `liberar_tbc`, `liberar_tbc_expirados` y
 * `barcos_disponibles`; aquí solo se valida la entrada con Zod y se traduce el
 * error de la BD a un resultado tipado.
 */

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export type BarcoDisponible =
  Database['public']['Functions']['barcos_disponibles']['Returns'][number];

export type TbcCreado = {
  disponibilidadId: string;
  expiraEl: string;
  minutosTbc: number;
};

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador UUID inválido'
  );

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD')
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), 'Fecha inválida');

const claveFranjaSchema = z
  .string()
  .trim()
  .min(1, 'La franja es obligatoria')
  .max(120, 'La franja es demasiado larga');

const tbcSchema = z.object({
  barcoId: uuidSchema,
  fecha: fechaSchema,
  claveFranja: claveFranjaSchema,
  agenciaId: uuidSchema.optional(),
});

const liberarTbcSchema = tbcSchema.pick({
  barcoId: true,
  fecha: true,
  claveFranja: true,
});

const barcosDisponiblesSchema = z.object({
  fecha: fechaSchema,
  claveFranja: claveFranjaSchema,
  agenciaId: uuidSchema.optional(),
});

export type TbcInput = z.input<typeof tbcSchema>;
export type LiberarTbcInput = z.input<typeof liberarTbcSchema>;
export type BarcosDisponiblesInput = z.input<typeof barcosDisponiblesSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

async function clienteAutenticado() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/**
 * 0047: la RPC `reservar_tbc` lanza `42501` con «Acuerdo pendiente de firma: …»
 * cuando la agencia no tiene un acuerdo firmado por ambas partes que cubra el
 * barco. Se traduce a un mensaje accionable para la pantalla.
 */
const AVISO_ACUERDO_PENDIENTE_TBC =
  'Tu acuerdo con el armador está pendiente de firma: abre «Acuerdos», firma las condiciones y vuelve a intentarlo.';

function mensajeErrorTbc(mensaje: string): string {
  if (mensaje.includes('Acuerdo pendiente de firma')) return AVISO_ACUERDO_PENDIENTE_TBC;
  return mensaje;
}

/** Bloquea una franja en TBC para la agencia del usuario (v3 §5.2 paso 3). */
export async function crearTbc(input: TbcInput): Promise<ActionResult<TbcCreado>> {
  const parsed = tbcSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { barcoId, fecha, claveFranja, agenciaId } = parsed.data;

  const { data, error } = await supabase.rpc('reservar_tbc', {
    p_barco_id: barcoId,
    p_fecha: fecha,
    p_clave_franja: claveFranja,
    p_agencia_id: agenciaId ?? null,
  });

  if (error) return { ok: false, error: mensajeErrorTbc(error.message) };

  const row = data?.[0];
  if (!row) return { ok: false, error: 'La base de datos no devolvió el TBC creado.' };

  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/calendar');

  return {
    ok: true,
    data: {
      disponibilidadId: row.disponibilidad_id,
      expiraEl: row.expira_el,
      minutosTbc: row.minutos_tbc,
    },
  };
}

/** Libera el TBC de una franja antes de que caduque. */
export async function liberarTbc(
  input: LiberarTbcInput
): Promise<ActionResult<{ liberado: boolean }>> {
  const parsed = liberarTbcSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { barcoId, fecha, claveFranja } = parsed.data;

  const { data, error } = await supabase.rpc('liberar_tbc', {
    p_barco_id: barcoId,
    p_fecha: fecha,
    p_clave_franja: claveFranja,
  });

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/calendar');

  return { ok: true, data: { liberado: data === true } };
}

/** Libera todos los TBC caducados y avisa a las agencias (idempotente). */
export async function liberarTbcExpirados(): Promise<ActionResult<{ liberados: number }>> {
  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { data, error } = await supabase.rpc('liberar_tbc_expirados', {});
  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/calendar');

  return { ok: true, data: { liberados: data ?? 0 } };
}

/** Barcos de los acuerdos de la agencia que están libres para fecha + franja. */
export async function consultarBarcosDisponibles(
  input: BarcosDisponiblesInput
): Promise<ActionResult<BarcoDisponible[]>> {
  const parsed = barcosDisponiblesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { fecha, claveFranja, agenciaId } = parsed.data;

  // Persiste la liberación de TBC caducados antes de listar (no bloquea si falla).
  await supabase.rpc('liberar_tbc_expirados', {});

  const { data, error } = await supabase.rpc('barcos_disponibles', {
    p_fecha: fecha,
    p_clave_franja: claveFranja,
    p_agencia_id: agenciaId ?? null,
  });

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: data ?? [] };
}
