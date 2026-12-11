'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { validarArchivoSeguro, extensionSegura, MIME_POR_TIPO } from '@/utils/archivos-seguros';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { ERROR_PUESTO_SIN_PERMISO, contextoPuedeMutarFinanzas } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';
import type { Database } from '@/utils/database.types';

/**
 * Liquidación manual de comisiones en dos pasos (v3 §3.3 y §7):
 *   1. El armador la marca como `pagada_armador` (fecha + referencia).
 *   2. La agencia confirma la recepción → `estado = 'pagada'`.
 *
 * La RLS de `comisiones` deja verlas a las dos partes de la reserva; el rol se
 * comprueba aquí contra `comisiones.owner_id` (armador) y `agency_id` (agencia).
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de comisión inválido'
  );

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD');

const marcarPagadaSchema = z.object({
  comisionId: uuidSchema,
  fecha: fechaSchema,
  referencia: z
    .string()
    .trim()
    .min(3, 'Indica una referencia del pago (transferencia, Bizum…)')
    .max(120, 'La referencia es demasiado larga'),
});

const confirmarRecibidaSchema = z.object({
  comisionId: uuidSchema,
});

export type MarcarPagadaInput = z.input<typeof marcarPagadaSchema>;
export type ConfirmarRecibidaInput = z.input<typeof confirmarRecibidaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Fecha del pago (mediodía UTC para evitar saltos de día). */
function fechaAPago(fecha: string): string {
  return `${fecha}T12:00:00.000Z`;
}

/**
 * El armador marca su comisión como pagada a la agencia (v3 §7).
 */
export async function marcarComisionPagadaArmador(
  input: MarcarPagadaInput
): Promise<ResultadoAccion<{ comisionId: string; estado: 'pagada_armador' }>> {
  const parsed = marcarPagadaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionId, fecha, referencia } = parsed.data;

  // Fase 8: liquidar una comisión es una mutación financiera; el comercial y la
  // tripulación quedan fuera aunque pertenezcan a la empresa.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .eq('id', comisionId)
    .maybeSingle();

  if (comisionError) return { ok: false, error: comisionError.message };
  if (!comision) return { ok: false, error: 'No tienes acceso a esta comisión.' };

  const esArmador = contexto.membresias.some((m) => m.empresaId === comision.owner_id);
  if (!esArmador) {
    return { ok: false, error: 'Solo el armador que debe la comisión puede marcarla como pagada.' };
  }

  if (comision.estado === 'pagada') {
    return { ok: false, error: 'La agencia ya confirmó esta comisión como recibida.' };
  }
  if (comision.estado !== 'pendiente') {
    return { ok: false, error: `La comisión está en estado "${comision.estado}".` };
  }

  const { error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
    })
    .eq('id', comisionId)
    .eq('estado', 'pendiente');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return { ok: true, data: { comisionId, estado: 'pagada_armador' } };
}

/**
 * La agencia confirma que ha recibido la comisión → `estado = 'pagada'` (v3 §7).
 */
export async function confirmarComisionRecibida(
  input: ConfirmarRecibidaInput
): Promise<ResultadoAccion<{ comisionId: string; estado: 'pagada' }>> {
  const parsed = confirmarRecibidaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionId } = parsed.data;

  // Fase 8: confirmar la recepción de una comisión es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .eq('id', comisionId)
    .maybeSingle();

  if (comisionError) return { ok: false, error: comisionError.message };
  if (!comision) return { ok: false, error: 'No tienes acceso a esta comisión.' };

  const esAgencia = contexto.membresias.some((m) => m.empresaId === comision.agency_id);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede confirmarla.' };
  }

  if (comision.estado !== 'pagada_armador') {
    return {
      ok: false,
      error: 'El armador todavía no ha marcado esta comisión como pagada.',
    };
  }

  const { error } = await supabase
    .from('comisiones')
    .update({ estado: 'pagada', confirmada_el: new Date().toISOString() })
    .eq('id', comisionId)
    .eq('estado', 'pagada_armador');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return { ok: true, data: { comisionId, estado: 'pagada' } };
}

