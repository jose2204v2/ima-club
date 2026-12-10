import 'server-only';

import { createAdminClient } from '@/utils/supabase-admin';
import type { Database } from '@/utils/database.types';
import { validarPasswordSegura } from '@/utils/passwords';

/**
 * Alta de usuarios y membresías con la **service role** (v3 §3.1–§3.2).
 *
 * Vive fuera de `app/actions/*` porque un módulo `"use server"` solo puede
 * exportar funciones asíncronas y sus helpers internos quedarían expuestos como
 * endpoints. Las acciones (`app/actions/admin.ts` y `app/actions/empresa.ts`) son
 * las que validan quién puede llamar a esto.
 *
 * Flujo:
 *   1. `auth.admin.createUser` con `email_confirm: true` (sin email de
 *      confirmación: el alta la hace un administrador o el coordinador).
 *   2. `handle_new_user()` crea/vincula la fila de `public.usuarios`.
 *   3. Se asegura la fila (si el trigger no llegó a crearla) y se vincula la
 *      membresía N:M con puesto y permisos.
 *
 * Si el email ya existía en Auth se **reutiliza** el usuario y solo se añade la
 * nueva membresía (base freelance/multiempresa de §3.2).
 */

export type RolPlataforma = Database['public']['Enums']['user_role'];

export type UsuarioResuelto = {
  usuarioId: string;
  authId: string;
  creado: boolean;
};

export type ResultadoAlta<T> = { ok: true; data: T } | { ok: false; error: string };

const ROLES_VALIDOS: RolPlataforma[] = [
  'admin',
  'agencia',
  'armador',
  'coordinador',
  'capitan',
  'cliente',
];

const normalizarEmail = (email: string) => email.trim().toLowerCase();

/**
 * Traduce el puesto de trabajo al rol global de plataforma (v3 §3.2).
 * La tripulación entra en la vista capitán; coordinación y comercial comparten
 * el rol `coordinador`.
 */
export function rolDesdePuesto(puesto: string): RolPlataforma {
  const valor = puesto.toLowerCase();
  if (valor.includes('capit') || valor.includes('mariner') || valor.includes('azafat')) {
    return 'capitan';
  }
  if (valor.includes('coordinador') || valor.includes('comercial')) return 'coordinador';
  if (valor.includes('mantenimiento') || valor.includes('servicio')) return 'coordinador';
  return 'cliente';
}

/** ¿El rol es válido para `public.usuarios.role`? */
export function esRolPlataforma(valor: string): valor is RolPlataforma {
  return ROLES_VALIDOS.includes(valor as RolPlataforma);
}

type Admin = ReturnType<typeof createAdminClient>;

/** Fila de `public.usuarios` por email (case-insensitive, service role). */
async function buscarUsuarioPorEmail(admin: Admin, email: string) {
  const { data } = await admin
    .from('usuarios')
    .select('id, auth_id, role, email')
    .ilike('email', email)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  return data ?? null;
}

/** Busca en Auth un usuario por email recorriendo páginas (máx. 1000). */
async function buscarAuthPorEmail(admin: Admin, email: string): Promise<string | null> {
  const objetivo = normalizarEmail(email);

  for (let pagina = 1; pagina <= 10; pagina += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: 100 });
    if (error) return null;

    const usuarios = data?.users ?? [];
    const encontrado = usuarios.find(
      (usuario) => normalizarEmail(usuario.email ?? '') === objetivo
    );
    if (encontrado) return encontrado.id;
    if (usuarios.length < 100) return null;
  }

  return null;
}

/**
 * Crea el usuario en Supabase Auth o reutiliza el existente y devuelve su fila
 * de `public.usuarios`.
 */
