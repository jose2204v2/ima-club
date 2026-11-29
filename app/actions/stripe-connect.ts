'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/utils/server';
import { getStripe, stripeConfigurado } from '@/utils/stripe';

/**
 * Onboarding de Stripe Connect (Express, modo test) para la empresa activa.
 * Guarda `empresas.stripe_account_id` y permite comprobar `charges_enabled`.
 */

type EmpresaStripe = {
  id: string;
  nombre: string;
  tipos: string[] | null;
  stripe_account_id: string | null;
};

export type ConectarStripeResultado =
  | { ok: true; url: string }
  | { ok: false; error: string };

export type EstadoStripe = {
  configurado: boolean;
  empresa: string;
  cuenta: string | null;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  requisitos: string[];
};

export type EstadoStripeResultado =
  | { ok: true; data: EstadoStripe }
  | { ok: false; error: string };

function mensajeError(error: unknown): string {
  return error instanceof Error ? error.message : 'Error desconocido de Stripe.';
}

async function contexto() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { supabase, user: null, empresa: null as EmpresaStripe | null };

  const { data: usuario } = await supabase
    .from('usuarios')
    .select('id')
    .eq('auth_id', user.id)
    .maybeSingle();

  if (!usuario) return { supabase, user, empresa: null as EmpresaStripe | null };

  const { data: membresias } = await supabase
    .from('membresias')
    .select('empresa_id, empresas (id, nombre, tipos, stripe_account_id)')
    .eq('usuario_id', usuario.id)
    .eq('activo', true);

  const empresas = (membresias ?? [])
    .map((m) => m.empresas as unknown as EmpresaStripe | null)
    .filter((e): e is EmpresaStripe => Boolean(e));

  const empresa =
    empresas.find((e) => (e.tipos ?? []).includes('agencia')) ?? empresas[0] ?? null;

  return { supabase, user, empresa };
}

export async function conectarStripe(): Promise<ConectarStripeResultado> {
  const { supabase, user, empresa } = await contexto();

  if (!user) return { ok: false, error: 'Sesión no válida.' };
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  if (!stripeConfigurado()) {
    return { ok: false, error: 'Falta configurar STRIPE_SECRET_KEY en el servidor.' };
  }

  try {
    const stripe = getStripe();
    let accountId = empresa.stripe_account_id;

    if (!accountId) {
      const account = await stripe.accounts.create({
        type: 'express',
        country: 'ES',
        email: user.email ?? undefined,
        business_type: 'company',
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        metadata: { empresa_id: empresa.id, empresa_nombre: empresa.nombre },
      });

      accountId = account.id;

      const { error } = await supabase
        .from('empresas')
        .update({ stripe_account_id: accountId })
        .eq('id', empresa.id);

      if (error) {
        return { ok: false, error: 'No se pudo guardar la cuenta de Stripe: ' + error.message };
      }
    }

    const h = await headers();
    const host = h.get('host') ?? 'localhost:3000';
    const protocol = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
    const origin = h.get('origin') ?? `${protocol}://${host}`;

    const link = await stripe.accountLinks.create({
      account: accountId,
      type: 'account_onboarding',
      refresh_url: `${origin}/dashboard/config?stripe=refresh`,
      return_url: `${origin}/dashboard/config?stripe=return`,
    });

    revalidatePath('/dashboard/config');

    return { ok: true, url: link.url };
  } catch (error) {
    return { ok: false, error: mensajeError(error) };
  }
}

export async function verificarStripe(): Promise<EstadoStripeResultado> {
  const { user, empresa } = await contexto();

  if (!user) return { ok: false, error: 'Sesión no válida.' };
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  if (!stripeConfigurado()) {
    return {
      ok: true,
      data: {
        configurado: false,
        empresa: empresa.nombre,
        cuenta: empresa.stripe_account_id,
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
        requisitos: ['STRIPE_SECRET_KEY', 'NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY'],
      },
    };
  }

  if (!empresa.stripe_account_id) {
    return {
      ok: true,
      data: {
        configurado: true,
        empresa: empresa.nombre,
        cuenta: null,
        charges_enabled: false,
        payouts_enabled: false,
        details_submitted: false,
        requisitos: ['Conectar la cuenta de Stripe de la empresa'],
      },
    };
  }

  try {
    const stripe = getStripe();
    const account = await stripe.accounts.retrieve(empresa.stripe_account_id);

    return {
      ok: true,
      data: {
        configurado: true,
        empresa: empresa.nombre,
        cuenta: account.id,
        charges_enabled: Boolean(account.charges_enabled),
        payouts_enabled: Boolean(account.payouts_enabled),
        details_submitted: Boolean(account.details_submitted),
        requisitos: account.requirements?.currently_due ?? [],
      },
    };
  } catch (error) {
    return { ok: false, error: mensajeError(error) };
  }
}