/* ---------------------------------------------------------------------------
 * Abonos parciales (Fase 11)
 * ------------------------------------------------------------------------- */
const abonoSchema = z.object({
  comisionId: uuidSchema,
  monto: z.number().positive('El importe del abono debe ser mayor que cero').max(1000000),
  referencia: z.string().trim().max(120).optional(),
  notas: z.string().trim().max(500).optional(),
  metodoPago: z.string().trim().max(60).optional(),
  /** URL pública del comprobante ya subido a `barcos-docs` (se valida en servidor). */
  comprobanteUrl: z
    .string()
    .trim()
    .max(1024)
    .refine(
      (valor) => valor === '' || /^https?:\/\//i.test(valor),
      'La URL del comprobante no es válida'
    )
    .optional(),
});
export type RegistrarAbonoInput = z.input<typeof abonoSchema>;

/**
 * Registra un abono parcial o total. Armador = pagando; Agencia = declarando
 * lo recibido. Inserta en `comision_abonos`, suma a `monto_pagado` y actualiza
 * el estado. El trigger de `comision_abonos` registra el movimiento y notifica
 * a la contraparte (sin importes al capitán).
 */
export async function registrarAbonoComision(
  input: RegistrarAbonoInput
): Promise<ResultadoAccion<{ comisionId: string; estado: string; montoPagado: number; pendiente: number }>> {
  const parsed = abonoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contextoPuedeMutarFinanzas(contexto)) return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  const supabase = await createClient();
  const { comisionId, monto, referencia, notas, metodoPago, comprobanteUrl } = parsed.data;
  const montoRedondeado = Math.round(monto * 100) / 100;
  const { data: sesionAuth } = await supabase.auth.getUser();
  const authId = sesionAuth?.user?.id;
  if (!authId) return { ok: false, error: 'Sesión no válida.' };
  // El comprobante debe vivir en la carpeta propia del bucket (misma política RLS).
  const comprobante = comprobanteUrl?.trim() ? comprobanteUrl.trim() : null;
  if (comprobante) {
    const ruta = comprobante.split('/barcos-docs/').pop() ?? '';
    if (!ruta.startsWith(`${authId}/`)) {
      return { ok: false, error: 'El comprobante no está en tu carpeta segura de documentos.' };
    }
  }

  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado, commission_amount, monto_pagado')
    .eq('id', comisionId).maybeSingle();
  if (comisionError) return { ok: false, error: comisionError.message };
  if (!comision) return { ok: false, error: 'No tienes acceso a esta comisión.' };
  if (comision.estado === 'anulada' || comision.estado === 'pagada') {
    return { ok: false, error: 'Esta comisión ya está cerrada.' };
  }

  const esArmador = contexto.membresias.some((m) => m.empresaId === comision.owner_id);
  const esAgencia = contexto.membresias.some((m) => m.empresaId === comision.agency_id);
  if (!esArmador && !esAgencia) {
    return { ok: false, error: 'Solo el armador o la agencia de esta comisión pueden registrar un abono.' };
  }
  const rolActor = esArmador ? 'armador' : 'agencia';
  const empresaEmisoraId = esArmador ? comision.owner_id : comision.agency_id;

  const total = Number(comision.commission_amount ?? 0);
  const pagadoPrevio = Number(comision.monto_pagado ?? 0);
  const pendientePrevio = Math.round((total - pagadoPrevio) * 100) / 100;
  if (pendientePrevio <= 0) return { ok: false, error: 'Esta comisión no tiene saldo pendiente.' };
  if (montoRedondeado > pendientePrevio) {
    return { ok: false, error: `El abono supera el pendiente (${pendientePrevio.toFixed(2)} €).` };
  }

  // 0031: la agencia confirma al instante (es la receptora); el armador queda
  // pendiente de confirmación y NO suma a monto_pagado hasta que la agencia lo valide.
  const esConfirmacionInmediata = rolActor === 'agencia';
  const { error: abonoError } = await supabase.from('comision_abonos').insert({
    comision_id: comisionId,
    empresa_emisora_id: empresaEmisoraId,
    rol_actor: rolActor,
    monto: montoRedondeado,
    referencia: referencia?.trim() ? referencia.trim() : null,
    notas: notas?.trim() ? notas.trim() : null,
    metodo_pago: metodoPago?.trim() ? metodoPago.trim() : null,
    comprobante_url: comprobante,
    estado_verificacion: esConfirmacionInmediata ? 'confirmado' : 'pendiente_confirmacion',
    verificado_el: esConfirmacionInmediata ? new Date().toISOString() : null,
  });
  if (abonoError) return { ok: false, error: abonoError.message };

  if (!esConfirmacionInmediata) {
    // El pago del armador se declara, no se cobra: la comisión solo pasa a
    // «pagada por el armador» si no había nada confirmado todavía.
    if (comision.estado === 'pendiente' && pagadoPrevio <= 0) {
      await supabase
        .from('comisiones')
        .update({
          estado: 'pagada_armador',
          referencia: referencia?.trim() ? referencia.trim() : undefined,
          pagada_por: contexto.usuarioId,
          pagada_el: new Date().toISOString(),
        })
        .eq('id', comisionId);
    }
    revalidatePath('/dashboard/comisiones');
    revalidatePath('/dashboard/reservations');
    return {
      ok: true,
      data: { comisionId, estado: comision.estado, montoPagado: pagadoPrevio, pendiente: pendientePrevio },
    };
  }

  const nuevoPagado = Math.round((pagadoPrevio + montoRedondeado) * 100) / 100;
  const nuevoPendiente = Math.round((total - nuevoPagado) * 100) / 100;
  let nuevoEstado = comision.estado;
  if (nuevoPendiente <= 0) {
    nuevoEstado = 'pagada';
  } else {
    nuevoEstado = comision.estado === 'pagada_armador' ? 'pagada_armador' : 'parcial';
  }

  const cambios: Database['public']['Tables']['comisiones']['Update'] = {
    monto_pagado: nuevoPagado,
    estado: nuevoEstado,
    referencia: referencia?.trim() ? referencia.trim() : undefined,
    pagada_por: contexto.usuarioId,
    pagada_el: new Date().toISOString(),
    declarada_por_agencia: true,
  };
  if (nuevoEstado === 'pagada') cambios.confirmada_el = new Date().toISOString();

  const { error } = await supabase.from('comisiones').update(cambios).eq('id', comisionId);
  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');
  revalidatePath('/dashboard/reservations');
  return { ok: true, data: { comisionId, estado: nuevoEstado, montoPagado: nuevoPagado, pendiente: nuevoPendiente } };
}

