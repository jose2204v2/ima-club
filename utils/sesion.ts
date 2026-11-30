import type { Database } from '@/utils/database.types';

/**
 * Contexto de sesión multiempresa (v3 §3.1–§3.3).
 * Vive fuera de `app/actions/sesion.ts` porque un módulo `"use server"` solo
 * puede exportar funciones asíncronas.
 */

/** Cookie con la empresa activa elegida por el usuario en el dashboard. */
export const COOKIE_EMPRESA_ACTIVA = 'empresa_activa_id';

export type TipoEmpresa = 'armador' | 'agencia' | 'proveedor_servicios';

export type MembresiaEmpresa = {
  membresiaId: string;
  empresaId: string;
  empresaNombre: string;
  tipos: TipoEmpresa[];
  puesto: string | null;
  permisos: Record<string, boolean>;
  activo: boolean;
};

export type ContextoSesion = {
  usuarioId: string;
  nombre: string;
  email: string | null;
  rol: Database['public']['Enums']['user_role'];
  esAdminPlataforma: boolean;
  membresias: MembresiaEmpresa[];
  empresaActivaId: string | null;
  empresaActiva: MembresiaEmpresa | null;
};

/** Puesto de tripulación: solo ve su vista capitán (v3 §3.2 y §3.3). */
export function esTripulacion(puesto: string | null): boolean {
  const valor = (puesto ?? '').toLowerCase();
  return valor.includes('capit') || valor.includes('mariner') || valor.includes('azafat');
}

/** `false` explícito en `membresias.permisos` desactiva el permiso; si no, se hereda del puesto. */
export function permisoActivo(membresia: MembresiaEmpresa | null, clave: string): boolean {
  if (!membresia) return false;
  const valor = membresia.permisos?.[clave];
  return typeof valor === 'boolean' ? valor : true;
}

/** Una empresa puede ser armador y agencia a la vez (v3 §3.1). */
export function tiposDe(membresia: MembresiaEmpresa | null): TipoEmpresa[] {
  return membresia?.tipos ?? [];
}

export function tieneTipo(membresia: MembresiaEmpresa | null, tipo: TipoEmpresa): boolean {
  return tiposDe(membresia).includes(tipo);
}

/** Ordena las membresías priorizando agencia, luego armador (igual que en BD). */
export function ordenarMembresias(membresias: MembresiaEmpresa[]): MembresiaEmpresa[] {
  const prioridad = (m: MembresiaEmpresa) =>
    m.tipos.includes('agencia') ? 0 : m.tipos.includes('armador') ? 1 : 2;
  return [...membresias].sort((a, b) => prioridad(a) - prioridad(b));
}
