'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { CreditCard, Lock } from 'lucide-react';
import { crearSetupIntentPago } from './actions';
import { formatearEuros } from './formato';

function FormularioPago({
  propuestaId,
  total,
  onPagado,
}: {
  propuestaId: string;
  total: number;
  onPagado: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    // Sin `preventDefault` el formulario se envía al servidor y la página se
    // recarga sin llegar a llamar nunca a `/api/stripe/cobrar`.
    event.preventDefault();
    event.stopPropagation();

    if (procesando) return;

    if (!stripe || !elements) {
      setError(
        'El formulario de pago todavía se está preparando. Espera un segundo e inténtalo de nuevo.'
      );
      return;
    }

    setProcesando(true);
    setError(null);

    try {
      // Valida los campos del PaymentElement antes de confirmar.
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setError(submitError.message ?? 'Revisa los datos de la tarjeta.');
        return;
      }

      const { error: setupError, setupIntent } = await stripe.confirmSetup({
        elements,
        confirmParams: { return_url: window.location.href },
        redirect: 'if_required',
      });

      if (setupError) {
        setError(setupError.message ?? 'No se pudo validar la tarjeta.');
        return;
      }
      if (!setupIntent) {
        setError('Stripe no devolvió el SetupIntent. Inténtalo de nuevo.');
        return;
      }

      const paymentMethodId =
        typeof setupIntent.payment_method === 'string'
          ? setupIntent.payment_method
          : setupIntent.payment_method?.id ?? null;

      if (!paymentMethodId) {
        setError('Stripe no devolvió el método de pago. Inténtalo de nuevo.');
        return;
      }

      const response = await fetch('/api/stripe/cobrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propuestaId, paymentMethodId, setupIntentId: setupIntent.id }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? 'El cobro no se pudo completar. Inténtalo de nuevo.');
        return;
      }

      setOk(true);
      onPagado();
      router.refresh();
    } catch (err) {
      console.error('Error al cobrar la reserva', err);
      setError(
        err instanceof Error
          ? `No se pudo completar el pago: ${err.message}`
          : 'No se pudo conectar con el servidor de pagos.'
      );
    } finally {
      setProcesando(false);
    }
  };

  if (ok) {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
        <p className="text-lg font-bold text-emerald-700">¡Pago completado!</p>
        <p className="mt-1 text-sm text-emerald-800/80">
          Hemos recibido {formatearEuros(total)}. Tu reserva queda confirmada.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="rounded-xl bg-white p-4 ring-1 ring-slate-900/8">
        <PaymentElement options={{ layout: 'tabs' }} />
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!stripe || procesando}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise py-4 text-lg font-bold text-white shadow-[var(--shadow-glow-sea)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_48px_-22px_rgba(2,132,199,0.85)] disabled:opacity-50"
      >
        <CreditCard size={22} />
        {procesando ? 'Procesando pago...' : `Pagar ${formatearEuros(total)}`}
      </button>
    </form>
  );
}

export default function PagoUnico({
  propuestaId,
  total,
  publishableKey,
  onPagado,
}: {
  propuestaId: string;
  total: number;
  publishableKey: string | null;
  onPagado: () => void;
}) {
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stripePromise = useMemo(
    () => (publishableKey ? loadStripe(publishableKey) : null),
    [publishableKey]
  );

  useEffect(() => {
    let activo = true;
    if (!publishableKey) return;

    crearSetupIntentPago({ propuestaId })
      .then((resultado) => {
        if (!activo) return;
        if (resultado.ok) setClientSecret(resultado.clientSecret);
        else setError(resultado.error);
      })
      .catch(() => {
        if (!activo) return;
        setError('No se pudo preparar el pago. Inténtalo de nuevo en unos segundos.');
      });

    return () => {
      activo = false;
    };
  }, [propuestaId, publishableKey]);

  if (!publishableKey) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
        El pago con tarjeta aún no está configurado. Contacta con tu agencia.
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
        {error}
      </div>
    );
  }

  if (!clientSecret || !stripePromise) {
    return (
      <div className="rounded-xl border border-slate-900/8 bg-slate-50 p-6 text-center text-sm text-slate-500">
        Preparando el pago seguro...
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-2xl border border-slate-900/8 bg-slate-50 p-5">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500">
          Pago único seguro
        </p>
        <p className="font-display text-lg font-semibold text-lux-navy">{formatearEuros(total)}</p>
      </div>

      <Elements
        stripe={stripePromise}
        options={{
          clientSecret,
          locale: 'es',
          appearance: { theme: 'stripe', labels: 'floating' },
        }}
      >
        <FormularioPago propuestaId={propuestaId} total={total} onPagado={onPagado} />
      </Elements>

      <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1">
        <Lock size={11} /> Pago procesado por Stripe. La tarjeta se introduce una sola vez.
      </p>
    </div>
  );
}