/* ---------------------------------------------------------------------------
 * Verificación real de abonos (0031): subida del comprobante + confirmar/rechazar
 * ------------------------------------------------------------------------- */
const MAX_COMPROBANTE_BYTES = 10 * 1024 * 1024;
const TIPOS_COMPROBANTE = ['pdf', 'jpeg', 'png', 'webp'] as const;

/** Sube el comprobante a `barcos-docs` (`<auth.uid()>/comisiones/<id>/…`) validado por Magic Bytes en servidor. */
export async function subirComprobanteComision(
  formData: FormData
): Promise<ResultadoAccion<{ url: string }>> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contextoPuedeMutarFinanzas(contexto)) return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };

  const comisionIdRaw = String(formData.get('comisionId') ?? '');
  const archivo = formData.get('archivo');
  if (!uuidSchema.safeParse(comisionIdRaw).success) {
    return { ok: false, error: 'Identificador de comisión inválido.' };
  }
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { ok: false, error: 'Adjunta el comprobante del pago (PDF o imagen).' };
  }

  const revision = await validarArchivoSeguro(archivo, {
    tiposPermitidos: [...TIPOS_COMPROBANTE],
    tamanoMaximo: MAX_COMPROBANTE_BYTES,
  });
  if (!revision.ok) return { ok: false, error: revision.error };

  const supabase = await createClient();
  const { data: sesionAuth } = await supabase.auth.getUser();
  const authId = sesionAuth?.user?.id;
  if (!authId) return { ok: false, error: 'Sesión no válida.' };

  const ruta = `${authId}/comisiones/${comisionIdRaw}/comprobante-${Date.now()}.${extensionSegura(revision.tipo)}`;
  const { error: subidaError } = await supabase.storage
    .from('barcos-docs')
    .upload(ruta, archivo, {
      cacheControl: '3600',
      upsert: true,
      contentType: MIME_POR_TIPO[revision.tipo],
    });
  if (subidaError) return { ok: false, error: subidaError.message };

  const { data: publica } = supabase.storage.from('barcos-docs').getPublicUrl(ruta);
  return { ok: true, data: { url: publica.publicUrl } };
}

