import type { Database } from '@/utils/database.types';

/**
 * Contexto de sesión multiempresa (v3 §3.1–§3.3).
 * Vive fuera de `app/actions/sesion.ts` porque un módulo `"use server"` solo
 * puede exportar funciones asíncronas.
 */

/** Cookie con la empresa activa elegida por el usuario en el dashboard. */
export const COOKIE_EMPRESA_ACTIVA = 'empresa_activa_id';

export type TipoEmpresa = 'armador' | 'agencia' | 'proveedor_servicios';

/** Nivel de agente THE TRIBE (`empresas.nivel_agente`, migraciones 0033/0034). */
export type NivelAgente = 'vip' | 'simple';

export type MembresiaEmpresa = {
  membresiaId: string;
  empresaId: string;
  empresaNombre: string;
  tipos: TipoEmpresa[];
  puesto: string | null;
  permisos: Record<string, boolean>;
  activo: boolean;
  /** Nivel de la empresa activa (`empresas.nivel_agente` vía RPC, 0034). */
  nivelAgente: NivelAgente;
};

export type ContextoSesion = {
  usuarioId: string;
  nombre: string;
  email: string | null;
  rol: Database['public']['Enums']['user_role'];
  esAdminPlataforma: boolean;
  /** Foto de perfil profesional del usuario (`usuarios.avatar_url`, Fase 5). */
  avatarUrl: string | null;
  idioma: 'es' | 'en';
  membresias: MembresiaEmpresa[];
  empresaActivaId: string | null;
  empresaActiva: MembresiaEmpresa | null;
  /**
   * Nivel de agente de la empresa activa (THE TRIBE 0033/0034): `vip` = agencia
   * completa de Joel (IMA Club); `simple` = agente externo creado por Marc,
   * con menú esencial. Marc (armador mono) queda `simple` sin efecto práctico.
   */
  nivelAgente: NivelAgente;
};

/** Puesto de tripulación: solo ve su vista capitán (v3 §3.2 y §3.3). */
export function esTripulacion(puesto: string | null): boolean {
  const valor = (puesto ?? '').toLowerCase();
  return valor.includes('capit') || valor.includes('mariner') || valor.includes('azafat');
}

/**
 * Puesto o rol de mecánico (Brief v1.0 §D): su única pantalla es la vista
 * mecánico (`/dashboard/mecanico`), con la flota en `barcos.estado_flota` y el
 * historial mecánico. No entra en precios, comisiones ni configuración.
 */
export function esMecanico(puesto: string | null | undefined): boolean {
  return (puesto ?? '').toLowerCase().includes('mecanic');
}

/**
 * Puestos con autorización para **mutaciones financieras o de configuración**
 * (Fase 8, v3 §3.2–§3.3): admin de plataforma, titular/agencia, armador y
 * coordinador de oficina. Quedan explícitamente fuera `comercial`, `capitán`,
 * `marinero/azafata`, `mantenimiento/limpieza` y `personal de servicio`: pueden
 * operar sus salidas, pero nunca mover dinero, tocar comisiones ni cambiar la
 * configuración de la empresa.
 */
export const PUESTOS_DIRECTIVOS = [
  'admin',
  'coordinador',
  'agencia',
  'armador',
  'titular',
  'propietario',
] as const;

/**
 * ¿El puesto puede liquidar comisiones, reembolsar, cambiar el enganche/TBC o la
 * configuración fiscal? Sin puesto informado se asume el titular de la cuenta
 * (cuentas semilla y altas antiguas), que es el comportamiento previo.
 */
export function puestoPuedeMutarFinanzas(puesto: string | null | undefined): boolean {
  const valor = (puesto ?? '').trim().toLowerCase();
  if (valor === '') return true;

  if (esTripulacion(valor)) return false;
  if (valor.includes('comercial')) return false;
  if (valor.includes('mantenimiento') || valor.includes('limpieza')) return false;
  if (valor.includes('servicio')) return false;

  return PUESTOS_DIRECTIVOS.some((permitido) => valor.includes(permitido));
}

/**
 * Guard de servidor reutilizable: admin de plataforma o puesto directivo de la
 * empresa activa. Lo llaman las Server Actions de dinero y configuración.
 */
export function contextoPuedeMutarFinanzas(contexto: ContextoSesion | null): boolean {
  if (!contexto) return false;
  if (contexto.esAdminPlataforma) return true;

  const empresa = contexto.empresaActiva;
  if (!empresa) return false;

  return puestoPuedeMutarFinanzas(empresa.puesto);
}

