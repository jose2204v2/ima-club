import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type Stripe from 'stripe';
import { createAdminClient } from '@/utils/supabase-admin';
import { getStripe } from '@/utils/stripe';
import { finalizarReservaSiPagada } from '@/utils/stripe-pagos';

/**
 * Cobro de la página de pago única (v3 §6.1–§6.3).
 *
 * - Un único PaymentMethod (creado con SetupIntent) se clona a cada cuenta
 *   conectada y se cobra como **direct charge**.
 * - La tasa de plataforma se retiene como `application_fee_amount` en el cargo
 *   del armador (o de la agencia si no hay barco).
 * - Se registran intentos/resultados en `pagos` con `stripe_ids`,
 *   `application_fee` y `comision_stripe`.
 * - Si un cargo falla, se reembolsan los anteriores y la reserva NO se confirma.
 */

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bodySchema = z.object({
  propuestaId: z.string().regex(UUID_RE, 'Propuesta inválida'),
  paymentMethodId: z
    .string()
    .regex(/^pm_[A-Za-z0-9]+$/, 'Método de pago inválido (PaymentMethod de Stripe)'),
  setupIntentId: z
    .string()
    .regex(/^seti_[A-Za-z0-9]+$/, 'SetupIntent inválido'),
});

type Linea = {
  id: string;
  tipo: string;
  importe: number;
  empresa_cobradora_id: string | null;
};

type Grupo = {
  cuenta: string;
  empresaId: string;
  empresaNombre: string;
  lineas: Linea[];
  importe: number;
  esPrimario: boolean;
};

const redondear = (valor: number) => Math.round(valor * 100) / 100;

const mensajeError = (error: unknown) =>
  error instanceof Error ? error.message : 'Error desconocido al procesar el pago.';

