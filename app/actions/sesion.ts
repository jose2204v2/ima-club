'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import {
  COOKIE_EMPRESA_ACTIVA,
  ordenarMembresias,
  type ContextoSesion,
  type MembresiaEmpresa,
  type TipoEmpresa,
} from '@/utils/sesion';

/**
 * Contexto multiempresa del usuario autenticado (v3 §3.1–§3.3).
 *
 * - Lee todas las `membresias` activas con su empresa y `tipos[]`.
 * - La empresa activa vive en la cookie `empresa_activa_id`; si no existe o ya no
 *   es válida se usa la principal (agencia → armador → resto).
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de empresa inválido'
  );

type EmpresaJoin = { id: string; nombre: string; tipos: string[] | null } | null;

export async function obtenerContextoSesion(): Promise<ContextoSesion | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: perfil } = await supabase
    .from('usuarios')
    .select('id, first_name, last_name, email, role')
    .eq('auth_id', user.id)
    .maybeSingle();

  if (!perfil) return null;

  const { data: filas } = await supabase
    .from('membresias')
    .select('id, empresa_id, puesto, permisos, activo, empresas (id, nombre, tipos)')
    .eq('usuario_id', perfil.id)
    .eq('activo', true);

  const membresias: MembresiaEmpresa[] = (filas ?? []).flatMap((fila) => {
    const empresa = fila.empresas as unknown as EmpresaJoin;
    if (!empresa) return [];

    const permisos =
      fila.permisos && typeof fila.permisos === 'object' && !Array.isArray(fila.permisos)
        ? (fila.permisos as Record<string, boolean>)
        : {};

    return [
      {
        membresiaId: fila.id,
        empresaId: empresa.id,
        empresaNombre: empresa.nombre,
        tipos: (empresa.tipos ?? []) as TipoEmpresa[],
        puesto: fila.puesto,
        permisos,
        activo: fila.activo,
      },
    ];
  });

  const ordenadas = ordenarMembresias(membresias);
  const cookieStore = await cookies();
  const empresaCookie = cookieStore.get(COOKIE_EMPRESA_ACTIVA)?.value ?? null;

  const empresaActiva =
    ordenadas.find((m) => m.empresaId === empresaCookie) ?? ordenadas[0] ?? null;

  return {
    usuarioId: perfil.id,
    nombre:
      [perfil.first_name, perfil.last_name].filter(Boolean).join(' ') ||
      perfil.email ||
      'Usuario',
    email: perfil.email,
    rol: perfil.role,
    esAdminPlataforma: perfil.role === 'admin',
    membresias: ordenadas,
    empresaActivaId: empresaActiva?.empresaId ?? null,
    empresaActiva,
  };
}

/**
 * Cambia la empresa activa del dashboard (cookie `empresa_activa_id`).
 * Solo se acepta una empresa donde el usuario tenga membresía activa.
 */
export async function cambiarEmpresaActiva(
  empresaId: string
): Promise<{ ok: true; empresaId: string } | { ok: false; error: string }> {
  const parsed = uuidSchema.safeParse(empresaId);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues.map((i) => i.message).join(' · ') };
  }

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const membresia = contexto.membresias.find((m) => m.empresaId === parsed.data);
  if (!membresia) {
    return { ok: false, error: 'No tienes acceso a esa empresa.' };
  }

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_EMPRESA_ACTIVA, membresia.empresaId, {
    path: '/',
    maxAge: 60 * 60 * 24 * 90,
    sameSite: 'lax',
    httpOnly: true,
  });

  revalidatePath('/dashboard', 'layout');

  return { ok: true, empresaId: membresia.empresaId };
}