const verificarAbonoSchema = z.object({ abonoId: uuidSchema });
const rechazarAbonoSchema = z.object({
  abonoId: uuidSchema,
  motivo: z
    .string()
    .trim()
    .min(3, 'Indica el motivo del rechazo (se lo verá el armador)')
    .max(500, 'El motivo es demasiado largo'),
});
export type VerificarAbonoInput = z.input<typeof verificarAbonoSchema>;
export type RechazarAbonoInput = z.input<typeof rechazarAbonoSchema>;

async function cargarAbonoConComision(abonoId: string) {
  const supabase = await createClient();
  const { data: abono, error } = await supabase
    .from('comision_abonos')
    .select('id, comision_id, rol_actor, monto, estado_verificacion')
    .eq('id', abonoId)
    .maybeSingle();
  if (error) return { ok: false as const, error: error.message };
  if (!abono || !abono.comision_id) return { ok: false as const, error: 'Abono no encontrado.' };
  const { data: comision, error: comisionError } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado, commission_amount, monto_pagado')
    .eq('id', abono.comision_id)
    .maybeSingle();
  if (comisionError) return { ok: false as const, error: comisionError.message };
  if (!comision) return { ok: false as const, error: 'Comisión no encontrada.' };
  return { ok: true as const, supabase, abono, comision };
}

/** La agencia confirma un abono (retracta un rechazo): suma a `monto_pagado`. Idempotente si ya estaba confirmado. */
export async function confirmarAbonoComision(
  input: VerificarAbonoInput
): Promise<ResultadoAccion<{ abonoId: string; comisionId: string; estado: string; montoPagado: number; pendiente: number }>> {
  const parsed = verificarAbonoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contextoPuedeMutarFinanzas(contexto)) return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };

  const cargado = await cargarAbonoConComision(parsed.data.abonoId);
  if (!cargado.ok) return { ok: false, error: cargado.error };
  const { supabase, abono, comision } = cargado;

  const esAgencia = contexto.membresias.some((m) => m.empresaId === comision.agency_id);
  if (!esAgencia) return { ok: false, error: 'Solo la agencia que cobra la comisión puede confirmar el abono.' };
  if (comision.estado === 'anulada') return { ok: false, error: 'Esta comisión está anulada.' };

  const total = Number(comision.commission_amount ?? 0);
  const pagadoPrevio = Number(comision.monto_pagado ?? 0);
  if (abono.estado_verificacion === 'confirmado') {
    return { ok: true, data: { abonoId: abono.id, comisionId: comision.id, estado: comision.estado, montoPagado: pagadoPrevio, pendiente: Math.round((total - pagadoPrevio) * 100) / 100 } };
  }

  const montoAbono = Math.round(Number(abono.monto ?? 0) * 100) / 100;
  if (Math.round((pagadoPrevio + montoAbono) * 100) / 100 > total) {
    return { ok: false, error: 'Confirmar este abono superaría el total de la comisión.' };
  }

  const { error: abonoError } = await supabase
    .from('comision_abonos')
    .update({ estado_verificacion: 'confirmado', verificado_el: new Date().toISOString(), motivo_rechazo: null })
    .eq('id', abono.id);
  if (abonoError) return { ok: false, error: abonoError.message };

  const nuevoPagado = Math.round((pagadoPrevio + montoAbono) * 100) / 100;
  const nuevoPendiente = Math.round((total - nuevoPagado) * 100) / 100;
  const nuevoEstado = nuevoPendiente <= 0 ? 'pagada' : 'pagada_armador';
  const cambios: Database['public']['Tables']['comisiones']['Update'] = {
    monto_pagado: nuevoPagado,
    estado: nuevoEstado,
    confirmada_el: nuevoPendiente <= 0 ? new Date().toISOString() : undefined,
  };
  const { error } = await supabase.from('comisiones').update(cambios).eq('id', comision.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');
  revalidatePath('/dashboard/reservations');
  return { ok: true, data: { abonoId: abono.id, comisionId: comision.id, estado: nuevoEstado, montoPagado: nuevoPagado, pendiente: nuevoPendiente } };
}

