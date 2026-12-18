'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { ERROR_PUESTO_SIN_PERMISO, contextoPuedeMutarFinanzas } from '@/utils/sesion';
import { esCuentaPlataforma, getStripe } from '@/utils/stripe';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Cancelaciones y reembolsos con Stripe Connect (v3 §8).
 *
 * - Reembolso íntegro (100 %, tasa de 20 € incluida) si cancela el **armador**,
 *   con `refund_application_fee: true`.
 * - Si cancela la agencia/cliente se aplica su `politicas_cancelacion`
 *   (`tramos`: días de antelación → % de reembolso). Por defecto, 0 %.
 * - Cada reembolso se ejecuta en la cuenta Connect del cargo y se registra en
 *   `reembolsos`; la reserva pasa a `cancelada` y la franja se libera
 *   (`public.registrar_cancelacion`, migración 0011).
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de reserva inválido'
  );

const motivoSchema = z.enum(['armador', 'agencia', 'fuerza_mayor', 'cliente']);

const previsualizarSchema = z.object({
  reservaId: uuidSchema,
  motivo: motivoSchema,
});

const cancelarSchema = previsualizarSchema.extend({
  detalle: z.string().trim().max(300, 'El detalle es demasiado largo').optional(),
});

export type MotivoCancelacion = z.infer<typeof motivoSchema>;
export type PrevisualizarCancelacionInput = z.input<typeof previsualizarSchema>;
export type CancelarReservaInput = z.input<typeof cancelarSchema>;

type PagoCancelacion = {
  id: string;
  amount: number;
  status: string | null;
  type: string;
  stripe_payment_intent_id: string | null;
  stripe_ids: Record<string, unknown> | null;
  application_fee: number | null;
};

export type TramoCancelacion = { diasAntes: number; porcentaje: number };

export type PlanCancelacion = {
  reservaId: string;
  motivo: MotivoCancelacion;
  diasRestantes: number;
  porcentaje: number;
  importePagado: number;
  importeReembolso: number;
  incluyeTasa: boolean;
  textoPolitica: string | null;
  tramos: TramoCancelacion[];
  pagos: Array<{ id: string; concepto: string; importe: number; reembolso: number }>;
};

const redondear = (valor: number) => Math.round(valor * 100) / 100;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Días naturales hasta la salida (negativo si ya pasó). */
function diasHasta(fecha: string): number {
  const salida = new Date(`${fecha}T00:00:00`).getTime();
  return Math.floor((salida - Date.now()) / 86_400_000);
}

/** Normaliza `tramos` jsonb (v3 §8) y devuelve el % aplicable. */
function porcentajePorPolitica(tramos: unknown, dias: number): { porcentaje: number; tramos: TramoCancelacion[] } {
  if (!Array.isArray(tramos)) return { porcentaje: 0, tramos: [] };

  const normalizados = tramos
    .map((tramo) => {
      if (!tramo || typeof tramo !== 'object') return null;
      const obj = tramo as Record<string, unknown>;
      const diasAntes = Number(obj.dias_antes ?? obj.dias ?? Number.NaN);
      const porcentaje = Number(obj.pct_reembolso ?? obj.pct ?? Number.NaN);
      if (!Number.isFinite(diasAntes) || !Number.isFinite(porcentaje)) return null;
      return {
        diasAntes,
        porcentaje: Math.min(100, Math.max(0, porcentaje)),
      };
    })
    .filter((tramo): tramo is TramoCancelacion => tramo !== null)
    .sort((a, b) => b.diasAntes - a.diasAntes);

  const aplicable = normalizados.find((tramo) => dias >= tramo.diasAntes);

  return { porcentaje: aplicable?.porcentaje ?? 0, tramos: normalizados };
}

