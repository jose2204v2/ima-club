'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  ERROR_PUESTO_SIN_PERMISO,
  contextoPuedeMutarFinanzas,
  esTripulacion,
  tieneTipo,
} from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';
import { asegurarMembresia, crearOEncontrarUsuario } from '@/utils/altas';
import {
  COLUMNAS_ACUERDO_FIRMA,
  acuerdoCubreBarco,
  acuerdoFirmado,
  acuerdoFirmadoPorAgencia,
  acuerdoFirmadoPorArmador,
  agruparAcuerdosPorPar,
  motivoBloqueoDeposito,
  type AcuerdoParaFirma,
} from '@/utils/acuerdos';

/**
 * Acuerdos armador ↔ agencia **firmables** (0047).
 *
 * La migración `0047` añade a `acuerdos_agencia` las condiciones económicas del
 * acuerdo (`pct_comision`, `base_comisionable`, `puede_cobrar_deposito`,
 * `condiciones_texto`) y las dos firmas (`firmado_armador_*` / `firmado_agencia_*`).
 * Un trigger `BEFORE INSERT/UPDATE` bloquea (`42501`) cualquier escritura de las
 * columnas `firmado_*` cuando `auth.role()` no es `service_role`, así que **las
 * firmas solo se escriben desde aquí** con el cliente de service role, después
 * de validar la sesión y la empresa activa.
 *
 * Reglas de negocio:
 *  - El **armador** (o el admin de plataforma) fija las condiciones y firma.
 *  - Cualquier cambio en las condiciones invalida las firmas previas: la agencia
 *    debe volver a firmar.
 *  - La **agencia** firmante solo puede firmar cuando el armador ya firmó.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const condicionesSchema = z.object({
  acuerdoId: uuidSchema,
  pctComision: z.number().min(0, 'El porcentaje no puede ser negativo').max(100),
  baseComisionable: z.enum(['solo_barco', 'barco_capitan_combustible_iva']),
  puedeCobrarDeposito: z.boolean().default(false),
  condicionesTexto: z.string().trim().max(8000, 'Las condiciones son demasiado largas').optional(),
  firmar: z.boolean().default(false),
});

const firmaAgenciaSchema = z.object({
  acuerdoId: uuidSchema,
  nombreFirmante: z.string().trim().max(160).optional(),
});

export type CondicionesAcuerdoInput = z.input<typeof condicionesSchema>;
export type FirmaAgenciaInput = z.input<typeof firmaAgenciaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

function revalidarAcuerdos(): void {
  revalidatePath('/dashboard/acuerdos');
  revalidatePath('/dashboard/calendar');
  revalidatePath('/dashboard/reservations');
}


/** Condiciones y firma del armador sobre un acuerdo (0047). */
export async function guardarCondicionesAcuerdo(
  input: CondicionesAcuerdoInput
): Promise<
  ResultadoAccion<{ acuerdoId: string; firmadoArmador: boolean; firmasReiniciadas: boolean }>
