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
      <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-xl text-center">
        <p className="text-emerald-400 font-bold text-lg">¡Pago completado!</p>
        <p className="text-sm text-slate-300 mt-1">
          Hemos recibido {formatearEuros(total)}. Tu reserva queda confirmada.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      <div className="bg-white rounded-xl p-4">
        <PaymentElement options={{ layout: 'tabs' }} />
      </div>

      {error ? (
        <p
          role="alert"
          className="text-sm text-red-300 bg-red-500/15 border border-red-500/40 rounded-lg p-3"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!stripe || procesando}
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl transition-all duration-300 text-lg shadow-[0_0_20px_rgba(16,185,129,0.35)] hover:shadow-[0_0_30px_rgba(16,185,129,0.55)] flex items-center justify-center gap-2 disabled:opacity-50"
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
      <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-sm text-amber-300">
        El pago con tarjeta aún no está configurado. Contacta con tu agencia.
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 text-sm text-red-300">
        {error}
      </div>
    );
  }

  if (!clientSecret || !stripePromise) {
    return (
      <div className="bg-white/5 border border-white/10 rounded-xl p-6 text-center text-sm text-slate-400">
        Preparando el pago seguro...
      </div>
    );
  }

  return (
    <div className="bg-[#0f172a] border border-white/10 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Pago único seguro</p>
        <p className="text-lg font-bold text-emerald-400">{formatearEuros(total)}</p>
      </div>

      <Elements
        stripe={stripePromise}
        options={{
          clientSecret,
          locale: 'es',
          appearance: { theme: 'night', labels: 'floating' },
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