async function cargarReserva(
  supabase: Awaited<ReturnType<typeof createClient>>,
  reservaId: string
) {
  const { data: reserva, error } = await supabase
    .from('reservas')
    .select('id, status, fecha, clave_franja, barco_id, proposal_id, total_price, es_historica')
    .eq('id', reservaId)
    .maybeSingle();

  if (error) return { error: error.message as string, reserva: null, armadorId: null, agenciaId: null, pagos: [] as PagoCancelacion[] };
  if (!reserva) return { error: 'No tienes acceso a esta reserva.', reserva: null, armadorId: null, agenciaId: null, pagos: [] as PagoCancelacion[] };
  // 0051: las históricas del importador son informativas: no tienen pagos,
  // franja ni reembolso que deshacer.
  if (reserva.es_historica) {
    return {
      error: 'Las reservas históricas importadas no se cancelan desde aquí.',
      reserva: null,
      armadorId: null,
      agenciaId: null,
      pagos: [] as PagoCancelacion[],
    };
  }

  let armadorId: string | null = null;
  if (reserva.barco_id) {
    const { data: barco } = await supabase
      .from('barcos')
      .select('empresa_id')
      .eq('id', reserva.barco_id)
      .maybeSingle();
    armadorId = barco?.empresa_id ?? null;
  }

  let agenciaId: string | null = null;
  if (reserva.proposal_id) {
    const { data: propuesta } = await supabase
      .from('propuestas')
      .select('agencia_id')
      .eq('id', reserva.proposal_id)
      .maybeSingle();
    agenciaId = propuesta?.agencia_id ?? null;
  }

  const { data: pagos } = await supabase
    .from('pagos')
    .select('id, amount, status, type, stripe_payment_intent_id, stripe_ids, application_fee')
    .eq('reserva_id', reservaId)
    .eq('status', 'completado');

  const filas: PagoCancelacion[] = (pagos ?? []).map((pago) => ({
    id: pago.id,
    amount: Number(pago.amount),
    status: pago.status,
    type: pago.type,
    stripe_payment_intent_id: pago.stripe_payment_intent_id,
    stripe_ids:
      pago.stripe_ids && typeof pago.stripe_ids === 'object' && !Array.isArray(pago.stripe_ids)
        ? (pago.stripe_ids as Record<string, unknown>)
        : null,
    application_fee: pago.application_fee === null ? null : Number(pago.application_fee),
  }));

  return { error: null, reserva, armadorId, agenciaId, pagos: filas };
}

function puedeCancelar(
  esAdmin: boolean,
  motivo: MotivoCancelacion,
  membresias: string[],
  armadorId: string | null,
  agenciaId: string | null
): boolean {
  if (esAdmin) return true;

  const esArmador = armadorId ? membresias.includes(armadorId) : false;
  const esAgencia = agenciaId ? membresias.includes(agenciaId) : false;

  if (motivo === 'armador') return esArmador;
  if (motivo === 'agencia' || motivo === 'cliente') return esAgencia;
  return esArmador || esAgencia;
}

/**
 * Calcula el % y el importe del reembolso antes de cancelar (v3 §8).
 */
