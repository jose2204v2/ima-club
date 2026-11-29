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
      appInfo: { name: 'Boating Ibiza', version: '0.1.0' },
    });
  }

  return stripeClient;
}

/** Indica si el entorno tiene las claves mínimas para cobrar. */
export function stripeConfigurado(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY);
}
