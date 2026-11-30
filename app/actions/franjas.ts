'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { tieneTipo } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';
import { claveFranja, filaAFranja, type FranjaHoraria } from '@/utils/franjas';

/**
 * Franjas horarias configurables (v3 §4 #8 y §5.3).
 *
 * - El **armador** (o el admin de plataforma) gestiona las franjas de su
 *   empresa activa: listar, crear, editar y eliminar.
 * - Cualquier usuario autenticado consulta las franjas de un barco: el armador
 *   ve las suyas y la **agencia con acuerdo** ve las del armador (RLS de `0019`).
 *
 * La `clave` (`HH:MM-HH:MM (Nombre)`) es la que se guarda en
 * `disponibilidad.clave_franja` y la que usa el motor de TBC; por eso nunca se
 * recibe desde el cliente, se calcula aquí.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const camposFranja = z.object({
  nombre: z
    .string()
    .trim()
    .min(2, 'Pon un nombre a la franja (ej. Mañana 4h)')
    .max(60, 'El nombre es demasiado largo'),
  puerto: z.string().trim().max(80, 'El puerto es demasiado largo').optional(),
  horaInicio: z.string().regex(HORA_RE, 'La hora de inicio debe ser HH:MM'),
  horaFin: z.string().regex(HORA_RE, 'La hora de fin debe ser HH:MM'),
});

const horasOrdenadas = (datos: { horaInicio: string; horaFin: string }) =>
  datos.horaFin > datos.horaInicio;

const crearFranjaSchema = camposFranja.refine(horasOrdenadas, {
  message: 'La hora de fin debe ser posterior a la hora de inicio',
  path: ['horaFin'],
});

const actualizarFranjaSchema = camposFranja
  .extend({ franjaId: uuidSchema })
  .refine(horasOrdenadas, {
    message: 'La hora de fin debe ser posterior a la hora de inicio',
    path: ['horaFin'],
  });

const eliminarFranjaSchema = z.object({ franjaId: uuidSchema });
const consultarFranjasSchema = z.object({ barcoId: uuidSchema });

export type NuevaFranjaInput = {
  nombre: string;
  puerto?: string;
  horaInicio: string;
  horaFin: string;
};

export type EditarFranjaInput = NuevaFranjaInput & { franjaId: string };

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Traduce los errores de Postgres a mensajes de negocio. */
function mensajeFranja(error: { code?: string; message: string }): string {
  if (error.code === '23505') return 'Ya tienes una franja con ese mismo horario y nombre.';
  if (error.code === '42501') return 'No tienes permiso para modificar las franjas de esta empresa.';
  return error.message;
}

/** Empresa activa del usuario, exigiendo que sea armador (o admin de plataforma). */
async function contextoArmador() {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { error: 'Sesión no válida.' } as const;

  const empresa = contexto.empresaActiva;
  if (!empresa) return { error: 'No tienes una empresa activa.' } as const;

  if (!tieneTipo(empresa, 'armador') && !contexto.esAdminPlataforma) {
    return { error: 'Solo el armador puede gestionar sus franjas de salida.' } as const;
  }

  return { contexto, empresa } as const;
}

function revalidarFranjas(): void {
  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard/calendar');
  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/rates');
}

/** Lista las franjas propias de la empresa activa del armador. */
export async function listarMisFranjas(): Promise<ResultadoAccion<FranjaHoraria[]>> {
  const sesion = await contextoArmador();
  if ('error' in sesion) return { ok: false, error: sesion.error ?? 'Sesión no válida.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('franjas_horarias')
    .select('id, empresa_id, puerto, nombre, clave, hora_inicio, hora_fin')
    .eq('empresa_id', sesion.empresa.empresaId)
    .order('hora_inicio', { ascending: true });

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: (data ?? []).map(filaAFranja) };
}

/** Catálogo de franjas de plataforma (`empresa_id IS NULL`), solo lectura. */
export async function listarFranjasCatalogo(): Promise<ResultadoAccion<FranjaHoraria[]>> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('franjas_horarias')
    .select('id, empresa_id, puerto, nombre, clave, hora_inicio, hora_fin')
    .is('empresa_id', null)
    .order('hora_inicio', { ascending: true });

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: (data ?? []).map(filaAFranja) };
}

