'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Extras publicados por proveedores de servicios y armadores (v3 §9.1).
 *
 * El catálogo `extras` tiene RLS de "cualquier autenticado", así que la
 * pertenencia se valida aquí: el extra queda vinculado a
 * `empresa_proveedora_id` = empresa activa y solo esa empresa lo edita.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de extra inválido'
  );

const extraSchema = z
  .object({
    nombre: z.string().trim().min(2, 'El nombre del extra es obligatorio').max(80),
    descripcion: z.string().trim().max(300).optional(),
    precio: z
      .number()
      .min(0, 'El precio no puede ser negativo')
      .max(100_000, 'Precio fuera de rango'),
    activo: z.boolean(),
    // THE TRIBE 0036: extra gratuito («incluido»): precio forzado a 0.
    gratuito: z.boolean().optional().default(false),
  })
  .refine((datos) => !datos.gratuito || datos.precio === 0, {
    message: 'Un extra gratuito («incluido») debe tener precio 0 €.',
    path: ['precio'],
  });

const crearSchema = extraSchema;
const actualizarSchema = extraSchema.extend({ extraId: uuidSchema });
const eliminarSchema = z.object({ extraId: uuidSchema });

export type NuevoExtraInput = z.input<typeof crearSchema>;
export type EditarExtraInput = z.input<typeof actualizarSchema>;
export type EliminarExtraInput = z.input<typeof eliminarSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Solo armadores y proveedores de servicios publican extras (v3 §9.1). */
function puedePublicar(
  empresa: { tipos: string[]; permisos: Record<string, boolean> } | null
): boolean {
  if (!empresa) return false;
  if (empresa.permisos?.publicar_extras === false) return false;
  return empresa.tipos.includes('armador') || empresa.tipos.includes('proveedor_servicios');
}

export async function crearExtra(
  input: NuevoExtraInput
): Promise<ResultadoAccion<{ extraId: string }>> {
  const parsed = crearSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  if (!puedePublicar(empresa)) {
    return {
      ok: false,
      error: 'Solo armadores y proveedores de servicios pueden publicar extras.',
    };
  }

  const supabase = await createClient();
  const { nombre, descripcion, precio, activo, gratuito } = parsed.data;

  const { data, error } = await supabase
    .from('extras')
    .insert({
      name: nombre,
      description: descripcion && descripcion !== '' ? descripcion : null,
      price: gratuito ? 0 : precio,
      es_gratuito: gratuito,
      is_active: activo,
      empresa_proveedora_id: empresa.empresaId,
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió el extra.' };

  revalidatePath('/dashboard/extras');

  return { ok: true, data: { extraId: data.id } };
}

async function extraPropio(extraId: string) {
  const contexto = await obtenerContextoSesion();
  if (!contexto) {
    return { error: 'Sesión no válida.', contexto: null, extra: null, supabase: null };
  }

  const supabase = await createClient();
  const { data: extra, error } = await supabase
    .from('extras')
    .select('id, empresa_proveedora_id')
    .eq('id', extraId)
    .maybeSingle();

  if (error) return { error: error.message, contexto, extra: null, supabase };
  if (!extra) return { error: 'Extra no encontrado.', contexto, extra: null, supabase };

  const esPropietaria =
    extra.empresa_proveedora_id !== null &&
    contexto.membresias.some((m) => m.empresaId === extra.empresa_proveedora_id);

  if (!esPropietaria && !contexto.esAdminPlataforma) {
    return {
      error: 'Solo la empresa que publicó el extra puede modificarlo.',
      contexto,
      extra: null,
      supabase,
    };
  }

  return { error: null, contexto, extra, supabase };
}

export async function actualizarExtra(
  input: EditarExtraInput
): Promise<ResultadoAccion<{ extraId: string }>> {
  const parsed = actualizarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { extraId, nombre, descripcion, precio, activo, gratuito } = parsed.data;
  const { error, supabase } = await extraPropio(extraId);
  if (error || !supabase) return { ok: false, error: error ?? 'Error inesperado.' };

  const { error: updateError } = await supabase
    .from('extras')
    .update({
      name: nombre,
      description: descripcion && descripcion !== '' ? descripcion : null,
      price: gratuito ? 0 : precio,
      es_gratuito: gratuito,
      is_active: activo,
    })
    .eq('id', extraId);

  if (updateError) return { ok: false, error: updateError.message };

  revalidatePath('/dashboard/extras');

  return { ok: true, data: { extraId } };
}

export async function eliminarExtra(
  input: EliminarExtraInput
): Promise<ResultadoAccion<{ extraId: string }>> {
  const parsed = eliminarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { extraId } = parsed.data;
  const { error, supabase } = await extraPropio(extraId);
  if (error || !supabase) return { ok: false, error: error ?? 'Error inesperado.' };

  const { error: deleteError } = await supabase.from('extras').delete().eq('id', extraId);
  if (deleteError) return { ok: false, error: deleteError.message };

  revalidatePath('/dashboard/extras');

  return { ok: true, data: { extraId } };
}
