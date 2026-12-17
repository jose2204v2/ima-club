'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { createAdminClient } from '@/utils/supabase-admin';
import type { Json } from '@/utils/database.types';
import { limitar, obtenerIp } from '@/utils/rate-limit';
import {
  FRANJAS_PREFERIDAS_VALORES,
  dividirNombreCompleto,
  renderizarPlantillaBienvenida,
} from '@/utils/leads';
import { PROVENIENCIAS_VALORES } from '@/utils/proveniencia';
import { esTelefonoInternacionalValido, limpiarTelefono } from '@/utils/telefonos';
import { enviarBienvenidaLead } from '@/utils/emails';
import { enviarWhatsAppCloudApi } from '@/utils/meta-whatsapp';

/**
 * Formulario público de captación de leads por agencia (v3 §5.2 paso 1).
 *
 * - No hay políticas `anon` en RLS (v3 §3.3): todo pasa por este Server Action
 *   con la **service role**, validando que el UUID pertenece a una empresa de
 *   tipo `agencia` antes de escribir nada.
 * - Solo escribe lo que el cliente potencial ha rellenado: un `leads` con
 *   `agencia_id` explícito y una `notificaciones` interna por cada miembro
 *   activo de la agencia (la RLS de `notificaciones` solo permite insertar para
 *   uno mismo, por eso se usa el cliente admin).
 * - Anti-spam: ventana fija por IP y por agencia (`utils/rate-limit.ts`) y un
 *   campo trampa que los bots rellenan y las personas no ven.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Agencia no válida'
  );

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD');

const emailSchema = z
  .string()
  .trim()
  .max(160, 'El email es demasiado largo')
  .refine(
    (valor) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor),
    'El email no tiene un formato válido'
  );

const telefonoSchema = z
  .string()
  .trim()
  .min(7, 'Necesitamos un teléfono o WhatsApp de contacto con prefijo internacional')
  .max(40, 'El teléfono es demasiado largo')
  .refine(
    esTelefonoInternacionalValido,
    'Escribe el teléfono con prefijo internacional (7 a 20 caracteres, p. ej. +34 600 000 000)'
  );

const solicitudSchema = z
  .object({
    agenciaId: uuidSchema,
    nombre: z.string().trim().min(2, 'Dinos tu nombre').max(120, 'El nombre es demasiado largo'),
    email: emailSchema,
    telefono: telefonoSchema,
    fecha: z.union([fechaSchema, z.literal('')]).optional().default(''),
    personas: z.coerce
      .number()
      .int('El número de invitados debe ser entero')
      .min(1, 'Al menos un invitado')
      .max(500, 'Máximo 500 invitados'),
    franja: z.enum(FRANJAS_PREFERIDAS_VALORES, 'Elige una franja horaria'),
    // Presupuesto estimado opcional: se guarda en `leads.budget` (ya existente).
    // Vacío o null → null; si viene informado debe ser positivo.
    presupuesto: z
      .union([
        z.literal(''),
        z.null(),
        z.coerce
          .number()
          .positive('El presupuesto estimado debe ser mayor que 0')
          .max(10_000_000, 'El presupuesto estimado es demasiado alto'),
      ])
      .optional()
      .default(''),
    notas: z.string().trim().max(2000, 'Las notas son demasiado largas').optional().default(''),
    // Bloque 3: ¿cómo nos conociste? y quién te ha referido.
    proveniencia: z
      .enum(PROVENIENCIAS_VALORES, 'Elige cómo nos conociste')
      .optional()
      .default('Web / Buscador'),
    provenienciaDetalle: z
      .string()
      .trim()
      .max(180, 'El detalle es demasiado largo')
      .optional()
      .default(''),
    referidoPor: z
      .string()
      .trim()
      .max(120, 'El nombre de quien te refiere es demasiado largo')
      .optional()
      .default(''),
    // RGPD/LOPDGDD (Fase 15): consentimiento obligatorio y auditable.
    consentimientoRgpd: z.literal(true, 'Debes aceptar la política de privacidad para enviar la solicitud'),
    // Campo trampa: invisible para las personas, los bots lo rellenan.
    trampa: z.string().max(0).optional().default(''),
  })
  .refine(
    (datos) => datos.proveniencia !== 'Otro' || datos.provenienciaDetalle.trim().length > 0,
    {
      message: 'Cuéntanos cómo nos conociste',
      path: ['provenienciaDetalle'],
    }
  );

export type SolicitudLeadResultado =
  | { ok: true; mensaje: string }
  | { ok: false; error: string };

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/**
 * Traza una automatización en `public.automatizaciones_log` (v3 §11).
 *
 * Nunca rompe la captación: si el log falla se escribe en consola y el lead
 * sigue guardado. El índice único `(tipo_evento, entidad_id)` impide duplicar
 * la misma traza para el mismo lead.
 */