/** Mensaje único para las acciones bloqueadas por puesto. */
export const ERROR_PUESTO_SIN_PERMISO =
  'Tu puesto no permite esta operación: solo el titular, la agencia, el armador, un coordinador o el administrador de plataforma pueden hacerla.';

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

/** Único destino permitido para el mecánico (Brief v1.0 §D). */
export const RUTA_VISTA_MECANICO = '/dashboard/mecanico';

/** Rutas que solo tienen sentido con una empresa **armadora** (flota propia). */
export const RUTAS_SOLO_ARMADOR = [
  RUTA_VISTA_CAPITAN,
  RUTA_VISTA_MECANICO,
  '/dashboard/boats',
  '/dashboard/rates',
  '/dashboard/trabajadores',
] as const;

/**
 * Rutas que solo tienen sentido con una empresa **agencia** (CRM y productos).
 *
 * `/dashboard/clients` salió de esta lista con la migración `0049`: el armador
 * necesita ver los clientes de toda su flota, incluidos los que crean las
 * agencias colaboradoras. La pantalla se adapta en modo flota
 * (`esModoFlotaGlobal`) y la RLS (`clientes_armador_flota_select`) decide qué
 * filas devuelve.
 */
export const RUTAS_SOLO_AGENCIA = ['/dashboard/leads', '/dashboard/productos'] as const;

/**
 * Rutas del menú esencial del agente externo THE TRIBE (`nivel_agente = 'simple'`):
 * Inicio, Leads, Propuestas, Clientes, Calendario (consulta), Reservas, Acuerdos
 * y Configuración. Se comparten entre `DashboardShell` (menú) y
 * `resolverAccesoRuta` (guard por URL) para que ocultar el menú no deje la ruta
 * abierta por acceso directo.
 */
export const RUTAS_AGENTE_SIMPLE = [
  '/dashboard',
  '/dashboard/leads',
  '/dashboard/proposals',
  '/dashboard/clients',
  '/dashboard/calendar',
  '/dashboard/reservations',
  '/dashboard/acuerdos',
  '/dashboard/config',
] as const;

/**
 * Ruta de Finanzas corporativas (THE TRIBE Bloque C, `0037`): solo el armador
 * (Marc) con permiso financiero y el admin de plataforma. Es la única pantalla
 * del dashboard cerrada a coordinadores, comerciales y tripulación aunque
 * pertenezcan a la empresa armadora.
 */
export const RUTA_FINANZAS = '/dashboard/finanzas';

/** Bandeja WhatsApp (Bloque E): Joel VIP, Marc/armador y admin. */
export const RUTA_WHATSAPP = '/dashboard/whatsapp';

/** Centro de canales externos (Bloque E): Marc/armador, admin y agencias VIP. */
export const RUTA_CANALES = '/dashboard/canales';

export type MotivoBloqueoRuta =
  | 'tripulacion'
  | 'solo_agencia'
  | 'solo_armador'
  | 'agente_simple'
  | 'finanzas'
  | 'whatsapp'
  | 'canales'
  | 'mecanico'
  | 'ficha_vip';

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

/** ¿La ruta es la vista mecánico (o una subruta suya)? */
export function esRutaVistaMecanico(ruta: string): boolean {
  const path = normalizarRuta(ruta);
  return path === RUTA_VISTA_MECANICO || path.startsWith(`${RUTA_VISTA_MECANICO}/`);
}

/**
 * Ficha PDF white-label exclusiva del agente VIP (Brief v1.0).
 *
 * La ruta vive bajo `/dashboard/boats/<id>/ficha-vip` (para colgar del barco)
 * pero **no** pertenece al armador: la usan solo las empresas `agencia` con
 * `nivel_agente = 'vip'` (Joel / IMA Club) y el administrador de plataforma
 * como vista previa. Quedan fuera el agente simple y toda la tripulación,
 * aunque tenga permiso financiero.
 */
export function esRutaFichaVip(ruta: string): boolean {
  return /^\/dashboard\/boats\/[^/]+\/ficha-vip$/.test(normalizarRuta(ruta));
}

/** ¿Puede abrir la ficha PDF white-label? Agencia VIP o admin de plataforma. */
export function puedeVerFichaVip(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;
  if (contexto.rol === 'capitan' || contexto.rol === 'mecanico') return false;

  const empresa = contexto.empresaActiva;
  if (!empresa) return false;
  if (esTripulacion(empresa.puesto) || esMecanico(empresa.puesto)) return false;

  return tieneTipo(empresa, 'agencia') && empresa.nivelAgente === 'vip';
}