/** La agencia rechaza un abono pendiente con motivo: no suma nada y avisa al armador (trigger `trg_abono_rechazado`). Puede retractarse confirmándolo después. */
export async function rechazarAbonoComision(
  input: RechazarAbonoInput
): Promise<ResultadoAccion<{ abonoId: string; comisionId: string }>> {
  const parsed = rechazarAbonoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contextoPuedeMutarFinanzas(contexto)) return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };

  const cargado = await cargarAbonoConComision(parsed.data.abonoId);
  if (!cargado.ok) return { ok: false, error: cargado.error };
  const { supabase, abono, comision } = cargado;

  const esAgencia = contexto.membresias.some((m) => m.empresaId === comision.agency_id);
  if (!esAgencia) return { ok: false, error: 'Solo la agencia que cobra la comisión puede rechazar el abono.' };
  if (abono.estado_verificacion === 'confirmado') {
    return { ok: false, error: 'Este abono ya está confirmado: no se puede rechazar.' };
  }
  if (comision.estado === 'anulada') return { ok: false, error: 'Esta comisión está anulada.' };

  const { error } = await supabase
    .from('comision_abonos')
    .update({
      estado_verificacion: 'rechazado',
      motivo_rechazo: parsed.data.motivo,
      verificado_el: new Date().toISOString(),
    })
    .eq('id', abono.id);
  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');
  return { ok: true, data: { abonoId: abono.id, comisionId: comision.id } };
}

const loteSchema = z.object({
  comisionesIds: z
    .array(uuidSchema)
    .min(1, 'Selecciona al menos una comisión')
    .max(200, 'Demasiadas comisiones en un solo lote'),
  fecha: fechaSchema,
  referencia: z
    .string()
    .trim()
    .min(3, 'Indica una referencia del pago (transferencia, Bizum…)')
    .max(120, 'La referencia es demasiado larga'),
});

const loteConfirmarSchema = z.object({
  comisionesIds: z
    .array(uuidSchema)
    .min(1, 'Selecciona al menos una comisión')
    .max(200, 'Demasiadas comisiones en un solo lote'),
});

export type MarcarLoteInput = z.input<typeof loteSchema>;
export type ConfirmarLoteInput = z.input<typeof loteConfirmarSchema>;

type ComisionLote = {
  id: string;
  owner_id: string | null;
  agency_id: string | null;
  estado: string;
};

/**
 * Carga las comisiones del lote y comprueba que **todas** pertenecen a la misma
 * parte (armador o agencia) del usuario. Es la barrera que impide mezclar
 * cuentas de armadores distintos en una sola liquidación.
 */
async function cargarLote(
  supabase: Awaited<ReturnType<typeof createClient>>,
  ids: string[],
  lado: 'armador' | 'agencia'
): Promise<{ ok: true; filas: ComisionLote[]; empresaId: string } | { ok: false; error: string }> {
  const { data, error } = await supabase
    .from('comisiones')
    .select('id, owner_id, agency_id, estado')
    .in('id', ids);

  if (error) return { ok: false, error: error.message };

  const filas = (data ?? []) as ComisionLote[];
  if (filas.length !== ids.length) {
    return { ok: false, error: 'Alguna de las comisiones seleccionadas no está disponible.' };
  }

  const columna = lado === 'armador' ? 'owner_id' : 'agency_id';
  const empresas = new Set(filas.map((fila) => fila[columna]));

  if (empresas.size !== 1 || empresas.has(null)) {
    return {
      ok: false,
      error:
        lado === 'armador'
          ? 'Solo puedes liquidar comisiones de un mismo armador a la vez.'
          : 'Solo puedes confirmar comisiones de una misma agencia a la vez.',
    };
  }

  return { ok: true, filas, empresaId: [...empresas][0] as string };
}

