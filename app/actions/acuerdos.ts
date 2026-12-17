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