/**
 * ¿Puede abrir la vista mecánico? Admin de plataforma, empresa armadora o
 * usuarios con puesto/rol de mecánico (Brief v1.0 §D).
 */
export function puedeVerMecanico(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;
  if (contexto.rol === 'mecanico') return true;
  const empresa = contexto.empresaActiva;
  if (!empresa) return false;
  if (esMecanico(empresa.puesto)) return true;
  return tieneTipo(empresa, 'armador') && contextoPuedeMutarFinanzas(contexto);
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

/**
 * ¿Puede abrir Finanzas (Bloque C, `0037`)? Solo el admin de plataforma o la
 * empresa activa de tipo `armador` cuyo puesto puede mutar finanzas
 * (`contextoPuedeMutarFinanzas`): en la práctica, Marc y el admin. Lo usan el
 * guard de ruta (`resolverAccesoRuta`), el menú (`DashboardShell`), la propia
 * pantalla y el resumen de pagos por trabajador. La RLS de `gastos_empresa`
 * y `pagos_empleados` (`es_miembro`) sigue siendo la última barrera en BD.
 */
export function puedeVerFinanzas(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;

  const empresa = contexto.empresaActiva;
  if (!empresa) return false;

  return tieneTipo(empresa, 'armador') && contextoPuedeMutarFinanzas(contexto);
}

/**
 * ¿Puede abrir la bandeja WhatsApp (Bloque E, `0039`)? Solo el admin de
 * plataforma, la empresa activa de tipo `armador` (Marc) o la agencia VIP
 * (Joel / IMA Club) sin ser tripulación ni agente simple.
 */
export function puedeVerWhatsapp(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;
  const empresa = contexto.empresaActiva;
  if (!empresa || esTripulacion(empresa.puesto) || contexto.rol === 'capitan') return false;
  if (tieneTipo(empresa, 'armador')) return true;
  return tieneTipo(empresa, 'agencia') && !esAgenteSimple(empresa);
}

/**
 * ¿Puede abrir el Centro de Canales Externos (Bloque E, `0039`)? El admin de
 * plataforma y la empresa activa de tipo `armador` (Marc) gestionan feeds,
 * webhook e iCal; la **agencia VIP** (Joel / IMA Club) entra para su widget
 * white-label de flota autorizada y su API key de agencia. Quedan fuera el
 * agente simple, el mecánico y la tripulación.
 */
export function puedeVerCanales(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;
  const empresa = contexto.empresaActiva;
  if (!empresa || esTripulacion(empresa.puesto) || contexto.rol === 'capitan') return false;
  if (esMecanico(empresa.puesto) || contexto.rol === 'mecanico') return false;
  if (tieneTipo(empresa, 'armador')) return true;
  return esAgenciaVip(empresa);
}

/**
 * ¿La sesión usa la **visión global de flota** (migración `0049`)?
 *
 * Sí cuando el usuario es administrador de plataforma o la empresa activa es
 * armadora pura (sin tipo agencia). En ese modo Clientes, Propuestas y Reservas
 * listan todo lo que cuelga de la flota —también lo creado por las agencias
 * colaboradoras— y etiquetan el origen con `AccesoVisibilidadFlota`; el armador
 * no puede crear ni editar clientes de agencias.
 */
export function esModoFlotaGlobal(contexto: ContextoSesion): boolean {
  if (contexto.esAdminPlataforma) return true;

  const empresa = contexto.empresaActiva;
  if (!empresa) return false;

  return tieneTipo(empresa, 'armador') && !tieneTipo(empresa, 'agencia');
}

/**
 * Datos de la vista global de flota (armador/admin, migración `0049`). Los
 * devuelve la Server Action `obtenerAccesoVisibilidadFlota()`.
 *
 * - `modoFlota`: activa la vista global y las pastillas de origen.
 * - `soloLectura`: el armador solo lee clientes; no los crea ni edita.
 * - `empresasPropias`: ids de mis empresas, para separar lo «Directo» de lo que
 *   llega por una agencia colaboradora.
 * - `empresaActivaId`: empresa de la sesión (contexto del alta cuando procede).
 */
export type AccesoVisibilidadFlota = {
  modoFlota: boolean;
  soloLectura: boolean;
  empresasPropias: string[];
  empresaActivaId: string | null;
};

/** Empresa activa con un único tipo (`['agencia']` o `['armador']`). */
export function esEmpresaDeUnSoloTipo(
  membresia: MembresiaEmpresa | null,
  tipo: TipoEmpresa
): boolean {
  const tipos = tiposDe(membresia);
  return tipos.length === 1 && tipos[0] === tipo;
}

/** Agente externo THE TRIBE: empresa agencia con `nivel_agente = 'simple'`. */
export function esAgenteSimple(membresia: MembresiaEmpresa | null): boolean {
  return tieneTipo(membresia, 'agencia') && membresia?.nivelAgente === 'simple';
}

/** Agencia externa VIP: empresa agencia con `nivel_agente = 'vip'` (Joel / IMA Club). */
export function esAgenciaVip(membresia: MembresiaEmpresa | null): boolean {
  return tieneTipo(membresia, 'agencia') && membresia?.nivelAgente === 'vip';
}

/**
 * Decide si el contexto puede abrir una ruta del dashboard.
 *
 * 1. El administrador de plataforma nunca queda restringido por el tipo de
 *    empresa (es quien configura la plataforma).
 * 2. Capitán / tripulación **sin permiso financiero**: cualquier ruta fuera de
 *    `/dashboard/capitan` redirige a su vista (v3 §3.2).
 * 3. Empresa **solo agencia**: no entra en pantallas de armador (flota, tarifas,
 *    trabajadores, vista capitán). Sí entra en `/dashboard/acuerdos` (firma de
 *    acuerdos, 0047), en `/dashboard/calendar` en modo consulta y, si es VIP
 *    (`nivel_agente = 'vip'`), en `/dashboard/canales` para su widget white-label.
 * 4. Empresa **solo armador**: no entra en Leads ni en productos de agencia.
 *    Desde la migración `0049` sí entra en `/dashboard/clients` (visión global de
 *    flota, solo lectura en clientes ajenos: ver `esModoFlotaGlobal`).
 *
 * Todo lo demás se permite; el detalle fino de datos lo sigue cerrando el RLS.
 */
export function resolverAccesoRuta(contexto: ContextoSesion, ruta: string): AccesoRuta {
  if (contexto.esAdminPlataforma) return { permitido: true };

  const empresa = contexto.empresaActiva;
  const path = normalizarRuta(ruta);

  // Brief v1.0: la ficha PDF white-label cuelga de /dashboard/boats/<id>/ficha-vip
  // pero es de la agencia VIP (o del admin como vista previa), no del armador.
  // Se resuelve antes que las reglas por tipo de empresa y bloquea a
  // tripulación, mecánico y agente simple.
  if (esRutaFichaVip(path)) {
    if (puedeVerFichaVip(contexto)) return { permitido: true };
    return { permitido: false, destino: '/dashboard', motivo: 'ficha_vip' };
  }

  if (!empresa) return { permitido: true };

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

  // Brief v1.0 §D: el mecánico solo entra en su vista (flota + historial).
  if (esMecanico(empresa.puesto) || contexto.rol === 'mecanico') {
    if (!esRutaVistaMecanico(path)) {
      return { permitido: false, destino: RUTA_VISTA_MECANICO, motivo: 'mecanico' };
    }
    return { permitido: true };
  }

  // THE TRIBE Bloque C: Finanzas solo para el armador (Marc) y el admin.
  // Ni siquiera un coordinador/comercial de la empresa armadora entra por URL.
  if (coincideRuta(path, RUTA_FINANZAS) && !puedeVerFinanzas(contexto)) {
    return { permitido: false, destino: '/dashboard', motivo: 'finanzas' };
  }

  // THE TRIBE Bloque E: WhatsApp solo Joel VIP/Marc/admin; Canales para
  // Marc/admin y agencias VIP (el widget white-label y su API key de agencia).
  if (coincideRuta(path, RUTA_WHATSAPP) && !puedeVerWhatsapp(contexto)) {
    return { permitido: false, destino: '/dashboard', motivo: 'whatsapp' };
  }
  if (coincideRuta(path, RUTA_CANALES) && !puedeVerCanales(contexto)) {
    return { permitido: false, destino: '/dashboard', motivo: 'canales' };
  }

  // Brief v1.0 §D: la vista mecánico es de flota propia (o del mecánico).
  if (coincideRuta(path, RUTA_VISTA_MECANICO) && !puedeVerMecanico(contexto)) {
    return { permitido: false, destino: '/dashboard', motivo: 'mecanico' };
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

  // THE TRIBE: el agente externo ('simple') solo ve el menú esencial;
  // cualquier otra ruta del dashboard vuelve al inicio.
  if (
    esAgenteSimple(empresa) &&
    !RUTAS_AGENTE_SIMPLE.some((permitida) => coincideRuta(path, permitida))
  ) {
    return { permitido: false, destino: '/dashboard', motivo: 'agente_simple' };
  }

  return { permitido: true };
}