/** Crea una franja propia del armador activo. */
export async function crearFranja(
  input: NuevaFranjaInput
): Promise<ResultadoAccion<{ franjaId: string }>> {
  const parsed = crearFranjaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const sesion = await contextoArmador();
  if ('error' in sesion) return { ok: false, error: sesion.error ?? 'Sesión no válida.' };

  const supabase = await createClient();
  const { nombre, puerto, horaInicio, horaFin } = parsed.data;

  const { data, error } = await supabase
    .from('franjas_horarias')
    .insert({
      empresa_id: sesion.empresa.empresaId,
      puerto: puerto && puerto !== '' ? puerto : null,
      nombre,
      clave: claveFranja(nombre, horaInicio, horaFin),
      hora_inicio: horaInicio,
      hora_fin: horaFin,
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: mensajeFranja(error) };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la franja.' };

  revalidarFranjas();

  return { ok: true, data: { franjaId: data.id } };
}

/** Edita una franja propia (nombre, puerto u horas). */
export async function actualizarFranja(
  input: EditarFranjaInput
): Promise<ResultadoAccion<{ franjaId: string }>> {
  const parsed = actualizarFranjaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const sesion = await contextoArmador();
  if ('error' in sesion) return { ok: false, error: sesion.error ?? 'Sesión no válida.' };

  const supabase = await createClient();
  const { franjaId, nombre, puerto, horaInicio, horaFin } = parsed.data;

  const { data: existente, error: lecturaError } = await supabase
    .from('franjas_horarias')
    .select('id, empresa_id')
    .eq('id', franjaId)
    .maybeSingle();

  if (lecturaError) return { ok: false, error: lecturaError.message };
  if (!existente) return { ok: false, error: 'Esa franja ya no existe.' };
  if (existente.empresa_id !== sesion.empresa.empresaId) {
    return { ok: false, error: 'Solo puedes editar las franjas de tu empresa activa.' };
  }

  const { error } = await supabase
    .from('franjas_horarias')
    .update({
      nombre,
      puerto: puerto && puerto !== '' ? puerto : null,
      clave: claveFranja(nombre, horaInicio, horaFin),
      hora_inicio: horaInicio,
      hora_fin: horaFin,
      updated_at: new Date().toISOString(),
    })
    .eq('id', franjaId)
    .eq('empresa_id', sesion.empresa.empresaId);

  if (error) return { ok: false, error: mensajeFranja(error) };

  revalidarFranjas();

  return { ok: true, data: { franjaId } };
}

/** Elimina una franja propia del armador activo. */
export async function eliminarFranja(
  input: z.input<typeof eliminarFranjaSchema>
): Promise<ResultadoAccion<{ franjaId: string }>> {
  const parsed = eliminarFranjaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const sesion = await contextoArmador();
  if ('error' in sesion) return { ok: false, error: sesion.error ?? 'Sesión no válida.' };

  const supabase = await createClient();
  const { franjaId } = parsed.data;

  const { data, error } = await supabase
    .from('franjas_horarias')
    .delete()
    .eq('id', franjaId)
    .eq('empresa_id', sesion.empresa.empresaId)
    .select('id');

  if (error) return { ok: false, error: mensajeFranja(error) };
  if (!data || data.length === 0) return { ok: false, error: 'Esa franja ya no existe.' };

  revalidarFranjas();

  return { ok: true, data: { franjaId } };
}

/**
 * Franjas disponibles para un barco: las de su armador más el catálogo de
 * plataforma. Bajo RLS el armador ve las suyas y la agencia con acuerdo ve las
 * del armador (migración `0019`); para un barco sin acceso devuelve error.
 */
export async function consultarFranjasDisponibles(
  input: z.input<typeof consultarFranjasSchema>
): Promise<ResultadoAccion<FranjaHoraria[]>> {
  const parsed = consultarFranjasSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { barcoId } = parsed.data;

  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco?.empresa_id) return { ok: false, error: 'No tienes acceso a ese barco.' };

  const { data, error } = await supabase
    .from('franjas_horarias')
    .select('id, empresa_id, puerto, nombre, clave, hora_inicio, hora_fin')
    .or(`empresa_id.eq.${barco.empresa_id},empresa_id.is.null`)
    .order('hora_inicio', { ascending: true });

  if (error) return { ok: false, error: error.message };

  return { ok: true, data: (data ?? []).map(filaAFranja) };
}