> {
  const parsed = condicionesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  // Las condiciones son dato financiero del acuerdo (Fase 8).
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { acuerdoId, pctComision, baseComisionable, puedeCobrarDeposito, firmar } = parsed.data;
  const texto = (parsed.data.condicionesTexto ?? '').trim();
  const condicionesTexto = texto === '' ? null : texto;

  const supabase = await createClient();
  const { data: acuerdo, error: acuerdoError } = await supabase
    .from('acuerdos_agencia')
    .select(
      'id, armador_id, agencia_id, pct_comision, base_comisionable, puede_cobrar_deposito, condiciones_texto, firmado_armador_el'
    )
    .eq('id', acuerdoId)
    .maybeSingle();

  if (acuerdoError) return { ok: false, error: acuerdoError.message };
  if (!acuerdo) return { ok: false, error: 'No tienes acceso a este acuerdo.' };

  const esArmador = contexto.membresias.some((m) => m.empresaId === acuerdo.armador_id);
  if (!esArmador && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo el armador puede modificar las condiciones del acuerdo.' };
  }

  // ¿Cambian las condiciones económicas o el texto? Entonces las firmas caducan.
  const firmasReiniciadas =
    Number(acuerdo.pct_comision ?? 0) !== pctComision ||
    (acuerdo.base_comisionable ?? 'solo_barco') !== baseComisionable ||
    Boolean(acuerdo.puede_cobrar_deposito) !== puedeCobrarDeposito ||
    (acuerdo.condiciones_texto ?? null) !== condicionesTexto;

  const ahora = new Date().toISOString();
  const condiciones = {
    pct_comision: pctComision,
    base_comisionable: baseComisionable,
    puede_cobrar_deposito: puedeCobrarDeposito,
    condiciones_texto: condicionesTexto,
    updated_at: ahora,
  };
  const cambios = firmasReiniciadas
    ? {
        ...condiciones,
        firmado_armador_el: firmar ? ahora : null,
        firmado_armador_nombre: firmar ? contexto.nombre : null,
        firmado_agencia_el: null,
        firmado_agencia_nombre: null,
      }
    : {
        ...condiciones,
        ...(firmar
          ? { firmado_armador_el: ahora, firmado_armador_nombre: contexto.nombre }
          : {}),
      };

  // Las columnas `firmado_*` solo las puede escribir el service role (trigger 0047).
  const admin = createAdminClient();
  const { error } = await admin.from('acuerdos_agencia').update(cambios).eq('id', acuerdoId);
  if (error) return { ok: false, error: error.message };

  revalidarAcuerdos();

  return { ok: true, data: { acuerdoId, firmadoArmador: firmar, firmasReiniciadas } };
}


/** Firma de la agencia firmante sobre un acuerdo ya firmado por el armador (0047). */
export async function firmarAcuerdoAgencia(
  input: FirmaAgenciaInput
): Promise<ResultadoAccion<{ acuerdoId: string; firmadoAgencia: boolean }>> {
  const parsed = firmaAgenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa || !tieneTipo(empresa, 'agencia')) {
    return { ok: false, error: 'Solo la agencia firmante puede firmar este acuerdo.' };
  }
  if (esTripulacion(empresa.puesto)) {
    return { ok: false, error: 'La tripulación no puede firmar acuerdos.' };
  }

  const supabase = await createClient();
  const { data: acuerdo, error: acuerdoError } = await supabase
    .from('acuerdos_agencia')
    .select('id, agencia_id, firmado_armador_el, firmado_agencia_el')
    .eq('id', parsed.data.acuerdoId)
    .maybeSingle();

  if (acuerdoError) return { ok: false, error: acuerdoError.message };
  if (!acuerdo) return { ok: false, error: 'No tienes acceso a este acuerdo.' };
  if (acuerdo.agencia_id !== empresa.empresaId && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo la agencia firmante puede firmar este acuerdo.' };
  }
  if (!acuerdo.firmado_armador_el) {
    return {
      ok: false,
      error:
        'El armador todavía no ha firmado este acuerdo: pídele que firme antes de firmar tú.',
    };
  }

  const nombreFirmante = parsed.data.nombreFirmante?.trim() || contexto.nombre;

  // Firma con service role: el trigger 0047 rechaza `firmado_*` desde el cliente.
  const admin = createAdminClient();
  const { error } = await admin
    .from('acuerdos_agencia')
    .update({
      firmado_agencia_el: new Date().toISOString(),
      firmado_agencia_nombre: nombreFirmante,
    })
    .eq('id', parsed.data.acuerdoId);

  if (error) return { ok: false, error: error.message };

  revalidarAcuerdos();

  return { ok: true, data: { acuerdoId: parsed.data.acuerdoId, firmadoAgencia: true } };
}

/* =============================================================================
 * CONSULTAS PARA TBC, PROPUESTAS Y DEPÓSITO DEL BROKER (0047)
 * ============================================================================= */

export type EstadoAcuerdoBarco = {
  /**
   * `true` cuando la empresa activa es agencia y el barco es de otro armador:
   * la RPC `reservar_tbc` exige un acuerdo firmado por ambas partes.
   */
  requiereFirma: boolean;
  /** Hay al menos un acuerdo que cubre el barco con las dos firmas. */
  firmado: boolean;
  firmadoArmador: boolean;
  firmadoAgencia: boolean;
};

