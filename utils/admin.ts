/**
 * Constantes compartidas del panel de administración (Fase 4, v3 §3.1–§3.3).
 * Viven fuera de `app/actions/admin.ts` porque un módulo `"use server"` solo
 * puede exportar funciones asíncronas.
 */

export const TIPOS_EMPRESA = ['agencia', 'armador', 'proveedor_servicios'] as const;
export type TipoEmpresaPlataforma = (typeof TIPOS_EMPRESA)[number];

export const ETIQUETA_TIPO_EMPRESA: Record<TipoEmpresaPlataforma, string> = {
  agencia: 'Agencia',
  armador: 'Armador',
  proveedor_servicios: 'Proveedor de servicios',
};

/** Nivel de agente THE TRIBE (`empresas.nivel_agente`, 0033/0034). */
export const NIVELES_AGENTE = [
  { valor: 'vip', etiqueta: 'Agente VIP — acceso completo (Joel / IMA Club)' },
  { valor: 'simple', etiqueta: 'Agente simple — menú esencial (creado por Marc)' },
] as const;
export type NivelAgentePlataforma = (typeof NIVELES_AGENTE)[number]['valor'];
export const NIVELES_AGENTE_VALORES = ['vip', 'simple'] as const;

/** Puestos que se pueden asignar al dar de alta una membresía (v3 §3.2). */
export const PUESTOS_EMPRESA = [
  'coordinador de oficina',
  'comercial',
  'capitán',
  'marinero/azafata',
  'mantenimiento/limpieza',
  'personal de servicio',
] as const;
export type PuestoEmpresa = (typeof PUESTOS_EMPRESA)[number];

/** Base comisionable del acuerdo armador ↔ agencia (v3 §7). */
export const BASES_COMISIONABLES = [
  { valor: 'solo_barco', etiqueta: 'Solo barco' },
  { valor: 'barco_capitan_combustible_iva', etiqueta: 'Barco + capitán + combustible + IVA' },
] as const;
export type BaseComisionable = (typeof BASES_COMISIONABLES)[number]['valor'];

/** Quién asume las comisiones de Stripe (v3 §6.4). */
export const QUIEN_ASUME_STRIPE = [
  { valor: 'empresa', etiqueta: 'La empresa que cobra' },
  { valor: 'cliente', etiqueta: 'El cliente (recargo)' },
  { valor: 'plataforma', etiqueta: 'La plataforma' },
] as const;
export type QuienAsumeStripe = (typeof QUIEN_ASUME_STRIPE)[number]['valor'];

/**
 * Cómo se cobra la tasa de plataforma por reserva (v3 §4 #33, §6.2–§6.3):
 * importe fijo en euros o porcentaje de (precio base del barco + margen de
 * agencia). Nunca se fija en el código: se guarda en `config_plataforma`.
 */
export const TIPOS_TASA_RESERVA = [
  { valor: 'fijo', etiqueta: 'Monto fijo (€)' },
  { valor: 'porcentaje', etiqueta: 'Porcentaje (%)' },
] as const;
export const TIPOS_TASA_RESERVA_VALORES = ['fijo', 'porcentaje'] as const;
export type TipoTasaReserva = (typeof TIPOS_TASA_RESERVA)[number]['valor'];

/** Permisos activables por persona (v3 §3.3). */
export const PERMISOS_EMPRESA = [
  { clave: 'ver_comisiones', etiqueta: 'Ver comisiones y liquidaciones' },
  { clave: 'crear_productos', etiqueta: 'Crear productos propios (villas, packs)' },
  { clave: 'asignar_trabajadores', etiqueta: 'Asignar y gestionar trabajadores' },
] as const;

export type PermisosEmpresa = Partial<Record<(typeof PERMISOS_EMPRESA)[number]['clave'], boolean>>;
