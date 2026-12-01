import { NextResponse } from 'next/server';
import type Stripe from 'stripe';
import { createAdminClient } from '@/utils/supabase-admin';
import { getStripe } from '@/utils/stripe';
import { finalizarReservaSiPagada } from '@/utils/stripe-pagos';

/**
 * Webhook de Stripe (v3 §6.2).
 *
 * - Verifica la firma con `STRIPE_WEBHOOK_SECRET`.
 * - `payment_intent.succeeded`: marca el `pago` como completado y actúa como
 *   **respaldo** de `/api/stripe/cobrar` confirmando la reserva si los pagos
 *   registrados ya cubren todas las líneas. Nunca crea la reserva ni acepta la
 *   propuesta por sí mismo (v3 §5.1–§5.2).
 * - `payment_intent.payment_failed`: marca el intento como fallido.
 *
 * Para direct charges hay que activar en Stripe "eventos de cuentas conectadas".
 */

export const runtime = 'nodejs';

const mensajeError = (error: unknown) =>
  error instanceof Error ? error.message : 'Error desconocido.';

export async function POST(req: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: 'Webhook no configurado: falta STRIPE_WEBHOOK_SECRET.' },
      { status: 503 }
    );
  }

  const signature = req.headers.get('stripe-signature');
  if (!signature) {
    return NextResponse.json({ error: 'Falta la cabecera stripe-signature.' }, { status: 400 });
  }

  const rawBody = await req.text();

  let event: Stripe.Event;
  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(rawBody, signature, secret);
  } catch (error) {
    return NextResponse.json(
      { error: 'Firma de webhook inválida: ' + mensajeError(error) },
      { status: 400 }
    );
  }

  try {
    const admin = createAdminClient();

    if (event.type === 'payment_intent.succeeded') {
      const pi = event.data.object as Stripe.PaymentIntent;

      await admin
        .from('pagos')
        .update({ status: 'completado' })
        .eq('stripe_payment_intent_id', pi.id)
        .neq('status', 'completado');

      const { data } = await admin
        .from('pagos')
        .select('reserva_id')
        .eq('stripe_payment_intent_id', pi.id)
        .limit(1)
        .maybeSingle();

      let reservaId = data?.reserva_id ?? null;

      // Respaldo del endpoint de cobro: si el cargo aún no tiene `pagos`
      // asociados (el proceso pudo morir justo después del cobro), se busca la
      // reserva por la propuesta del metadata. `finalizarReservaSiPagada` solo
      // confirma cuando los pagos registrados cubren todas las líneas, así que
      // este camino nunca crea la reserva ni acepta la propuesta por sí mismo.
      if (!reservaId && pi.metadata?.propuesta_id) {
        const { data: reserva } = await admin
          .from('reservas')
          .select('id')
          .eq('proposal_id', pi.metadata.propuesta_id)
          .maybeSingle();

        reservaId = reserva?.id ?? null;
      }

      if (reservaId) {
        await finalizarReservaSiPagada(reservaId);
      }
    } else if (event.type === 'payment_intent.payment_failed') {
      const pi = event.data.object as Stripe.PaymentIntent;
      await admin
        .from('pagos')
        .update({ status: 'fallido' })
        .eq('stripe_payment_intent_id', pi.id)
        .eq('status', 'pendiente');
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    return NextResponse.json(
      { error: 'Error procesando el webhook: ' + mensajeError(error) },
      { status: 500 }
    );
  }
}