async function registrarAutomatizacion(
  admin: ReturnType<typeof createAdminClient>,
  datos: {
    tipoEvento: 'bienvenida_lead_email' | 'bienvenida_lead_whatsapp';
    leadId: string;
    estado: 'ejecutado' | 'error';
    destinatario: string | null;
    detalle: Json;
  }
): Promise<void> {
  const { error } = await admin.from('automatizaciones_log').insert({
    tipo_evento: datos.tipoEvento,
    entidad_tipo: 'lead',
    entidad_id: datos.leadId,
    destinatario_email: datos.destinatario,
    estado: datos.estado,
    detalle: datos.detalle,
  });

  if (error && error.code !== '23505') {
    console.error(`automatizaciones_log ${datos.tipoEvento}:`, error.message);
  }
}

export async function enviarSolicitudLead(
  input: z.input<typeof solicitudSchema>
): Promise<SolicitudLeadResultado> {
  const parsed = solicitudSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const {
    agenciaId,
    nombre,
    email,
    telefono,
    fecha,
    personas,
    franja,
    presupuesto,
    notas,
    proveniencia,
    provenienciaDetalle,
    referidoPor,
    trampa,
  } = parsed.data;

  // El detalle libre solo tiene sentido con el canal «Otro».
  const detalleProveniencia =
    proveniencia === 'Otro' ? provenienciaDetalle.trim() : '';
  const referido = referidoPor.trim();

  // Se guarda siempre en formato internacional `+<prefijo><dígitos>`.
  const telefonoLimpio = limpiarTelefono(telefono);

  // Presupuesto estimado (opcional): vacío → null.
  const presupuestoEstimado =
    presupuesto === '' || presupuesto === null ? null : Number(presupuesto);

  // Bot: respondemos como si se hubiera enviado para no dar pistas.
  if (trampa) {
    return {
      ok: true,
      mensaje: 'Hemos recibido tu solicitud. La agencia te contactará en breve.',
    };
  }

  // Anti-spam (v3 §3.3): el formulario es público y no requiere sesión.
  const ip = obtenerIp(await headers());
  const limiteIp = limitar(`captacion:lead:ip:${ip}`, 5, 10 * 60_000);
  if (!limiteIp.permitido) {
    return {
      ok: false,
      error:
        'Has enviado varias solicitudes seguidas. Espera unos minutos o escríbenos por WhatsApp.',
    };
  }

  const limiteAgencia = limitar(`captacion:lead:agencia:${agenciaId}`, 120, 60 * 60_000);
  if (!limiteAgencia.permitido) {
    return {
      ok: false,
      error: 'Esta agencia ha recibido muchas solicitudes en la última hora. Inténtalo más tarde.',
    };
  }

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return { ok: false, error: 'El formulario no está disponible en este momento.' };
  }

  const { data: empresa, error: empresaError } = await admin
    .from('empresas')
    .select(
      'id, nombre, tipos, whatsapp_comercial, plantilla_bienvenida_lead, meta_phone_number_id, meta_whatsapp_token, meta_template_bienvenida'
    )
    .eq('id', agenciaId)
    .maybeSingle();

  if (empresaError || !empresa) {
    return { ok: false, error: 'No encontramos esta agencia.' };
  }

  const tipos = (empresa.tipos ?? []) as string[];
  if (!tipos.includes('agencia')) {
    return { ok: false, error: 'Esta empresa no recibe solicitudes de charter.' };
  }

  const { nombre: pila, apellidos } = dividirNombreCompleto(nombre);

  const { data: lead, error: leadError } = await admin
    .from('leads')
    .insert({
      agencia_id: agenciaId,
      first_name: pila,
      last_name: apellidos || null,
      email,
      phone: telefonoLimpio,
      source: 'formulario_web',
      status: 'nuevo',
      personas: String(personas),
      fecha: fecha || null,
      duracion: franja,
      budget: presupuestoEstimado,
      notes: notas || null,
      proveniencia,
      proveniencia_detalle: detalleProveniencia === '' ? null : detalleProveniencia,
      referido_por: referido === '' ? null : referido,
      consentimiento_rgpd: true,
      consentimiento_rgpd_at: new Date().toISOString(),
    })
    .select('id')
    .single();

  if (leadError || !lead) {
    return { ok: false, error: 'No se pudo registrar tu solicitud. Inténtalo de nuevo.' };
  }

  // Aviso interno a los miembros activos de la agencia (v3 §11).
  const { data: miembros } = await admin
    .from('membresias')
    .select('usuario_id')
    .eq('empresa_id', agenciaId)
    .eq('activo', true);

  if (miembros && miembros.length > 0) {
    const resumen = [
      `Nuevo lead desde el formulario web: ${nombre}`,
      `${personas} pax`,
      franja,
      fecha ? `para el ${fecha}` : 'sin fecha cerrada',
      presupuestoEstimado !== null ? `presupuesto estimado: ${presupuestoEstimado} €` : null,
      telefonoLimpio,
      `origen: ${proveniencia}${detalleProveniencia ? ` (${detalleProveniencia})` : ''}`,
      referido ? `referido por ${referido}` : null,
    ]
      .filter(Boolean)
      .join(' · ');

    const { error: avisoError } = await admin.from('notificaciones').insert(
      miembros.map((miembro) => ({
        usuario_id: miembro.usuario_id,
        type: 'nuevo_lead',
        content: resumen,
      }))
    );

    if (avisoError) {
      // El lead ya está guardado: la campana es secundaria, no rompemos la captación.
      console.error('notificaciones nuevo lead:', avisoError.message);
    }
  }

  // Bienvenida instantánea (Bloque 3): email de agradecimiento por Resend y
  // mensaje de WhatsApp por la Cloud API de Meta, **en paralelo**. Con
  // `Promise.allSettled` un proveedor caído (o sin credenciales) nunca bloquea
  // ni rompe el alta del lead; cada resultado se audita en
  // `automatizaciones_log` (`bienvenida_lead_email` / `bienvenida_lead_whatsapp`).
  const textoBienvenida = renderizarPlantillaBienvenida(empresa.plantilla_bienvenida_lead, {
    nombre: pila,
    barco: null,
    fecha: fecha || null,
    agencia: empresa.nombre,
  });

  const plantillaMeta = empresa.meta_template_bienvenida?.trim() || '';

  const [emailSettled, whatsappSettled] = await Promise.allSettled([
    enviarBienvenidaLead({
      leadId: lead.id,
      agenciaId,
      nombre: pila,
      email,
      telefono: telefonoLimpio,
      personas,
      fecha: fecha || null,
      franja,
      proveniencia,
      provenienciaDetalle: detalleProveniencia || null,
      referidoPor: referido || null,
    }),
    enviarWhatsAppCloudApi(
      {
        telefono: telefonoLimpio,
        texto: textoBienvenida,
        plantilla: plantillaMeta
          ? { nombre: plantillaMeta, idioma: 'es', parametros: [pila] }
          : null,
      },
      {
        meta_phone_number_id: empresa.meta_phone_number_id,
        meta_whatsapp_token: empresa.meta_whatsapp_token,
      }
    ),
  ]);

  const emailResultado =
    emailSettled.status === 'fulfilled'
      ? emailSettled.value
      : { enviado: false, motivo: String(emailSettled.reason), id: null, destinatario: email };
  const whatsappResultado =
    whatsappSettled.status === 'fulfilled'
      ? whatsappSettled.value
      : {
          enviado: false,
          motivo: String(whatsappSettled.reason),
          id: null,
          destinatario: telefonoLimpio,
        };

  await Promise.all([
    registrarAutomatizacion(admin, {
      tipoEvento: 'bienvenida_lead_email',
      leadId: lead.id,
      estado: emailResultado.enviado ? 'ejecutado' : 'error',
      destinatario: emailResultado.destinatario ?? email,
      detalle: {
        lead_id: lead.id,
        agencia_id: agenciaId,
        origen: 'inquire/enviarSolicitudLead',
        proveedor: 'resend',
        email_id: emailResultado.id ?? null,
        motivo: emailResultado.motivo ?? null,
      } as unknown as Json,
    }),
    registrarAutomatizacion(admin, {
      tipoEvento: 'bienvenida_lead_whatsapp',
      leadId: lead.id,
      estado: whatsappResultado.enviado ? 'ejecutado' : 'error',
      destinatario: whatsappResultado.destinatario ?? telefonoLimpio,
      detalle: {
        lead_id: lead.id,
        agencia_id: agenciaId,
        origen: 'inquire/enviarSolicitudLead',
        proveedor: 'meta_whatsapp_cloud',
        tipo_mensaje: plantillaMeta ? 'plantilla' : 'texto',
        plantilla: plantillaMeta || null,
        wamid: whatsappResultado.id ?? null,
        motivo: whatsappResultado.motivo ?? null,
      } as unknown as Json,
    }),
  ]);

  revalidatePath('/dashboard/leads');

  return {
    ok: true,
    mensaje: `¡Gracias, ${pila}! Hemos enviado tu solicitud a ${empresa.nombre}. Te contactarán muy pronto.`,
  };
}