const tipoPago = (tipo: string): 'deposito' | 'extra' | 'tarifa_fija' => {
  if (tipo === 'barco') return 'deposito';
  if (tipo === 'extra') return 'extra';
  return 'tarifa_fija';
};

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { ok: false, error: parsed.error.issues.map((i) => i.message).join(' · ') },
        { status: 400 }
      );
    }

    const { propuestaId, paymentMethodId, setupIntentId } = parsed.data;
    const admin = createAdminClient();

    let stripe: Stripe;
    try {
      stripe = getStripe();
    } catch (error) {
      return NextResponse.json({ ok: false, error: mensajeError(error) }, { status: 503 });
    }

    // La tarjeta debe venir de un SetupIntent de ESTA propuesta (evita usar
    // PaymentMethods ajenos y ata el cobro al portal correcto).
    const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
    const paymentMethodDelSetup =
      typeof setupIntent.payment_method === 'string'
        ? setupIntent.payment_method
        : setupIntent.payment_method?.id ?? null;

    if (setupIntent.status !== 'succeeded') {
      return NextResponse.json(
        { ok: false, error: 'La tarjeta no se ha validado correctamente.' },
        { status: 409 }
      );
    }
    if (paymentMethodDelSetup !== paymentMethodId) {
      return NextResponse.json(
        { ok: false, error: 'El método de pago no coincide con la validación.' },
        { status: 400 }
      );
    }
    if (setupIntent.metadata?.propuesta_id !== propuestaId) {
      return NextResponse.json(
        { ok: false, error: 'El pago no corresponde a esta propuesta.' },
        { status: 400 }
      );
    }

    const { data: propuesta } = await admin
      .from('propuestas')
      .select('id, status')
      .eq('id', propuestaId)
      .maybeSingle();

    if (!propuesta) {
      return NextResponse.json({ ok: false, error: 'Propuesta no encontrada.' }, { status: 404 });
    }
    if (propuesta.status !== 'aceptada') {
      return NextResponse.json(
        { ok: false, error: 'La propuesta debe estar aceptada antes de pagar.' },
        { status: 409 }
      );
    }

    const { data: reserva } = await admin
      .from('reservas')
      .select('id, status')
      .eq('proposal_id', propuestaId)
      .maybeSingle();

    if (!reserva) {
      return NextResponse.json(
        { ok: false, error: 'Aún no hay reserva. Acepta la propuesta primero.' },
        { status: 409 }
      );
    }
    if (reserva.status === 'confirmada') {
      return NextResponse.json({
        ok: true,
        reservaId: reserva.id,
        yaPagada: true,
        confirmada: true,
      });
    }
    if (reserva.status !== 'pendiente_pago') {
      return NextResponse.json(
        { ok: false, error: 'La reserva no está pendiente de pago.' },
        { status: 409 }
      );
    }

    const { data: lineasData } = await admin
      .from('lineas_reserva')
      .select('id, tipo, importe, empresa_cobradora_id')
      .eq('reserva_id', reserva.id)
      .order('created_at', { ascending: true });

    const lineas: Linea[] = (lineasData ?? []).map((linea) => ({
      id: linea.id,
      tipo: linea.tipo,
      importe: Number(linea.importe),
      empresa_cobradora_id: linea.empresa_cobradora_id,
    }));

    if (lineas.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'La reserva no tiene líneas que cobrar.' },
        { status: 409 }
      );
    }

    const totalLineas = redondear(lineas.reduce((total, linea) => total + linea.importe, 0));
    const lineasTasa = lineas.filter((linea) => linea.tipo === 'tasa_plataforma');
    const tasaTotal = redondear(lineasTasa.reduce((total, linea) => total + linea.importe, 0));
    const lineasCobrables = lineas.filter((linea) => linea.tipo !== 'tasa_plataforma');

    if (lineasCobrables.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'No hay líneas cobrables en la reserva.' },
        { status: 422 }
      );
    }
    if (lineasCobrables.some((linea) => !linea.empresa_cobradora_id)) {
      return NextResponse.json(
        { ok: false, error: 'Hay líneas sin empresa cobradora.' },
        { status: 422 }
      );
    }

    // Idempotencia: si ya está todo cobrado, se confirma la reserva.
    const { data: pagosPrevios } = await admin
      .from('pagos')
      .select('id, amount, status, stripe_payment_intent_id, stripe_ids')
      .eq('reserva_id', reserva.id);

    const completados = (pagosPrevios ?? []).filter((pago) => pago.status === 'completado');
    const totalCompletado = redondear(
      completados.reduce((total, pago) => total + Number(pago.amount), 0)
    );

    if (totalCompletado + 0.01 >= totalLineas) {
      const final = await finalizarReservaSiPagada(reserva.id);
      return NextResponse.json({
        ok: true,
        reservaId: reserva.id,
        yaPagada: true,
        confirmada: final.confirmada,
      });
    }

    // Si quedó un cobro parcial de un intento anterior, se reembolsa antes.
    if (completados.length > 0) {
      for (const pago of completados) {
        const account = (pago.stripe_ids as { account?: string } | null)?.account;
        if (pago.stripe_payment_intent_id && account) {
          try {
            await stripe.refunds.create(
              { payment_intent: pago.stripe_payment_intent_id },
              { stripeAccount: account, idempotencyKey: `reembolso-${pago.stripe_payment_intent_id}` }
            );
          } catch {
            // Se deja constancia abajo; la reserva no se confirma.
          }
        }
      }
      await admin
        .from('pagos')
        .update({ status: 'reembolsado' })
        .eq('reserva_id', reserva.id)
        .eq('status', 'completado');
    }

    await admin
      .from('pagos')
      .delete()
      .eq('reserva_id', reserva.id)
      .in('status', ['pendiente', 'fallido', 'reembolsado']);

    // Agrupar líneas por empresa cobradora (una cuenta Connect por grupo).
    const empresaIds = Array.from(
      new Set(
        lineasCobrables
          .map((linea) => linea.empresa_cobradora_id)
          .filter((id): id is string => Boolean(id))
      )
    );

    const { data: empresas } = await admin
      .from('empresas')
      .select('id, nombre, stripe_account_id')
      .in('id', empresaIds);

    const grupos: Grupo[] = [];

    for (const empresaId of empresaIds) {
      const empresa = empresas?.find((e) => e.id === empresaId);
      if (!empresa) {
        return NextResponse.json(
          { ok: false, error: 'Falta una empresa cobradora en el sistema.' },
          { status: 422 }
        );
      }
      if (!empresa.stripe_account_id) {
        return NextResponse.json(
          {
            ok: false,
            error: `La empresa ${empresa.nombre} aún no tiene Stripe Connect configurado.`,
          },
          { status: 409 }
        );
      }

      const account = await stripe.accounts.retrieve(empresa.stripe_account_id);
      if (!account.charges_enabled) {
        return NextResponse.json(
          {
            ok: false,
            error: `La cuenta de Stripe de ${empresa.nombre} no admite cobros todavía.`,
          },
          { status: 409 }
        );
      }

      const lineasGrupo = lineasCobrables.filter(
        (linea) => linea.empresa_cobradora_id === empresaId
      );

      grupos.push({
        cuenta: empresa.stripe_account_id,
        empresaId,
        empresaNombre: empresa.nombre,
        lineas: lineasGrupo,
        importe: redondear(lineasGrupo.reduce((total, linea) => total + linea.importe, 0)),
        esPrimario: lineasGrupo.some((linea) => linea.tipo === 'barco'),
      });
    }

    if (grupos.length === 0) {
      return NextResponse.json(
        { ok: false, error: 'No se pudo determinar ninguna cuenta cobradora.' },
        { status: 422 }
      );
    }

    // El application fee (tasa) se retiene en el cargo del barco o, si no hay,
    // en el de la agencia (producto propio sin barco) — v3 §6.2.
    if (!grupos.some((grupo) => grupo.esPrimario)) {
      grupos[0].esPrimario = true;
    }

    // Registrar los intentos pendientes (uno por línea, incluida la tasa).
    const filasPendientes = lineas.map((linea) => ({
      reserva_id: reserva.id,
      linea_id: linea.id,
      empresa_cobradora_id: linea.empresa_cobradora_id,
      type: tipoPago(linea.tipo),
      method: 'stripe' as const,
      amount: linea.importe,
      status: 'pendiente' as const,
    }));

    const { error: pagosError } = await admin.from('pagos').insert(filasPendientes);
    if (pagosError) {
      return NextResponse.json(
        { ok: false, error: 'No se pudieron registrar los intentos de pago: ' + pagosError.message },
        { status: 500 }
      );
    }

    const cobros: Array<{
      grupo: Grupo;
      pi: Stripe.PaymentIntent;
      cloneId: string;
      comisionStripe: number | null;
    }> = [];

    const intentoId = randomUUID();

    try {
      for (const grupo of grupos) {
        // Clonar el PaymentMethod del cliente en la cuenta conectada.
        const clone = await stripe.paymentMethods.create(
          { payment_method: paymentMethodId },
          { stripeAccount: grupo.cuenta }
        );

        const fee = grupo.esPrimario && tasaTotal > 0 ? Math.round(tasaTotal * 100) : undefined;

        const pi = await stripe.paymentIntents.create(
          {
            amount: Math.round(grupo.importe * 100),
            currency: 'eur',
            payment_method: clone.id,
            confirm: true,
            automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
            application_fee_amount: fee,
            metadata: {
              reserva_id: reserva.id,
              propuesta_id: propuestaId,
              empresa_cobradora_id: grupo.empresaId,
            },
            expand: ['latest_charge.balance_transaction'],
          },
          { stripeAccount: grupo.cuenta, idempotencyKey: `cobro-${intentoId}-${grupo.empresaId}` }
        );

        if (pi.status !== 'succeeded') {
          throw new Error(`El cargo de ${grupo.empresaNombre} quedó en estado ${pi.status}.`);
        }

        const charge =
          typeof pi.latest_charge === 'object' && pi.latest_charge !== null
            ? pi.latest_charge
            : null;
        const balance =
          charge &&
          typeof charge.balance_transaction === 'object' &&
          charge.balance_transaction !== null
            ? charge.balance_transaction
            : null;

        cobros.push({
          grupo,
          pi,
          cloneId: clone.id,
          comisionStripe: balance ? redondear(balance.fee / 100) : null,
        });
      }
    } catch (error) {
      // Revertir: reembolsar los cargos ya realizados y registrarlo.
      for (const cobro of cobros) {
        try {
          await stripe.refunds.create(
            { payment_intent: cobro.pi.id },
            { stripeAccount: cobro.grupo.cuenta, idempotencyKey: `reembolso-${cobro.pi.id}` }
          );
        } catch {
          // Si el reembolso falla queda para revisión manual.
        }
      }

      for (const cobro of cobros) {
        await admin
          .from('pagos')
          .update({ status: 'reembolsado' })
          .eq('reserva_id', reserva.id)
          .in(
            'linea_id',
            cobro.grupo.lineas.map((linea) => linea.id)
          );
      }

      await admin
        .from('pagos')
        .update({ status: 'fallido' })
        .eq('reserva_id', reserva.id)
        .eq('status', 'pendiente');

      return NextResponse.json(
        {
          ok: false,
          error: mensajeError(error),
          reservaId: reserva.id,
          confirmada: false,
        },
        { status: 502 }
      );
    }

    // Persistir resultados de los cargos por línea.
    for (const cobro of cobros) {
      const idsLineas = cobro.grupo.lineas.map((linea) => linea.id);
      const primaria =
        cobro.grupo.lineas.find((linea) => linea.tipo === 'barco') ?? cobro.grupo.lineas[0];
      const chargeId =
        typeof cobro.pi.latest_charge === 'string'
          ? cobro.pi.latest_charge
          : cobro.pi.latest_charge?.id ?? null;

      await admin
        .from('pagos')
        .update({
          status: 'completado',
          stripe_payment_intent_id: cobro.pi.id,
          stripe_ids: {
            account: cobro.grupo.cuenta,
            payment_intent: cobro.pi.id,
            charge: chargeId,
            payment_method: cobro.cloneId,
          },
        })
        .eq('reserva_id', reserva.id)
        .in('linea_id', idsLineas);

      await admin
        .from('pagos')
        .update({
          application_fee: cobro.grupo.esPrimario && tasaTotal > 0 ? tasaTotal : null,
          comision_stripe: cobro.comisionStripe,
        })
        .eq('reserva_id', reserva.id)
        .eq('linea_id', primaria.id);
    }

    const primario = cobros.find((cobro) => cobro.grupo.esPrimario) ?? cobros[0];

    // La tasa se cobra dentro del cargo primario como application_fee (v3 §6.2).
    if (lineasTasa.length > 0) {
      await admin
        .from('pagos')
        .update({
          status: 'completado',
          stripe_payment_intent_id: primario.pi.id,
          application_fee: tasaTotal > 0 ? tasaTotal : null,
          comision_stripe: null,
          stripe_ids: {
            account: primario.grupo.cuenta,
            payment_intent: primario.pi.id,
            nota: 'application_fee',
          },
        })
        .eq('reserva_id', reserva.id)
        .in(
          'linea_id',
          lineasTasa.map((linea) => linea.id)
        );
    }

    const final = await finalizarReservaSiPagada(reserva.id);

    return NextResponse.json({
      ok: true,
      reservaId: reserva.id,
      total: totalLineas,
      confirmada: final.confirmada,
      comision: final.comision,
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: mensajeError(error) }, { status: 500 });
  }
}
