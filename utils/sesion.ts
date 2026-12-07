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
  /** Foto de perfil profesional del usuario (`usuarios.avatar_url`, Fase 5). */
  avatarUrl: string | null;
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

/* =============================================================================
 * PROTECCIÓN DE RUTAS POR ROL (v3 §3.2–§3.3)
 * =============================================================================
 * Reglas puras y sin efectos: las usan el layout del dashboard (guard central) y
 * `verificarAccesoRuta()` en `app/actions/sesion.ts` para bloquear en servidor el
 * acceso directo por URL a pantallas que no corresponden al rol activo.
 */

/** Cabecera con la ruta solicitada: la rellena `proxy.ts` antes de renderizar. */
export const CABECERA_RUTA = 'x-pathname';

/** Único destino permitido para capitán y tripulación. */
export const RUTA_VISTA_CAPITAN = '/dashboard/capitan';

/** Rutas que solo tienen sentido con una empresa **armadora** (flota propia). */
export const RUTAS_SOLO_ARMADOR = [
  RUTA_VISTA_CAPITAN,
  '/dashboard/boats',
  '/dashboard/rates',
  '/dashboard/trabajadores',
  '/dashboard/acuerdos',
] as const;

/** Rutas que solo tienen sentido con una empresa **agencia** (CRM y productos). */
export const RUTAS_SOLO_AGENCIA = [
  '/dashboard/leads',
  '/dashboard/clients',
  '/dashboard/productos',
] as const;

export type MotivoBloqueoRuta = 'tripulacion' | 'solo_agencia' | 'solo_armador';

export type AccesoRuta =
  | { permitido: true }
  | { permitido: false; destino: string; motivo: MotivoBloqueoRuta };

/** Normaliza la ruta: sin query/hash, con barra inicial y sin barra final. */
export function normalizarRuta(ruta: string): string {
  const sinQuery = (ruta ?? '').split('?')[0].split('#')[0].trim();
  if (!sinQuery) return '/dashboard';

  const conBarra = sinQuery.startsWith('/') ? sinQuery : `/${sinQuery}`;
  return conBarra.length > 1 ? conBarra.replace(/\/+$/, '') : conBarra;
}

/** ¿La ruta es la vista capitán (o una subruta suya)? */
export function esRutaVistaCapitan(ruta: string): boolean {
  const path = normalizarRuta(ruta);
  return path === RUTA_VISTA_CAPITAN || path.startsWith(`${RUTA_VISTA_CAPITAN}/`);
}

function coincideRuta(path: string, base: string): boolean {
  return path === base || path.startsWith(`${base}/`);
}

/**
 * Permiso financiero concedido **explícitamente** en `membresias.permisos`.
 * Un `ver_comisiones` ausente no convierte a un capitán en usuario financiero.
 */
export function tienePermisoFinanciero(membresia: MembresiaEmpresa | null): boolean {
  return membresia?.permisos?.ver_comisiones === true;
}

/** Empresa activa con un único tipo (`['agencia']` o `['armador']`). */
export function esEmpresaDeUnSoloTipo(
  membresia: MembresiaEmpresa | null,
  tipo: TipoEmpresa
): boolean {
  const tipos = tiposDe(membresia);
  return tipos.length === 1 && tipos[0] === tipo;
}

/**
 * Decide si el contexto puede abrir una ruta del dashboard.
 *
 * 1. El administrador de plataforma nunca queda restringido por el tipo de
 *    empresa (es quien configura la plataforma).
 * 2. Capitán / tripulación **sin permiso financiero**: cualquier ruta fuera de
 *    `/dashboard/capitan` redirige a su vista (v3 §3.2).
 * 3. Empresa **solo agencia**: no entra en pantallas de armador (flota, tarifas,
 *    trabajadores, acuerdos, vista capitán).
 * 4. Empresa **solo armador**: no entra en el CRM ni en productos de agencia.
 *
 * Todo lo demás se permite; el detalle fino de datos lo sigue cerrando el RLS.
 */
export function resolverAccesoRuta(contexto: ContextoSesion, ruta: string): AccesoRuta {
  if (contexto.esAdminPlataforma) return { permitido: true };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { permitido: true };

  const path = normalizarRuta(ruta);
  const enVistaCapitan = esRutaVistaCapitan(path);
  const tripulacion = esTripulacion(empresa.puesto) || contexto.rol === 'capitan';

  if (tripulacion) {
    if (!enVistaCapitan && !tienePermisoFinanciero(empresa)) {
      return { permitido: false, destino: RUTA_VISTA_CAPITAN, motivo: 'tripulacion' };
    }
    // La tripulación no entra en las reglas por tipo de empresa: su destino ya
    // está acotado a la vista capitán.
    return { permitido: true };
  }

  if (
    esEmpresaDeUnSoloTipo(empresa, 'agencia') &&
    RUTAS_SOLO_ARMADOR.some((protegida) => coincideRuta(path, protegida))
  ) {
    return { permitido: false, destino: '/dashboard', motivo: 'solo_agencia' };
  }

  if (
    esEmpresaDeUnSoloTipo(empresa, 'armador') &&
    RUTAS_SOLO_AGENCIA.some((protegida) => coincideRuta(path, protegida))
  ) {
    return { permitido: false, destino: '/dashboard', motivo: 'solo_armador' };
  }

  return { permitido: true };
}
