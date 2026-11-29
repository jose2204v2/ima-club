'use client';

import { useEffect, useMemo, useState } from 'react';
import { loadStripe } from '@stripe/stripe-js';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { CreditCard, Lock } from 'lucide-react';
import { crearSetupIntentPago } from './actions';

const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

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
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements || procesando) return;

    setProcesando(true);
    setError(null);

    const { error: setupError, setupIntent } = await stripe.confirmSetup({
      elements,
      confirmParams: { return_url: window.location.href },
      redirect: 'if_required',
    });

    if (setupError || !setupIntent) {
      setError(setupError?.message ?? 'No se pudo validar la tarjeta.');
      setProcesando(false);
      return;
    }

    const paymentMethodId =
      typeof setupIntent.payment_method === 'string'
        ? setupIntent.payment_method
        : setupIntent.payment_method?.id ?? null;

    if (!paymentMethodId) {
      setError('Stripe no devolvió el método de pago.');
      setProcesando(false);
      return;
    }

    try {
      const response = await fetch('/api/stripe/cobrar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ propuestaId, paymentMethodId, setupIntentId: setupIntent.id }),
      });
      const data = await response.json().catch(() => null);

      if (!response.ok || !data?.ok) {
        setError(data?.error ?? 'El cobro no se pudo completar. Inténtalo de nuevo.');
        setProcesando(false);
        return;
      }

      setOk(true);
      onPagado();
    } catch {
      setError('No se pudo conectar con el servidor de pagos.');
      setProcesando(false);
    }
  };

  if (ok) {
    return (
      <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-xl text-center">
        <p className="text-emerald-400 font-bold text-lg">¡Pago completado!</p>
        <p className="text-sm text-slate-300 mt-1">
          Hemos recibido {eur.format(total)}. Tu reserva queda confirmada.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="bg-white rounded-xl p-4">
        <PaymentElement options={{ layout: 'tabs' }} />
      </div>

      {error ? (
        <p className="text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={!stripe || procesando}
        className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl transition-all duration-300 text-lg shadow-[0_0_20px_rgba(16,185,129,0.35)] hover:shadow-[0_0_30px_rgba(16,185,129,0.55)] flex items-center justify-center gap-2 disabled:opacity-50"
      >
        <CreditCard size={22} />
        {procesando ? 'Procesando pago...' : `Pagar ${eur.format(total)}`}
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

    crearSetupIntentPago({ propuestaId }).then((resultado) => {
      if (!activo) return;
      if (resultado.ok) setClientSecret(resultado.clientSecret);
      else setError(resultado.error);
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
        <p className="text-lg font-bold text-emerald-400">{eur.format(total)}</p>
      </div>

      <Elements
        stripe={stripePromise}
        options={{ clientSecret, appearance: { theme: 'night', labels: 'floating' } }}
      >
        <FormularioPago propuestaId={propuestaId} total={total} onPagado={onPagado} />
      </Elements>

      <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1">
        <Lock size={11} /> Pago procesado por Stripe. La tarjeta se introduce una sola vez.
      </p>
    </div>
  );
}