/**
 * El armador liquida **un bloque mensual completo** (o una comisión suelta) de
 * un único armador: pasa sus comisiones `pendiente` a `pagada_armador` con fecha
 * y referencia (v3 §7).
 */
export async function marcarComisionesPagadasArmador(
  input: MarcarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds, fecha, referencia } = parsed.data;

  const lote = await cargarLote(supabase, comisionesIds, 'armador');
  if (!lote.ok) return lote;

  // Fase 8: bloque mensual de comisiones = mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const esArmador = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esArmador) {
    return { ok: false, error: 'Solo el armador que debe la comisión puede liquidarla.' };
  }

  const pendientes = lote.filas.filter((fila) => fila.estado === 'pendiente').map((fila) => fila.id);
  if (pendientes.length === 0) {
    return { ok: false, error: 'Todas las comisiones seleccionadas ya estaban liquidadas.' };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
    })
    .in('id', pendientes)
    .eq('estado', 'pendiente')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}

/**
 * La agencia declara que el armador le pagó lo debido aunque él no lo hubiera
 * marcado: deja constancia con fecha y referencia y lo marca `pagada_armador`
 * (`declarada_por_agencia = true`) para poder confirmarlo a continuación.
 */
export async function declararCobroArmadorAgencia(
  input: MarcarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds, fecha, referencia } = parsed.data;

  const lote = await cargarLote(supabase, comisionesIds, 'agencia');
  if (!lote.ok) return lote;

  // Fase 8: declarar un cobro es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const esAgencia = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede declarar el cobro.' };
  }

  const pendientes = lote.filas.filter((fila) => fila.estado === 'pendiente').map((fila) => fila.id);
  if (pendientes.length === 0) {
    return { ok: false, error: 'No hay comisiones pendientes que declarar en esta selección.' };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({
      estado: 'pagada_armador',
      pagada_el: fechaAPago(fecha),
      referencia,
      pagada_por: contexto.usuarioId,
      declarada_por_agencia: true,
    })
    .in('id', pendientes)
    .eq('estado', 'pendiente')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}

/**
 * La agencia confirma la recepción de un bloque mensual completo (o de una
 * comisión suelta): `pagada_armador` → `pagada` (v3 §7).
 */
export async function confirmarComisionesRecibidas(
  input: ConfirmarLoteInput
): Promise<ResultadoAccion<{ actualizadas: number; comisionesIds: string[] }>> {
  const parsed = loteConfirmarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { comisionesIds } = parsed.data;

  // Fase 8: confirmar comisiones recibidas es una mutación financiera.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const lote = await cargarLote(supabase, comisionesIds, 'agencia');
  if (!lote.ok) return lote;

  const esAgencia = contexto.membresias.some((m) => m.empresaId === lote.empresaId);
  if (!esAgencia) {
    return { ok: false, error: 'Solo la agencia que cobra la comisión puede confirmarla.' };
  }

  const declaradas = lote.filas
    .filter((fila) => fila.estado === 'pagada_armador')
    .map((fila) => fila.id);

  if (declaradas.length === 0) {
    return {
      ok: false,
      error: 'El armador todavía no ha marcado esas comisiones como pagadas.',
    };
  }

  const { data, error } = await supabase
    .from('comisiones')
    .update({ estado: 'pagada', confirmada_el: new Date().toISOString() })
    .in('id', declaradas)
    .eq('estado', 'pagada_armador')
    .select('id');

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/comisiones');

  return {
    ok: true,
    data: { actualizadas: data?.length ?? 0, comisionesIds: (data ?? []).map((fila) => fila.id) },
  };
}