export async function previsualizarCancelacion(
  input: PrevisualizarCancelacionInput
): Promise<ResultadoAccion<PlanCancelacion>> {
  const parsed = previsualizarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { reservaId, motivo } = parsed.data;
  const cargado = await cargarReserva(supabase, reservaId);

  // Fase 8: la previsualización muestra importes de reembolso (dinero).
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  if (cargado.error || !cargado.reserva) {
    return { ok: false, error: cargado.error ?? 'Reserva no encontrada.' };
  }

  const reserva = cargado.reserva;

  const autorizado = puedeCancelar(
    contexto.esAdminPlataforma,
    motivo,
    contexto.membresias.map((m) => m.empresaId),
    cargado.armadorId,
    cargado.agenciaId
  );

  if (!autorizado) {
    return { ok: false, error: 'Tu empresa no puede cancelar esta reserva con ese motivo.' };
  }

  if (reserva.status === 'cancelada') {
    return { ok: false, error: 'La reserva ya está cancelada.' };
  }

  const diasRestantes = diasHasta(reserva.fecha);
  const empresaPolitica = cargado.agenciaId ?? cargado.armadorId;
  const esArmadorSolicitante =
    contexto.esAdminPlataforma ||
    (cargado.armadorId ? contexto.membresias.some((m) => m.empresaId === cargado.armadorId) : false);

  let porcentaje = 0;
  let tramos: TramoCancelacion[] = [];
  let textoPolitica: string | null = null;

  if (motivo === 'armador' || (motivo === 'fuerza_mayor' && esArmadorSolicitante)) {
    // v3 §8: si cancela el armador, reembolso íntegro de todas las líneas.
    porcentaje = 100;
  } else {
    const { data: politica } = empresaPolitica
      ? await supabase
          .from('politicas_cancelacion')
          .select('tramos, causas_fuerza_mayor, texto_cliente')
          .eq('empresa_id', empresaPolitica)
          .maybeSingle()
      : { data: null };

    const calculo = porcentajePorPolitica(politica?.tramos, diasRestantes);
    tramos = calculo.tramos;
    porcentaje = calculo.porcentaje;
    textoPolitica = politica?.texto_cliente ?? null;

    const causas = politica?.causas_fuerza_mayor ?? [];
    if (motivo === 'fuerza_mayor' && causas.length > 0) {
      porcentaje = 100;
    }
  }

  const importePagado = redondear(cargado.pagos.reduce((total, pago) => total + pago.amount, 0));
  const pagos = cargado.pagos.map((pago) => ({
    id: pago.id,
    concepto: pago.type,
    importe: pago.amount,
    reembolso: redondear((pago.amount * porcentaje) / 100),
  }));

  return {
    ok: true,
    data: {
      reservaId,
      motivo,
      diasRestantes,
      porcentaje,
      importePagado,
      importeReembolso: redondear(pagos.reduce((total, pago) => total + pago.reembolso, 0)),
      incluyeTasa: porcentaje >= 100,
      textoPolitica,
      tramos,
      pagos,
    },
  };
}

/**
 * Ejecuta los reembolsos en Stripe Connect y cancela la reserva (v3 §8).
 */
export async function cancelarReservaYReembolsar(input: CancelarReservaInput): Promise<
  ResultadoAccion<{
    reservaId: string;
    porcentaje: number;
    importeReembolsado: number;
    reembolsos: number;
    comisionAnulada: boolean;
    franjaLiberada: boolean;
  }>
