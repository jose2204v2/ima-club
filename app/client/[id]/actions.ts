'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { createAdminClient } from '@/utils/supabase-admin';
import { getStripe } from '@/utils/stripe';
import { limitar, obtenerIp } from '@/utils/rate-limit';
import type { PortalMensaje } from './types';

/**
 * Server Actions del portal público del cliente.
 *
 * No hay políticas `anon` en RLS (v3 §3.3): estas acciones corren en el servidor
 * con la service role key y validan el UUID de la propuesta. Solo permiten dos
 * operaciones acotadas: enviar un mensaje y preparar el pago de la propuesta.
 *
 * La propuesta **no se acepta aquí**: se acepta únicamente en
 * `public.confirmar_pago_propuesta`, que se llama desde `/api/stripe/cobrar`
 * cuando Stripe ya ha cobrado todos los cargos (v3 §5.1–§5.2 y §6.2).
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

const propuestaIdInputSchema = z.object({
  propuestaId: propuestaIdSchema,
});

export type EnviarMensajeResultado =
  | { ok: true; mensaje: PortalMensaje }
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

  // Anti-spam: el chat del portal es público (solo UUID) y no tenía límite.
  const ip = obtenerIp(await headers());
  const limiteIp = limitar(`portal:mensaje:ip:${ip}`, 20, 5 * 60_000);
  if (!limiteIp.permitido) {
    return {
      ok: false,
      error: 'Has enviado demasiados mensajes seguidos. Espera unos minutos.',
    };
  }

  const limitePropuesta = limitar(`portal:mensaje:propuesta:${propuestaId}`, 30, 5 * 60_000);
  if (!limitePropuesta.permitido) {
    return {
      ok: false,
      error: 'Esta conversación ha recibido demasiados mensajes. Inténtalo más tarde.',
    };
  }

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

export type SetupIntentResultado =
  | { ok: true; clientSecret: string; publishableKey: string }
  | { ok: false; error: string };

/**
 * Crea un SetupIntent en la cuenta plataforma para que el cliente introduzca
 * la tarjeta **una sola vez** (v3 §6.2). El PaymentMethod resultante se clona
 * luego a cada cuenta conectada en `/api/stripe/cobrar`, que es quien cobra y
 * quien convierte la propuesta en reserva confirmada.
 *
 * No crea nada en la base de datos: solo valida que la propuesta siga cobrable
 * (TBC vigente, §5.2) para no pedir la tarjeta cuando la franja ya se ha
 * liberado.
 */
export async function crearSetupIntentPago(input: {
  propuestaId: string;
}): Promise<SetupIntentResultado> {
  const parsed = propuestaIdInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const admin = adminSeguro();
  if (!admin) return { ok: false, error: 'El portal no está configurado en el servidor.' };

  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  if (!publishableKey) {
    return { ok: false, error: 'Falta NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY en el entorno.' };
  }

  const { propuestaId } = parsed.data;

  // Anti-enumeración: crear SetupIntent es público y no debe servir para sondear
  // propuestas ni para generar intentos en masa (deuda §6.6).
  const ip = obtenerIp(await headers());
  const limiteIp = limitar(`portal:setup:ip:${ip}`, 10, 10 * 60_000);
  if (!limiteIp.permitido) {
    return {
      ok: false,
      error: 'Demasiados intentos de pago desde esta conexión. Espera unos minutos.',
    };
  }

  const limitePropuesta = limitar(`portal:setup:propuesta:${propuestaId}`, 10, 10 * 60_000);
  if (!limitePropuesta.permitido) {
    return {
      ok: false,
      error: 'Se han preparado demasiados pagos para esta propuesta. Contacta con tu agencia.',
    };
  }

  const { data: propuesta } = await admin
    .from('propuestas')
    .select('id, status, barco_id, fecha, clave_franja')
    .eq('id', propuestaId)
    .maybeSingle();

  if (!propuesta) return { ok: false, error: 'Propuesta no encontrada.' };
  if (propuesta.status === 'rechazada' || propuesta.status === 'expirada') {
    return { ok: false, error: 'Esta propuesta ya no se puede pagar.' };
  }

  const { data: reserva } = await admin
    .from('reservas')
    .select('id, status')
    .eq('proposal_id', propuestaId)
    .maybeSingle();

  if (
    reserva?.status &&
    ['confirmada', 'en_curso', 'completada', 'pagada'].includes(reserva.status)
  ) {
    return { ok: false, error: 'La reserva ya está pagada y confirmada.' };
  }

  // v3 §5.1–§5.2: sin TBC vigente no hay nada que pagar; el cliente no puede
  // quedarse con una franja que el armador ya ha liberado.
  if (propuesta.barco_id) {
    const { data: disponibilidad } = await admin
      .from('disponibilidad')
      .select('estado, expires_at')
      .eq('barco_id', propuesta.barco_id)
      .eq('fecha', propuesta.fecha)
      .eq('clave_franja', propuesta.clave_franja)
      .maybeSingle();

    const expiraEl = disponibilidad?.expires_at ? new Date(disponibilidad.expires_at) : null;
    const tbcVigente =
      (disponibilidad?.estado === 'tbc' && expiraEl !== null && expiraEl.getTime() > Date.now()) ||
      (disponibilidad?.estado === 'reservado' && Boolean(reserva));

    if (!tbcVigente) {
      return {
        ok: false,
        error:
          'La retención de la franja ha caducado. No se ha realizado ningún cargo: pide una nueva propuesta a tu agencia.',
      };
    }
  }

  try {
    const stripe = getStripe();
    // Solo tarjeta: el PaymentMethod se clona después en cada cuenta conectada
    // para hacer *direct charges*. Si se dejan abiertos todos los métodos,
    // Stripe ofrece Apple Pay / Bancontact / iDEAL, que fallan en dominios sin
    // registrar en Apple Pay o que no se pueden clonar entre cuentas, y el
    // formulario no llega a `/api/stripe/cobrar`.
    //
    // En la versión de API actual (`stripe@23`) `allowed_payment_method_types`
    // y `automatic_payment_methods` son **excluyentes**: Stripe rechaza la
    // petición que envía ambos ("You may only specify one of these parameters").
    // Se usa solo `allowed_payment_method_types: ['card']`.
    const setupIntent = await stripe.setupIntents.create({
      allowed_payment_method_types: ['card'],
      usage: 'off_session',
      metadata: {
        propuesta_id: propuestaId,
        ...(reserva ? { reserva_id: reserva.id } : {}),
      },
    });

    if (!setupIntent.client_secret) {
      return { ok: false, error: 'Stripe no devolvió el client_secret del SetupIntent.' };
    }

    return { ok: true, clientSecret: setupIntent.client_secret, publishableKey };
  } catch (error) {
    // Fase 8: el detalle de Stripe se queda en los logs; al cliente del portal
    // solo se le da un mensaje neutro (nunca ids, request_id ni configuración).
    console.error('Portal · crearSetupIntentPago:', error instanceof Error ? error.message : error);
    return {
      ok: false,
      error: 'No se pudo preparar el pago en este momento. Inténtalo de nuevo en unos minutos.',
    };
  }
}