/**
 * ¿Puede la agencia activa retener franjas (TBC) de este barco?
 *
 * El armador del barco y el admin de plataforma quedan exentos (`requiereFirma:
 * false`) igual que en la RPC `reservar_tbc`. Para la agencia se leen sus
 * acuerdos con el armador del barco (RLS: `es_miembro(agencia_id)`) y se
 * comprueba cobertura + ambas firmas.
 */
export async function consultarAcuerdoBarco(input: {
  barcoId: string;
}): Promise<ResultadoAccion<EstadoAcuerdoBarco>> {
  const parsed = z.object({ barcoId: uuidSchema }).safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const exento: EstadoAcuerdoBarco = {
    requiereFirma: false,
    firmado: true,
    firmadoArmador: true,
    firmadoAgencia: true,
  };

  if (contexto.esAdminPlataforma) return { ok: true, data: exento };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: true, data: exento };

  const supabase = await createClient();
  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco) return { ok: false, error: 'Barco no encontrado.' };

  const esArmadorDelBarco = contexto.membresias.some((m) => m.empresaId === barco.empresa_id);
  if (esArmadorDelBarco || !tieneTipo(empresa, 'agencia') || !barco.empresa_id) {
    return { ok: true, data: exento };
  }

  const { data: acuerdos, error } = await supabase
    .from('acuerdos_agencia')
    .select(COLUMNAS_ACUERDO_FIRMA)
    .eq('agencia_id', empresa.empresaId)
    .eq('armador_id', barco.empresa_id);

  if (error) return { ok: false, error: error.message };

  // 0048: se evalúa una sola fila por par (armador, agencia) — la preferente.
  const queCubren = agruparAcuerdosPorPar((acuerdos ?? []) as AcuerdoParaFirma[]).filter((a) =>
    acuerdoCubreBarco(a, parsed.data.barcoId)
  );

  return {
    ok: true,
    data: {
      requiereFirma: true,
      firmado: queCubren.some(acuerdoFirmado),
      firmadoArmador: queCubren.some(acuerdoFirmadoPorArmador),
      firmadoAgencia: queCubren.some(acuerdoFirmadoPorAgencia),
    },
  };
}

export type PermisoDepositoBroker = {
  /** La empresa activa es agencia (o admin): la pantalla de depósito tiene sentido. */
  esAgencia: boolean;
  /** Puede declarar depósitos: acuerdo firmado con `puede_cobrar_deposito = true`. */
  permitido: boolean;
  /** Motivo legible cuando `permitido === false`. */
  motivo: string | null;
};

/**
 * Permiso global del broker para declarar depósitos (0047): basta un acuerdo
 * con las dos firmas y `puede_cobrar_deposito = true`.
 */
export async function consultarPermisoDepositoBroker(): Promise<
  ResultadoAccion<PermisoDepositoBroker>
> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  if (contexto.esAdminPlataforma) {
    return { ok: true, data: { esAgencia: true, permitido: true, motivo: null } };
  }

  const empresa = contexto.empresaActiva;
  if (!empresa || !tieneTipo(empresa, 'agencia')) {
    return { ok: true, data: { esAgencia: false, permitido: false, motivo: null } };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('acuerdos_agencia')
    .select(COLUMNAS_ACUERDO_FIRMA)
    .eq('agencia_id', empresa.empresaId);

  if (error) return { ok: false, error: error.message };

  // 0048: una sola fila por par (armador, agencia) antes de evaluar el permiso.
  const motivo = motivoBloqueoDeposito(agruparAcuerdosPorPar((data ?? []) as AcuerdoParaFirma[]));
  return { ok: true, data: { esAgencia: true, permitido: motivo === null, motivo } };
}

/* =============================================================================
 * AGENCIAS COLABORADORAS (alta desde el armador) Y VISTA BILATERAL
 * ============================================================================= */