> {
  const parsed = cancelarSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { reservaId, motivo, detalle } = parsed.data;
  const cargado = await cargarReserva(supabase, reservaId);

  // Fase 8: cancelar y reembolsar mueve dinero real en Stripe Connect.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  if (cargado.error || !cargado.reserva) {
    return { ok: false, error: cargado.error ?? 'Reserva no encontrada.' };
  }

  const reserva = cargado.reserva;

  const autorizado = puedeCancelar(
    contexto.esAdminPlataforma,
    motivo,
    contexto.membresias.map((m) => m.empresaId),
    cargado.armadorId,
    cargado.agenciaId
  );

  if (!autorizado) {
    return { ok: false, error: 'Tu empresa no puede cancelar esta reserva con ese motivo.' };
  }

  if (reserva.status === 'cancelada') {
    return { ok: false, error: 'La reserva ya está cancelada.' };
  }

  const diasRestantes = diasHasta(reserva.fecha);
  const empresaPolitica = cargado.agenciaId ?? cargado.armadorId;
  const esArmadorSolicitante =
    contexto.esAdminPlataforma ||
    (cargado.armadorId ? contexto.membresias.some((m) => m.empresaId === cargado.armadorId) : false);

  let porcentaje = 0;

  if (motivo === 'armador' || (motivo === 'fuerza_mayor' && esArmadorSolicitante)) {
    porcentaje = 100;
  } else {
    const { data: politica } = empresaPolitica
      ? await supabase
          .from('politicas_cancelacion')
          .select('tramos, causas_fuerza_mayor')
          .eq('empresa_id', empresaPolitica)
          .maybeSingle()
      : { data: null };

    porcentaje = porcentajePorPolitica(politica?.tramos, diasRestantes).porcentaje;

    const causas = politica?.causas_fuerza_mayor ?? [];
    if (motivo === 'fuerza_mayor' && causas.length > 0) {
      porcentaje = 100;
    }
  }

  const motivoRegistro = detalle ? `${motivo} · ${detalle}` : motivo;

  const filasReembolso: Array<{
    pago_id: string;
    importe: number;
    motivo: string;
    incluye_tasa: boolean;
    stripe_refund_id: string | null;
    stripe_account_id: string | null;
    cancelado_por: string;
    porcentaje: number;
  }> = [];

  let importeReembolsado = 0;

  if (porcentaje > 0 && cargado.pagos.length > 0) {
    let stripe: ReturnType<typeof getStripe>;
    try {
      stripe = getStripe();
    } catch (error) {
      return {
        ok: false,
        error:
          error instanceof Error
            ? error.message
            : 'Stripe no está configurado para ejecutar el reembolso.',
      };
    }

    const errores: string[] = [];

    for (const pago of cargado.pagos) {
      const importeReembolso = redondear((pago.amount * porcentaje) / 100);
      if (importeReembolso <= 0) continue;

      const account =
        typeof pago.stripe_ids?.account === 'string' ? pago.stripe_ids.account : null;

      if (!pago.stripe_payment_intent_id || !account) {
        errores.push(
          `El pago ${pago.id} (${importeReembolso.toFixed(2)} €) no tiene datos de Stripe: reembólsalo manualmente.`
        );
        continue;
      }

      const devolverTasa = motivo === 'armador' && Number(pago.application_fee ?? 0) > 0;
      // Modo cobro directo (0043): el cargo vive en la cuenta maestra de la
      // plataforma, así que el reembolso se crea sin `stripeAccount`.
      const enPlataforma = esCuentaPlataforma(account);

      try {
        const refund = await stripe.refunds.create(
          {
            payment_intent: pago.stripe_payment_intent_id,
            ...(porcentaje >= 100 ? {} : { amount: Math.round(importeReembolso * 100) }),
            ...(devolverTasa ? { refund_application_fee: true } : {}),
          },
          enPlataforma
            ? { idempotencyKey: `cancelacion-${reservaId}-${pago.id}` }
            : {
                stripeAccount: account,
                idempotencyKey: `cancelacion-${reservaId}-${pago.id}`,
              }
        );

        importeReembolsado = redondear(importeReembolsado + importeReembolso);

        filasReembolso.push({
          pago_id: pago.id,
          importe: importeReembolso,
          motivo: motivoRegistro,
          incluye_tasa: porcentaje >= 100 && devolverTasa,
          stripe_refund_id: refund.id,
          // `reembolsos.stripe_account_id` es una cuenta Connect (`acct_…`);
          // en cobro directo el reembolso se hizo en la cuenta maestra → null.
          stripe_account_id: enPlataforma ? null : account,
          cancelado_por: contexto.usuarioId,
          porcentaje,
        });

        if (porcentaje >= 100) {
          await supabase.from('pagos').update({ status: 'reembolsado' }).eq('id', pago.id);
        }
      } catch (error) {
        errores.push(
          `Pago ${pago.id}: ${error instanceof Error ? error.message : 'error desconocido de Stripe'}`
        );
      }
    }

    if (errores.length > 0) {
      return { ok: false, error: 'No se completaron todos los reembolsos · ' + errores.join(' · ') };
    }
  }

  if (filasReembolso.length > 0) {
    const { error: reembolsosError } = await supabase.from('reembolsos').insert(filasReembolso);
    if (reembolsosError) {
      return {
        ok: false,
        error:
          'Reembolsos ejecutados en Stripe pero no registrados en `reembolsos`: ' +
          reembolsosError.message,
      };
    }
  }

  const { data: cancelacion, error: cancelacionError } = await supabase.rpc(
    'registrar_cancelacion',
    {
      p_reserva_id: reservaId,
      p_motivo: motivo,
      p_detalle: detalle && detalle.trim() !== '' ? detalle : null,
    }
  );

  if (cancelacionError) return { ok: false, error: cancelacionError.message };

  const fila = cancelacion?.[0];

  revalidatePath('/dashboard/reservations');
  revalidatePath('/dashboard/operacion');
  revalidatePath('/dashboard/comisiones');
  revalidatePath('/dashboard/calendar');

  return {
    ok: true,
    data: {
      reservaId,
      porcentaje,
      importeReembolsado,
      reembolsos: filasReembolso.length,
      comisionAnulada: Boolean(fila?.comision_anulada),
      franjaLiberada: Boolean(fila?.franja_liberada),
    },
  };
}