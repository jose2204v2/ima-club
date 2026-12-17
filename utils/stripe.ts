import 'server-only';

import Stripe from 'stripe';

/**
 * Cliente de Stripe **solo servidor**.
 *
 * La clave se lee en runtime (no al importar el módulo) para que `next build`
 * no falle cuando aún no existe `STRIPE_SECRET_KEY` en el entorno.
 */
let stripeClient: Stripe | null = null;

export function getStripe(): Stripe {
  if (typeof window !== 'undefined') {
    throw new Error('❌ utils/stripe.ts es solo de servidor: nunca lo importes en un componente cliente.');
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (!secretKey) {
    throw new Error(
      '❌ Falta STRIPE_SECRET_KEY. Añádela solo en el entorno del servidor (Stripe → Developers → API keys).'
    );
  }

  if (!stripeClient) {
    stripeClient = new Stripe(secretKey, {
      maxNetworkRetries: 2,
      appInfo: { name: 'THE TRIBE', version: '0.1.0' },
    });
  }

  return stripeClient;
}

/** Indica si el entorno tiene las claves mínimas para cobrar. */
export function stripeConfigurado(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
}

/**
 * Marca de cuenta del modo **cobro directo** (`config_plataforma.stripe_cobro_directo`,
 * migración 0043): el cargo se hace en la cuenta maestra de la plataforma, sin
 * Stripe Connect, sin `transfer_data` y sin `application_fee_amount`.
 *
 * Nunca se envía a Stripe: cuando una cuenta vale esta marca, las llamadas al
 * SDK omiten la opción `stripeAccount` y el cobro cae en la cuenta de la
 * `STRIPE_SECRET_KEY`. Se guarda en `pagos.stripe_ids.account` para que
 * reembolsos y conciliación distingan un cargo de plataforma de uno Connect.
 */
export const CUENTA_PLATAFORMA = 'plataforma';

/** `true` si la cuenta del cargo es la cuenta maestra (modo cobro directo). */
export function esCuentaPlataforma(cuenta: string | null | undefined): boolean {
  return cuenta === CUENTA_PLATAFORMA;
}