const agenciaColaboradoraSchema = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(2, 'Pon un nombre a la agencia colaboradora')
      .max(120, 'El nombre de la agencia es demasiado largo'),
    email: z
      .string()
      .trim()
      .max(160, 'El email es demasiado largo')
      .optional()
      .default(''),
    password: z.string().max(72, 'La contraseña es demasiado larga').optional().default(''),
    nombreResponsable: z.string().trim().max(120).optional().default(''),
    pctComision: z.number().min(0, 'El porcentaje no puede ser negativo').max(100),
    baseComisionable: z.enum(['solo_barco', 'barco_capitan_combustible_iva']),
    puedeCobrarDeposito: z.boolean().default(false),
    condicionesTexto: z.string().trim().max(8000, 'Las condiciones son demasiado largas').optional(),
    flotaCompleta: z.boolean().default(true),
    barcos: z.array(uuidSchema).optional().default([]),
  })
  .refine((datos) => datos.email === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(datos.email), {
    message: 'El email del responsable no es válido',
    path: ['email'],
  })
  .refine((datos) => datos.email === '' || datos.password.length >= 10, {
    message: 'La contraseña del responsable debe tener al menos 10 caracteres',
    path: ['password'],
  })
  .refine((datos) => datos.flotaCompleta || datos.barcos.length > 0, {
    message: 'Elige al menos un barco o marca «flota completa»',
    path: ['barcos'],
  });

export type AgenciaColaboradoraInput = z.input<typeof agenciaColaboradoraSchema>;

/**
 * Alta de una **agencia colaboradora** por parte del armador: crea la empresa
 * (tipo `agencia`) si aún no existe con ese nombre, invita a su responsable
 * (opcional) y deja el acuerdo armador ↔ agencia listo para condiciones y firma.
 *
 * `empresas` solo se puede insertar con `private.es_admin_plataforma()` (RLS),
 * y la membresía de la nueva agencia tampoco es del armador; por eso este alta
 * se hace con el cliente de service role, igual que las firmas (0047), tras
 * validar la sesión y que la empresa activa sea `armador`.
 */
export async function crearAgenciaColaboradora(
  input: AgenciaColaboradoraInput
): Promise<
  ResultadoAccion<{
    acuerdoId: string;
    agenciaId: string;
    agenciaCreada: boolean;
    usuarioId: string | null;
  }>
