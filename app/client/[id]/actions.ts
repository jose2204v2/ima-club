'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createAdminClient } from '@/utils/supabase-admin';
import { getStripe } from '@/utils/stripe';
import type { PortalMensaje } from './types';

/**
 * Server Actions del portal público del cliente.
 *
 * No hay políticas `anon` en RLS (v3 §3.3): estas acciones corren en el servidor
 * con la service role key y validan el UUID de la propuesta. Solo permiten dos
 * operaciones acotadas: enviar un mensaje y aceptar la propuesta.
 */

const propuestaIdSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador de propuesta inválido'
  );

const enviarMensajeSchema = z.object({
  propuestaId: propuestaIdSchema,
  contenido: z
    .string()
    .trim()
    .min(1, 'Escribe un mensaje')
    .max(2000, 'El mensaje es demasiado largo (máx. 2000 caracteres)'),
});

const aceptarPropuestaSchema = z.object({
  propuestaId: propuestaIdSchema,
});

export type EnviarMensajeResultado =
  | { ok: true; mensaje: PortalMensaje }
  | { ok: false; error: string };

export type AceptarPropuestaResultado =
  | {
      ok: true;
      reservaId: string;
      total: number;
      pagoInicial: number;
      saldoBarco: number;
      estado: string;
    }
  | { ok: false; error: string };

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

function adminSeguro() {
  try {
    return createAdminClient();
  } catch {
    return null;
  }
}

export async function enviarMensajeCliente(input: {
  propuestaId: string;
  contenido: string;
}): Promise<EnviarMensajeResultado> {
  const parsed = enviarMensajeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const admin = adminSeguro();
  if (!admin) return { ok: false, error: 'El portal no está configurado en el servidor.' };

  const { propuestaId, contenido } = parsed.data;

  const { data: propuesta, error: propuestaError } = await admin
    .from('propuestas')
    .select('id, agencia_id, status, barcos (nombre)')
    .eq('id', propuestaId)
    .maybeSingle();

  if (propuestaError) return { ok: false, error: 'No se pudo leer la propuesta.' };
  if (!propuesta) return { ok: false, error: 'Propuesta no encontrada.' };
  if (propuesta.status === 'rechazada' || propuesta.status === 'expirada') {
    return { ok: false, error: 'Esta propuesta ya no admite mensajes.' };
  }

  const { data: conversacion, error: convError } = await admin
    .from('conversaciones')
    .upsert({ propuesta_id: propuestaId }, { onConflict: 'propuesta_id' })
    .select('id')
    .single();

  if (convError || !conversacion) {
    return { ok: false, error: 'No se pudo abrir la conversación.' };
  }

  const { data: mensaje, error: mensajeError } = await admin
    .from('mensajes')
    .insert({
      conversacion_id: conversacion.id,
      sender_type: 'client',
      content: contenido,
    })
    .select('id, sender_type, content, created_at')
    .single();

  if (mensajeError || !mensaje) {
    return { ok: false, error: 'No se pudo enviar el mensaje.' };
  }

  if (propuesta.agencia_id) {
    const { data: miembros } = await admin
      .from('membresias')
      .select('usuario_id')
      .eq('empresa_id', propuesta.agencia_id)
      .eq('activo', true);

    const barcoNombre =
      (propuesta.barcos as { nombre?: string } | null | undefined)?.nombre ?? 'el charter';

    if (miembros && miembros.length > 0) {
      await admin.from('notificaciones').insert(
        miembros.map((m) => ({
          usuario_id: m.usuario_id,
          type: 'mensaje_cliente',
          content: `Nuevo mensaje del cliente sobre ${barcoNombre}: ${contenido.slice(0, 140)}`,
        }))
      );
    }
  }

  revalidatePath(`/client/${propuestaId}`);
  revalidatePath('/dashboard/proposals');

  return {
    ok: true,
    mensaje: {
      id: mensaje.id,
      remitente: mensaje.sender_type ?? 'client',
      contenido: mensaje.content ?? contenido,
      creadoEl: mensaje.created_at ?? new Date().toISOString(),
    },
  };
}

export async function aceptarPropuesta(input: {
  propuestaId: string;
}): Promise<AceptarPropuestaResultado> {
  const parsed = aceptarPropuestaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const admin = adminSeguro();
  if (!admin) return { ok: false, error: 'El portal no está configurado en el servidor.' };

  const { propuestaId } = parsed.data;

  const { data, error } = await admin.rpc('aceptar_propuesta', {
    p_propuesta_id: propuestaId,
  });

  if (error) return { ok: false, error: error.message };

  const fila = data?.[0];
  if (!fila) return { ok: false, error: 'La aceptación no devolvió la reserva.' };

  revalidatePath(`/client/${propuestaId}`);
  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/reservations');

  return {
    ok: true,
    reservaId: fila.reserva_id,
    total: Number(fila.total),
    pagoInicial: Number(fila.pago_inicial),
    saldoBarco: Number(fila.saldo_barco),
    estado: fila.estado,
  };
}

export type SetupIntentResultado =
  | { ok: true; clientSecret: string; publishableKey: string }
  | { ok: false; error: string };

/**
 * Crea un SetupIntent en la cuenta plataforma para que el cliente introduzca
 * la tarjeta **una sola vez** (v3 §6.2). El PaymentMethod resultante se clona
 * luego a cada cuenta conectada en `/api/stripe/cobrar`.
 */
export async function crearSetupIntentPago(input: {
  propuestaId: string;
}): Promise<SetupIntentResultado> {
  const parsed = aceptarPropuestaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const admin = adminSeguro();
  if (!admin) return { ok: false, error: 'El portal no está configurado en el servidor.' };

  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey) {
    return { ok: false, error: 'Falta NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY en el entorno.' };
  }

  const { data: reserva } = await admin
    .from('reservas')
    .select('id, status')
    .eq('proposal_id', parsed.data.propuestaId)
    .maybeSingle();

  if (!reserva) {
    return { ok: false, error: 'Acepta la propuesta antes de pagar.' };
  }
  if (reserva.status === 'confirmada') {
    return { ok: false, error: 'La reserva ya está pagada y confirmada.' };
  }
  if (reserva.status !== 'pendiente_pago') {
    return { ok: false, error: 'La reserva no está pendiente de pago.' };
  }

  try {
    const stripe = getStripe();
    // Solo tarjeta: el PaymentMethod se clona después en cada cuenta conectada
    // para hacer *direct charges*. Si se dejan abiertos todos los métodos,
    // Stripe ofrece Apple Pay / Bancontact / iDEAL, que fallan en dominios sin
    // registrar en Apple Pay o que no se pueden clonar entre cuentas, y el
    // formulario no llega a `/api/stripe/cobrar`.
    //
    // En la versión de API actual (`stripe@23`) `payment_method_types` ya no
    // existe en el SDK: el filtro equivalente es `allowed_payment_method_types`
    // sobre los métodos dinámicos habilitados en el Dashboard.
    const setupIntent = await stripe.setupIntents.create({
      allowed_payment_method_types: ['card'],
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      usage: 'off_session',
      metadata: {
        propuesta_id: parsed.data.propuestaId,
        reserva_id: reserva.id,
      },
    });

    if (!setupIntent.client_secret) {
      return { ok: false, error: 'Stripe no devolvió el client_secret del SetupIntent.' };
    }

    return { ok: true, clientSecret: setupIntent.client_secret, publishableKey };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'No se pudo preparar el pago.',
    };
  }
}
