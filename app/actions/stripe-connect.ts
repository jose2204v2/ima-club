'use server';

import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';
import type Stripe from 'stripe';
import { createClient } from '@/utils/server';
import { getStripe, stripeConfigurado } from '@/utils/stripe';

/**
 * Onboarding de Stripe Connect para la empresa activa (Managed Risk + direct charges).
 *
 * La cuenta se crea con el bloque `controller` moderno (Accounts v1) en lugar de
 * `type: 'express'`: Stripe asume los saldos negativos (`losses.payments`),
 * la cuenta conectada paga las comisiones (`fees.payer`) y conserva el
 * Express Dashboard (`stripe_dashboard.type`). Se guarda `empresas.stripe_account_id`
 * y se comprueba `charges_enabled`.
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

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

const sinBarraFinal = (valor: string) => valor.replace(/\/+$/, '');

/**
 * Origen público para `refresh_url` y `return_url` del onboarding.
 *
 * `NEXT_PUBLIC_SITE_URL` manda si es una URL http(s). Si no existe o no empieza
 * por `http`, se reconstruye desde las cabeceras del proxy
 * (`x-forwarded-proto` + `host`) y se fuerza `https` salvo en local.
 */
function construirOrigen(h: Headers): string {
  const explicito = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicito && /^https?:\/\//i.test(explicito)) return sinBarraFinal(explicito);

  const host =
    h.get('x-forwarded-host')?.split(',')[0]?.trim() ||
    h.get('host')?.trim() ||
    'localhost:3000';
  const proto = h.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const esLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host);
  const protocolo = esLocal ? 'http' : proto === 'http' ? 'http' : 'https';

  return `${protocolo}://${host}`;
}

/** El id guardado apunta a una cuenta que Stripe ya no reconoce. */
function esCuentaInexistente(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: string }).code === 'resource_missing'
  );
}

/**
 * Crea la cuenta conectada con el `controller` moderno (Managed Risk) y guarda
 * su id en `empresas`. Sin `type: 'express'`: Stripe rechaza esa combinación
 * cuando la plataforma no asume los saldos negativos.
 */
async function crearCuentaConectada(
  stripe: Stripe,
  supabase: ClienteSupabase,
  empresa: EmpresaStripe,
  email: string | undefined
): Promise<string> {
  const account = await stripe.accounts.create({
    country: 'ES',
    email,
    business_type: 'company',
    controller: {
      losses: { payments: 'stripe' },
      fees: { payer: 'account' },
      stripe_dashboard: { type: 'express' },
    },
    capabilities: {
      card_payments: { requested: true },
      transfers: { requested: true },
    },
    metadata: { empresa_id: empresa.id, empresa_nombre: empresa.nombre },
  });

  const { error } = await supabase
    .from('empresas')
    .update({ stripe_account_id: account.id })
    .eq('id', empresa.id);

  if (error) {
    throw new Error('No se pudo guardar la cuenta de Stripe: ' + error.message);
  }

  return account.id;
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
    const h = await headers();
    const origen = construirOrigen(h);
    const urls = {
      refresh_url: `${origen}/dashboard/config?stripe=refresh`,
      return_url: `${origen}/dashboard/config?stripe=return`,
    };

    let accountId = empresa.stripe_account_id;
    if (!accountId) {
      accountId = await crearCuentaConectada(stripe, supabase, empresa, user.email ?? undefined);
    }

    let link: Stripe.AccountLink;
    try {
      link = await stripe.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        ...urls,
      });
    } catch (error) {
      if (!esCuentaInexistente(error)) throw error;

      // El id guardado apunta a una cuenta que Stripe ya no reconoce (borrada o
      // creada con otra clave): se limpia en BD y se crea una cuenta nueva.
      await supabase
        .from('empresas')
        .update({ stripe_account_id: null })
        .eq('id', empresa.id);

      accountId = await crearCuentaConectada(stripe, supabase, empresa, user.email ?? undefined);

      link = await stripe.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        ...urls,
      });
    }

    revalidatePath('/dashboard/config');

    return { ok: true, url: link.url };
  } catch (error) {
    return { ok: false, error: mensajeError(error) };
  }
}

export async function verificarStripe(): Promise<EstadoStripeResultado> {
  const { supabase, user, empresa } = await contexto();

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
    if (esCuentaInexistente(error)) {
      // La cuenta guardada ya no existe en Stripe: se limpia para reconectar.
      await supabase
        .from('empresas')
        .update({ stripe_account_id: null })
        .eq('id', empresa.id);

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

    return { ok: false, error: mensajeError(error) };
  }
}