> {
  const parsed = agenciaColaboradoraSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  const esArmadorActivo = Boolean(empresa && tieneTipo(empresa, 'armador'));
  if (!esArmadorActivo || !empresa) {
    return {
      ok: false,
      error:
        'Solo el armador (o el administrador de plataforma) puede crear agencias colaboradoras.',
    };
  }
  if (esTripulacion(empresa.puesto) || !contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const datos = parsed.data;
  const admin = createAdminClient();

  // 1. ¿Existe ya una agencia con ese nombre? Se reutiliza para no duplicar.
  const { data: agencias, error: errorAgencias } = await admin
    .from('empresas')
    .select('id, nombre')
    .contains('tipos', ['agencia']);

  if (errorAgencias) return { ok: false, error: errorAgencias.message };

  const objetivo = datos.nombre.trim().toLowerCase();
  const existente = (agencias ?? []).find(
    (agencia) => (agencia.nombre ?? '').trim().toLowerCase() === objetivo
  );

  let agenciaId: string;
  let agenciaCreada = false;

  if (existente) {
    agenciaId = existente.id;
  } else {
    const { data: nueva, error: errorAlta } = await admin
      .from('empresas')
      .insert({
        nombre: datos.nombre,
        tipos: ['agencia'],
        nivel_agente: 'simple',
      })
      .select('id')
      .single();

    if (errorAlta || !nueva) {
      return { ok: false, error: errorAlta?.message ?? 'No se pudo crear la agencia.' };
    }
    agenciaId = nueva.id;
    agenciaCreada = true;
  }

  // 2. Un solo acuerdo por par armador ↔ agencia.
  const { data: acuerdoExistente, error: errorBusqueda } = await admin
    .from('acuerdos_agencia')
    .select('id')
    .eq('armador_id', empresa.empresaId)
    .eq('agencia_id', agenciaId)
    .maybeSingle();

  if (errorBusqueda) return { ok: false, error: errorBusqueda.message };
  if (acuerdoExistente) {
    return {
      ok: false,
      error: 'Ya tienes un acuerdo con esa agencia: edítalo directamente en la lista.',
    };
  }
  // 3. Responsable de la agencia (opcional): se crea o reutiliza el usuario y se
  //    le vincula la membresía en la agencia recién creada.
  let usuarioId: string | null = null;

  if (datos.email !== '') {
    const alta = await crearOEncontrarUsuario({
      email: datos.email,
      password: datos.password,
      nombre: datos.nombreResponsable || datos.nombre,
      rol: 'coordinador',
    });

    if (!alta.ok) return { ok: false, error: alta.error };

    const membresia = await asegurarMembresia({
      usuarioId: alta.data.usuarioId,
      empresaId: agenciaId,
      puesto: 'coordinador',
      permisos: {},
    });

    if (!membresia.ok) return { ok: false, error: membresia.error };

    usuarioId = alta.data.usuarioId;
  }

  // 4. Acuerdo en borrador con las condiciones iniciales (el armador lo firma
  //    desde la misma pantalla y la agencia firma después).
  const texto = (datos.condicionesTexto ?? '').trim();
  const { data: acuerdo, error: errorAcuerdo } = await admin
    .from('acuerdos_agencia')
    .insert({
      armador_id: empresa.empresaId,
      agencia_id: agenciaId,
      flota_completa: datos.flotaCompleta,
      barcos: datos.flotaCompleta ? null : datos.barcos,
      pct_comision: datos.pctComision,
      base_comisionable: datos.baseComisionable,
      puede_cobrar_deposito: datos.puedeCobrarDeposito,
      condiciones_texto: texto === '' ? null : texto,
    })
    .select('id')
    .single();

  if (errorAcuerdo || !acuerdo) {
    return {
      ok: false,
      error: errorAcuerdo?.message ?? 'No se pudo crear el acuerdo con la agencia.',
    };
  }

  revalidarAcuerdos();

  return {
    ok: true,
    data: { acuerdoId: acuerdo.id, agenciaId, agenciaCreada, usuarioId },
  };
}

/**
 * Nombres de las contrapartes y barcos que aparecen en los acuerdos visibles
 * para la sesión (vista bilateral armador | agencia).
 *
 * `empresas_select` solo deja leer la empresa propia; para pintar el nombre de
 * la contraparte se leen con service role **solo** los ids que ya devuelve la
 * consulta RLS de `acuerdos_agencia`, así que nunca se exponen terceros ajenos.
 */
export async function consultarContrapartesAcuerdos(): Promise<
  ResultadoAccion<{ empresas: Record<string, string>; barcos: Record<string, string> }>
> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('acuerdos_agencia')
    .select('armador_id, agencia_id, barcos');

  if (error) return { ok: false, error: error.message };

  const empresaIds = new Set<string>();
  const barcoIds = new Set<string>();

  for (const fila of data ?? []) {
    if (fila.armador_id) empresaIds.add(fila.armador_id);
    if (fila.agencia_id) empresaIds.add(fila.agencia_id);
    for (const barcoId of fila.barcos ?? []) barcoIds.add(barcoId);
  }

  const empresas: Record<string, string> = {};
  const barcos: Record<string, string> = {};
  const admin = createAdminClient();

  if (empresaIds.size > 0) {
    const { data: filas } = await admin
      .from('empresas')
      .select('id, nombre')
      .in('id', [...empresaIds]);
    for (const fila of filas ?? []) empresas[fila.id] = fila.nombre;
  }

  if (barcoIds.size > 0) {
    const { data: filas } = await admin.from('barcos').select('id, nombre').in('id', [...barcoIds]);
    for (const fila of filas ?? []) barcos[fila.id] = fila.nombre;
  }

  return { ok: true, data: { empresas, barcos } };
}