export async function crearOEncontrarUsuario(input: {
  email: string;
  password: string;
  nombre: string;
  apellidos?: string;
  rol?: RolPlataforma;
}): Promise<ResultadoAlta<UsuarioResuelto & { rol: RolPlataforma }>> {
  const admin = createAdminClient();
  const email = normalizarEmail(input.email);
  const nombre = input.nombre.trim();
  const apellidos = (input.apellidos ?? '').trim();
  const rolSugerido = input.rol ?? 'cliente';

  // Fase 8: toda contraseña que llega a Supabase Auth cumple la política
  // (10+ caracteres, mayúscula, minúscula, número y sin filtraciones conocidas).
  const password = validarPasswordSegura(input.password);
  if (!password.ok) return { ok: false, error: password.error };

  const perfil = await buscarUsuarioPorEmail(admin, email);

  // 1. Crear en Auth (el trigger `handle_new_user` crea/vincula `usuarios`).
  let authId: string | null = null;
  let creado = false;

  const { data: nuevo, error: errorAlta } = await admin.auth.admin.createUser({
    email,
    password: input.password,
    email_confirm: true,
    user_metadata: {
      first_name: nombre,
      last_name: apellidos,
      full_name: `${nombre} ${apellidos}`.trim(),
      role: rolSugerido,
    },
  });

  if (!errorAlta && nuevo.user) {
    authId = nuevo.user.id;
    creado = true;
  } else {
    // El email ya existía (u otro fallo): se reutiliza el usuario si aparece.
    const authExistente = (await buscarAuthPorEmail(admin, email)) ?? perfil?.auth_id ?? null;
    if (!authExistente) {
      return {
        ok: false,
        error:
          errorAlta?.message ??
          'No se pudo crear el usuario en Auth. Revisa el email y la contraseña.',
      };
    }
    authId = authExistente;
  }

  // 2. Asegurar la fila en `public.usuarios`.
  let usuarioId = perfil?.id ?? null;

  if (!usuarioId) {
    const { data: insertado, error: errorInsert } = await admin
      .from('usuarios')
      .insert({
        auth_id: authId,
        email,
        first_name: nombre,
        last_name: apellidos === '' ? null : apellidos,
        role: rolSugerido,
      })
      .select('id')
      .single();

    if (errorInsert || !insertado) {
      const reintento = await buscarUsuarioPorEmail(admin, email);
      if (!reintento) {
        return {
          ok: false,
          error: errorInsert?.message ?? 'No se pudo crear el perfil del usuario.',
        };
      }
      usuarioId = reintento.id;
    } else {
      usuarioId = insertado.id;
    }
  } else if (!perfil?.auth_id && authId) {
    await admin.from('usuarios').update({ auth_id: authId }).eq('id', usuarioId);
  }

  // 3. Rol global: solo se eleva desde `cliente` (nunca se degrada a un admin).
  const rolActual = (perfil?.role ?? rolSugerido) as RolPlataforma;
  let rolFinal: RolPlataforma = rolActual;

  if (rolActual === 'cliente' && rolSugerido !== 'cliente') {
    const { error: errorRol } = await admin
      .from('usuarios')
      .update({ role: rolSugerido })
      .eq('id', usuarioId);
    if (!errorRol) rolFinal = rolSugerido;
  }

  return {
    ok: true,
    data: { usuarioId, authId: authId ?? '', creado, rol: rolFinal },
  };
}

/**
 * Crea o actualiza la membresía del usuario en la empresa (N:M, §3.2).
 * Idempotente por el índice único `(usuario_id, empresa_id)`.
 */
export async function asegurarMembresia(input: {
  usuarioId: string;
  empresaId: string;
  puesto: string;
  permisos?: Record<string, boolean>;
}): Promise<ResultadoAlta<{ membresiaId: string }>> {
  const admin = createAdminClient();

  const { data, error } = await admin
    .from('membresias')
    .upsert(
      {
        usuario_id: input.usuarioId,
        empresa_id: input.empresaId,
        puesto: input.puesto,
        permisos: input.permisos ?? {},
        activo: true,
      },
      { onConflict: 'usuario_id,empresa_id' }
    )
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') {
      return { ok: false, error: 'Ese usuario ya pertenece a la empresa.' };
    }
    return { ok: false, error: error.message };
  }
  if (!data) return { ok: false, error: 'La base de datos no devolvió la membresía.' };

  return { ok: true, data: { membresiaId: data.id } };
}
