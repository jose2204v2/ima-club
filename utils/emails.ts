import 'server-only';

import { Resend } from 'resend';
import { createAdminClient } from '@/utils/supabase-admin';
import { descifrarSecretoSeguro } from '@/utils/crypto';
import { renderizarPlantillaBienvenida } from '@/utils/leads';
import { etiquetaProveniencia } from '@/utils/proveniencia';
import { existeContratoFirmado } from '@/utils/contrato-capitan';

/**
 * Emails transaccionales con Resend y branding de la empresa emisora (v3 §11).
 *
 * - La API key se resuelve **por empresa** (Fase 10): primero
 *   `empresas.resend_api_key` (cifrada AES-256-GCM, descifrada solo en memoria)
 *   y, si la empresa no tiene la suya, `RESEND_API_KEY` del entorno como
 *   respaldo. Sin ninguna de las dos, el envío devuelve `{ enviado: false }`
 *   y **nunca** rompe el build ni el cobro.
 * - El remitente, el logo y el color salen de `empresas` (`resend_from_email`
 *   con prioridad sobre `email_from`, `brand_logo_url`, `brand_color`); el
 *   idioma por defecto del cliente es inglés.
 * - El email de confirmación incluye el **QR de embarque** con un token único
 *   (`reservas.checkin_token`, migración 0012) **solo si el contrato ya está
 *   firmado** (Bloque D, `0038`, gate en servidor): si no, enlaza al portal del
 *   cliente para firmarlo y el token nunca sale en el correo.
 */

export type ResultadoEmail = {
  enviado: boolean;
  motivo?: string;
  id?: string | null;
  /** Email del cliente al que se ha intentado enviar (para `automatizaciones_log`). */
  destinatario?: string | null;
};

/**
 * Indica si el **entorno** puede enviar emails (clave global de plataforma).
 * Cada envío puede además usar la clave propia de la empresa emisora
 * (`resolverResendEmpresa`), así que este helper ya no actúa como puerta
 * única: lo conservan el cron ARM y los diagnósticos.
 */
export function emailsConfigurados(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

/** Origen público para los enlaces del email (Vercel o local). */
export function origenPublico(): string {
  const explicito = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (explicito) return explicito.replace(/\/+$/, '');

  const vercel = process.env.VERCEL_URL?.trim();
  if (vercel) return `https://${vercel.replace(/\/+$/, '')}`;

  return 'http://localhost:3000';
}

/** URL del pase de embarque que se codifica en el QR. */
export function urlCheckin(token: string): string {
  return `${origenPublico()}/checkin/${token}`;
}

/** URL pública del portal del cliente (`/client/[propuestaId]`), para firmar el contrato. */
export function urlPortalCliente(propuestaId: string): string {
  return `${origenPublico()}/client/${propuestaId}`;
}

let clienteResend: Resend | null = null;

function resend(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('❌ Falta RESEND_API_KEY (solo servidor) para enviar emails.');
  }
  if (!clienteResend) clienteResend = new Resend(apiKey);
  return clienteResend;
}

export type ResolucionResend = {
  cliente: Resend | null;
  /** De dónde sale la API key: la empresa, el entorno global o ninguna. */
  origen: 'agencia' | 'entorno' | 'sin_configurar';
  motivo?: string;
};

/**
 * Cliente Resend efectivo para una empresa emisora (Fase 10).
 *
 * Orden de resolución, igual que las credenciales de Meta:
 *   1. `empresa.resend_api_key` (cifrada AES-256-GCM; se descifra solo en
 *      memoria y nunca sale del servidor). Una key guardada pero ilegible
 *      (clave de cifrado rotada) **no** cae en silencio a la global: se
 *      devuelve el motivo para que la agencia vuelva a guardarla.
 *   2. `RESEND_API_KEY` del entorno (respaldo de plataforma).
 */
export function resolverResendEmpresa(
  empresa?: { resend_api_key?: string | null } | null
): ResolucionResend {
  const guardada = empresa?.resend_api_key?.trim() || null;

  if (guardada) {
    const descifrada = descifrarSecretoSeguro(guardada);
    if (descifrada) {
      // Instancia nueva por envío: no se cachea ninguna clave descifrada.
      return { cliente: new Resend(descifrada), origen: 'agencia' };
    }
    return {
      cliente: null,
      origen: 'sin_configurar',
      motivo:
        'La API key de Resend guardada no se pudo descifrar: vuelve a guardarla en Configuración.',
    };
  }

  if (process.env.RESEND_API_KEY) {
    return { cliente: resend(), origen: 'entorno' };
  }

  return {
    cliente: null,
    origen: 'sin_configurar',
    motivo: 'Resend no configurado (ni en la agencia ni en el entorno)',
  };
}

const escapar = (valor: string) =>
  valor
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatearFecha = (fecha: string) => {
  const date = new Date(`${fecha}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? fecha
    : date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatearHora = (hora: string | null) => (hora ? hora.slice(0, 5) : '');

const formatearImporte = (importe: number) =>
  new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'EUR' }).format(importe);

type Branding = {
  nombre: string;
  logo: string | null;
  color: string;
  emailFrom: string | null;
  /** Remitente verificado en Resend por empresa (Fase 10); manda sobre `emailFrom`. */
  resendFromEmail: string | null;
  contactoEmail: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
};

const BRANDING_POR_DEFECTO: Branding = {
  nombre: 'THE TRIBE',
  logo: null,
  color: '#2563eb',
  emailFrom: null,
  resendFromEmail: null,
  contactoEmail: null,
  contactoNombre: null,
  contactoTelefono: null,
};

type EmpresaBranding = {
  nombre: string;
  brand_logo_url: string | null;
  brand_color: string | null;
  email_from: string | null;
  resend_from_email: string | null;
  resend_api_key: string | null;
  cliente_contacto_nombre: string | null;
  cliente_contacto_email: string | null;
  cliente_contacto_telefono: string | null;
} | null;

/** Construye el branding del email desde la empresa emisora (v3 §3.1 y §11). */
function brandingDeEmpresa(empresa: EmpresaBranding): Branding {
  return {
    nombre: empresa?.nombre ?? BRANDING_POR_DEFECTO.nombre,
    logo: empresa?.brand_logo_url ?? null,
    color: empresa?.brand_color ?? BRANDING_POR_DEFECTO.color,
    emailFrom: empresa?.email_from ?? null,
    resendFromEmail: empresa?.resend_from_email ?? null,
    contactoEmail: empresa?.cliente_contacto_email ?? null,
    contactoNombre: empresa?.cliente_contacto_nombre ?? null,
    contactoTelefono: empresa?.cliente_contacto_telefono ?? null,
  };
}

/**
 * Remitente con branding. Fase 10: manda el remitente verificado en Resend
 * de la empresa (`resend_from_email`); si no, el `email_from` genérico y, en
 * último término, el de pruebas de Resend.
 */
function remitenteDe(branding: Branding): string {
  const remitente = branding.resendFromEmail || branding.emailFrom;
  return remitente
    ? `${branding.nombre} <${remitente}>`
    : `${branding.nombre} <onboarding@resend.dev>`;
}

/**
 * Envía al cliente el email de confirmación con su QR de embarque (v3 §11).
 *
 * Idempotente: si `reservas.email_confirmacion_el` ya tiene valor no se reenvía.
 * Nunca lanza: cualquier fallo se devuelve como `{ enviado: false, motivo }` para
 * no romper el cobro ni el webhook.
 */
export async function enviarEmailConfirmacionReserva(reservaId: string): Promise<ResultadoEmail> {
  try {
    const admin = createAdminClient();

    const { data: reserva } = await admin
      .from('reservas')
      .select(
        'id, status, fecha, clave_franja, proposal_id, cliente_id, barco_id, checkin_token, email_confirmacion_el'
      )
      .eq('id', reservaId)
      .maybeSingle();

    if (!reserva) return { enviado: false, motivo: 'Reserva no encontrada' };
    if (reserva.email_confirmacion_el) return { enviado: false, motivo: 'Email ya enviado' };
    if (reserva.status === 'pendiente_pago' || reserva.status === 'cancelada') {
      return { enviado: false, motivo: `La reserva está en estado ${reserva.status}` };
    }

    const { data: propuesta } = reserva.proposal_id
      ? await admin
          .from('propuestas')
          .select('agencia_id, barco_id')
          .eq('id', reserva.proposal_id)
          .maybeSingle()
      : { data: null };

    const barcoId = propuesta?.barco_id ?? reserva.barco_id ?? null;
    const agenciaId = propuesta?.agencia_id ?? null;

    const { data: cliente } = reserva.cliente_id
      ? await admin
          .from('clientes')
          .select('nombre, apellidos, email')
          .eq('id', reserva.cliente_id)
          .maybeSingle()
      : { data: null };

    if (!cliente?.email) {
      return { enviado: false, motivo: 'El cliente no tiene email' };
    }

    const { data: barco } = barcoId
      ? await admin.from('barcos').select('nombre').eq('id', barcoId).maybeSingle()
      : { data: null };

    const { data: empresa } = agenciaId
      ? await admin
          .from('empresas')
          .select(
            'nombre, email_from, resend_from_email, resend_api_key, brand_logo_url, brand_color, cliente_contacto_nombre, cliente_contacto_email, cliente_contacto_telefono'
          )
          .eq('id', agenciaId)
          .maybeSingle()
      : { data: null };

    const { data: franja } = await admin
      .from('franjas_horarias')
      .select('hora_inicio, hora_fin')
      .eq('clave', reserva.clave_franja)
      .order('empresa_id', { nullsFirst: true })
      .limit(1)
      .maybeSingle();

    const branding: Branding = brandingDeEmpresa(empresa ?? null);

    // Gate del QR (Bloque D, `0038`): el token solo sale en el correo si el
    // contrato a nombre del capitán ya está firmado. Si no, se enlaza al
    // portal del cliente para firmar y el pase nunca viaja en el email.
    const contratoFirmado = await existeContratoFirmado(admin, reserva.id);
    const checkinUrl = contratoFirmado ? urlCheckin(reserva.checkin_token) : null;
    const firmaUrl = reserva.proposal_id ? urlPortalCliente(reserva.proposal_id) : null;
    const nombreCliente = [cliente.nombre, cliente.apellidos].filter(Boolean).join(' ');
    const nombreBarco = barco?.nombre ?? 'Your boat';

    const html = plantillaConfirmacion({
      branding,
      clienteNombre: nombreCliente,
      barcoNombre: nombreBarco,
      fecha: reserva.fecha,
      franja: reserva.clave_franja,
      horaInicio: franja?.hora_inicio ?? null,
      horaFin: franja?.hora_fin ?? null,
      checkinUrl,
      firmaUrl,
    });

    const remitente = remitenteDe(branding);
    // Fase 10: cliente Resend por empresa (clave propia o respaldo global).
    const resolucion = resolverResendEmpresa(empresa ?? null);
    if (!resolucion.cliente) {
      return { enviado: false, motivo: resolucion.motivo, destinatario: cliente.email };
    }

    const { data, error } = await resolucion.cliente.emails.send({
      from: remitente,
      to: cliente.email,
      subject: `Booking confirmed · ${nombreBarco} · ${formatearFecha(reserva.fecha)}`,
      html,
      text: `Your booking is confirmed.\n\nBoat: ${nombreBarco}\nDate: ${formatearFecha(
        reserva.fecha
      )}\nTime: ${reserva.clave_franja}\n${
        checkinUrl
          ? `\nBoarding pass: ${checkinUrl}\n`
          : firmaUrl
            ? `\nNext step: sign your captain contract to unlock your boarding pass: ${firmaUrl}\n`
            : ''
      }\nSee you on board!`,
    });

    if (error) return { enviado: false, motivo: error.message, destinatario: cliente.email };

    await admin
      .from('reservas')
      .update({ email_confirmacion_el: new Date().toISOString() })
      .eq('id', reservaId)
      .is('email_confirmacion_el', null);

    return { enviado: true, id: data?.id ?? null, destinatario: cliente.email };
  } catch (error) {
    return {
      enviado: false,
      motivo: error instanceof Error ? error.message : 'Error desconocido al enviar el email',
    };
  }
}

/** Datos del alta de un lead para la bienvenida inmediata (Bloque 3). */
export type DatosBienvenidaLead = {
  leadId: string;
  agenciaId: string;
  nombre: string;
  email: string;
  telefono?: string | null;
  personas?: number | null;
  fecha?: string | null;
  franja?: string | null;
  proveniencia?: string | null;
  provenienciaDetalle?: string | null;
  referidoPor?: string | null;
};

/**
 * Email de agradecimiento inmediato al lead recién captado (Bloque 3).
 *
 * Se dispara en paralelo con el WhatsApp de bienvenida desde
 * `enviarSolicitudLead` y usa `empresas.plantilla_bienvenida_lead` (la misma que
 * la agencia edita en `/dashboard/config`) o una plantilla elegante por defecto.
 * Idempotente por `idempotencyKey` y nunca lanza: sin `RESEND_API_KEY` devuelve
 * `{ enviado: false, motivo }` y el alta del lead sigue su curso.
 */
export async function enviarBienvenidaLead(datos: DatosBienvenidaLead): Promise<ResultadoEmail> {
  const destinatario = (datos.email ?? '').trim();
  if (!destinatario) {
    return { enviado: false, motivo: 'El lead no tiene email' };
  }

  try {
    const admin = createAdminClient();

    const { data: empresa } = await admin
      .from('empresas')
      .select(
        'nombre, email_from, resend_from_email, resend_api_key, brand_logo_url, brand_color, cliente_contacto_nombre, cliente_contacto_email, cliente_contacto_telefono, whatsapp_comercial, plantilla_bienvenida_lead'
      )
      .eq('id', datos.agenciaId)
      .maybeSingle();

    const branding = brandingDeEmpresa(empresa ?? null);
    const nombreAgente = empresa?.cliente_contacto_nombre ?? null;

    const mensaje = renderizarPlantillaBienvenida(empresa?.plantilla_bienvenida_lead, {
      nombre: datos.nombre,
      barco: null,
      fecha: datos.fecha ? formatearFecha(datos.fecha) : null,
      agencia: empresa?.nombre ?? branding.nombre,
    });

    const html = plantillaBienvenidaLead({
      branding,
      nombre: datos.nombre,
      mensaje,
      fecha: datos.fecha,
      franja: datos.franja,
      personas: datos.personas,
      proveniencia: datos.proveniencia,
      provenienciaDetalle: datos.provenienciaDetalle,
      referidoPor: datos.referidoPor,
      whatsapp: empresa?.whatsapp_comercial ?? null,
      agente: nombreAgente,
    });

    const texto = [
      mensaje,
      '',
      datos.fecha ? `Fecha deseada: ${formatearFecha(datos.fecha)}` : null,
      datos.franja ? `Franja preferida: ${datos.franja}` : null,
      datos.personas ? `Invitados: ${datos.personas}` : null,
      '',
      `Nos vemos en Ibiza. ${branding.nombre}`,
    ]
      .filter((linea) => linea !== null)
      .join('\n');

    // Fase 10: cliente Resend por empresa (clave propia o respaldo global).
    const resolucion = resolverResendEmpresa(empresa ?? null);
    if (!resolucion.cliente) {
      return { enviado: false, motivo: resolucion.motivo, destinatario };
    }

    const { data, error } = await resolucion.cliente.emails.send(
      {
        from: remitenteDe(branding),
        to: destinatario,
        subject: `Gracias por tu solicitud · ${branding.nombre}`,
        html,
        text: texto,
      },
      { idempotencyKey: `bienvenida-lead/${datos.leadId}` }
    );

    if (error) return { enviado: false, motivo: error.message, destinatario };

    return { enviado: true, id: data?.id ?? null, destinatario };
  } catch (error) {
    return {
      enviado: false,
      motivo:
        error instanceof Error ? error.message : 'Error desconocido al enviar la bienvenida',
      destinatario,
    };
  }
}

type DatosConfirmacion = {
  branding: Branding;
  clienteNombre: string;
  barcoNombre: string;
  fecha: string;
  franja: string;
  horaInicio: string | null;
  horaFin: string | null;
  /** QR real solo si el contrato está firmado (Bloque D, `0038`); si no, `null`. */
  checkinUrl: string | null;
  /** Enlace al portal para firmar cuando aún no hay contrato (gate del QR). */
  firmaUrl: string | null;
};

/** Datos comunes de una reserva para los emails de automatización ARM. */
type ContextoReservaArm = {
  reservaId: string;
  estado: string;
  fecha: string;
  claveFranja: string;
  horaInicio: string | null;
  horaFin: string | null;
  puerto: string | null;
  barcoNombre: string;
  clienteNombre: string;
  clienteEmail: string;
  branding: Branding;
  /** API key Resend de la empresa emisora (cifrada); se descifra solo al enviar. */
  resendApiKey: string | null;
  /** QR real solo si el contrato está firmado (Bloque D, `0038`); si no, `null`. */
  checkinUrl: string | null;
  /** Enlace al portal para firmar cuando aún no hay contrato (gate del QR). */
  firmaUrl: string | null;
  /** ¿Contrato electrónico firmado? Decide si el recordatorio lleva el QR. */
  contratoFirmado: boolean;
  saldoPendiente: number;
  propuestaId: string | null;
};

/**
 * Carga con service role todo lo necesario para los emails ARM 24 h.
 * Devuelve `motivo` cuando no se puede enviar (sin reserva, sin email…).
 */
async function cargarContextoReservaArm(
  reservaId: string
): Promise<{ contexto?: ContextoReservaArm; motivo?: string }> {
  const admin = createAdminClient();

  const { data: reserva } = await admin
    .from('reservas')
    .select(
      'id, status, fecha, clave_franja, proposal_id, cliente_id, barco_id, checkin_token, total_price'
    )
    .eq('id', reservaId)
    .maybeSingle();

  if (!reserva) return { motivo: 'Reserva no encontrada' };

  const { data: propuesta } = reserva.proposal_id
    ? await admin
        .from('propuestas')
        .select('agencia_id, barco_id')
        .eq('id', reserva.proposal_id)
        .maybeSingle()
    : { data: null };

  const barcoId = propuesta?.barco_id ?? reserva.barco_id ?? null;
  const agenciaId = propuesta?.agencia_id ?? null;

  const { data: barco } = barcoId
    ? await admin.from('barcos').select('nombre, empresa_id').eq('id', barcoId).maybeSingle()
    : { data: null };

  const empresaBrandingId = agenciaId ?? barco?.empresa_id ?? null;

  const { data: empresa } = empresaBrandingId
    ? await admin
        .from('empresas')
        .select(
          'nombre, email_from, resend_from_email, resend_api_key, brand_logo_url, brand_color, cliente_contacto_nombre, cliente_contacto_email, cliente_contacto_telefono'
        )
        .eq('id', empresaBrandingId)
        .maybeSingle()
    : { data: null };

  const { data: cliente } = reserva.cliente_id
    ? await admin
        .from('clientes')
        .select('nombre, apellidos, email')
        .eq('id', reserva.cliente_id)
        .maybeSingle()
    : { data: null };

  if (!cliente?.email) return { motivo: 'El cliente no tiene email' };

  const { data: franja } = await admin
    .from('franjas_horarias')
    .select('hora_inicio, hora_fin, puerto')
    .eq('clave', reserva.clave_franja)
    .order('empresa_id', { nullsFirst: true })
    .limit(1)
    .maybeSingle();

  const { data: pagos } = await admin
    .from('pagos')
    .select('amount')
    .eq('reserva_id', reserva.id)
    .eq('status', 'completado');

  const pagado = (pagos ?? []).reduce((total, pago) => total + Number(pago.amount ?? 0), 0);
  const saldoPendiente = Math.max(Number(reserva.total_price ?? 0) - pagado, 0);

  // Gate del QR (Bloque D, `0038`): sin contrato firmado el token ni se carga.
  const contratoFirmado = await existeContratoFirmado(admin, reserva.id);

  return {
    contexto: {
      reservaId: reserva.id,
      estado: reserva.status ?? '',
      fecha: reserva.fecha,
      claveFranja: reserva.clave_franja,
      horaInicio: franja?.hora_inicio ?? null,
      horaFin: franja?.hora_fin ?? null,
      puerto: franja?.puerto ?? null,
      barcoNombre: barco?.nombre ?? 'Your boat',
      clienteNombre: [cliente.nombre, cliente.apellidos].filter(Boolean).join(' '),
      clienteEmail: cliente.email,
      branding: brandingDeEmpresa(empresa ?? null),
      resendApiKey: empresa?.resend_api_key ?? null,
      checkinUrl: contratoFirmado ? urlCheckin(reserva.checkin_token) : null,
      firmaUrl: reserva.proposal_id ? urlPortalCliente(reserva.proposal_id) : null,
      contratoFirmado,
      saldoPendiente,
      propuestaId: reserva.proposal_id ?? null,
    },
  };
}

/**
 * Recordatorio 24 h antes del charter (v3 §11): puerto, horario, saldo pendiente
 * a abonar en puerto y el pase QR de embarque.
 */
export async function enviarRecordatorioPreCharter24h(reservaId: string): Promise<ResultadoEmail> {
  try {
    const { contexto, motivo } = await cargarContextoReservaArm(reservaId);
    if (!contexto) return { enviado: false, motivo };

    if (contexto.estado !== 'confirmada') {
      return {
        enviado: false,
        motivo: `La reserva está en estado ${contexto.estado || 'desconocido'}`,
        destinatario: contexto.clienteEmail,
      };
    }

    const html = plantillaRecordatorio(contexto);
    // Fase 10: cliente Resend por empresa (clave propia o respaldo global).
    const resolucion = resolverResendEmpresa({ resend_api_key: contexto.resendApiKey });
    if (!resolucion.cliente) {
      return { enviado: false, motivo: resolucion.motivo, destinatario: contexto.clienteEmail };
    }

    const { data, error } = await resolucion.cliente.emails.send({
      from: remitenteDe(contexto.branding),
      to: contexto.clienteEmail,
      subject: `Your charter is tomorrow · ${contexto.barcoNombre} · ${formatearFecha(
        contexto.fecha
      )}`,
      html,
      text: `Your charter is tomorrow.\n\nBoat: ${contexto.barcoNombre}\nDate: ${formatearFecha(
        contexto.fecha
      )}\nTime: ${contexto.claveFranja}\nPort: ${contexto.puerto ?? 'See you at the port'}\n${
        contexto.saldoPendiente > 0
          ? `Balance to pay on board: ${formatearImporte(contexto.saldoPendiente)}\n`
          : ''
      }${
        contexto.checkinUrl
          ? `\nBoarding pass: ${contexto.checkinUrl}\n`
          : contexto.firmaUrl
            ? `\nAction needed: sign your captain contract today to unlock your boarding pass: ${contexto.firmaUrl}\n`
            : ''
      }\nSee you on board!`,
    }, { idempotencyKey: `recordatorio-pre-charter/${reservaId}` });

    if (error) {
      return {
        enviado: false,
        motivo: error.message,
        destinatario: contexto.clienteEmail,
      };
    }

    return { enviado: true, id: data?.id ?? null, destinatario: contexto.clienteEmail };
  } catch (error) {
    return {
      enviado: false,
      motivo: error instanceof Error ? error.message : 'Error desconocido al enviar el recordatorio',
    };
  }
}

/**
 * Pre-embarque T-48h (Brief v1.0): dos días antes de la salida se envía al
 * cliente el enlace para firmar el contrato y la lista de pasajeros del portal.
 * Si a T-24h sigue incompleto, el cron dispara `enviarAlertaInternaPreEmbarque`.
 */
export async function enviarPreEmbarque48h(reservaId: string): Promise<ResultadoEmail> {
  try {
    const { contexto, motivo } = await cargarContextoReservaArm(reservaId);
    if (!contexto) return { enviado: false, motivo };

    if (contexto.estado !== 'confirmada') {
      return {
        enviado: false,
        motivo: `La reserva está en estado ${contexto.estado || 'desconocido'}`,
        destinatario: contexto.clienteEmail,
      };
    }

    const resolucion = resolverResendEmpresa({ resend_api_key: contexto.resendApiKey });
    if (!resolucion.cliente) {
      return { enviado: false, motivo: resolucion.motivo, destinatario: contexto.clienteEmail };
    }

    const { data, error } = await resolucion.cliente.emails.send(
      {
        from: remitenteDe(contexto.branding),
        to: contexto.clienteEmail,
        subject: `Your charter is in 2 days · ${contexto.barcoNombre} · ${formatearFecha(
          contexto.fecha
        )}`,
        html: plantillaPreEmbarque48h(contexto),
        text: `Your charter is in 2 days.\n\nBoat: ${contexto.barcoNombre}\nDate: ${formatearFecha(
          contexto.fecha
        )}\nTime: ${contexto.claveFranja}\nPort: ${contexto.puerto ?? 'See you at the port'}\n${
          contexto.firmaUrl
            ? `\nSign your contract and complete the passenger list here: ${contexto.firmaUrl}\n`
            : ''
        }\nSee you on board!`,
      },
      { idempotencyKey: `pre-embarque-48h/${reservaId}` }
    );

    if (error) {
      return { enviado: false, motivo: error.message, destinatario: contexto.clienteEmail };
    }

    return { enviado: true, id: data?.id ?? null, destinatario: contexto.clienteEmail };
  } catch (error) {
    return {
      enviado: false,
      motivo:
        error instanceof Error ? error.message : 'Error desconocido al enviar el pre-embarque',
    };
  }
}

/**
 * Alerta interna T-24h (Brief v1.0): avisa al equipo de la empresa emisora de
 * que el pre-embarque (contrato + lista de pasajeros) sigue sin completarse.
 */
export async function enviarAlertaInternaPreEmbarque(
  reservaId: string,
  pendientes: string[]
): Promise<ResultadoEmail> {
  try {
    const { contexto, motivo } = await cargarContextoReservaArm(reservaId);
    if (!contexto) return { enviado: false, motivo };

    const destinatario =
      contexto.branding.contactoEmail ||
      contexto.branding.resendFromEmail ||
      contexto.branding.emailFrom;
    if (!destinatario) {
      return { enviado: false, motivo: 'La empresa no tiene email de contacto configurado' };
    }

    const resolucion = resolverResendEmpresa({ resend_api_key: contexto.resendApiKey });
    if (!resolucion.cliente) return { enviado: false, motivo: resolucion.motivo, destinatario };

    const detalle = pendientes.length > 0 ? pendientes.join(', ') : 'Pre-embarque sin completar';

    const { data, error } = await resolucion.cliente.emails.send(
      {
        from: remitenteDe(contexto.branding),
        to: destinatario,
        subject: `⚠️ Pre-embarque incompleto · ${contexto.barcoNombre} · ${formatearFecha(
          contexto.fecha
        )}`,
        html: plantillaAlertaPreEmbarque(contexto, pendientes),
        text: `La salida de ${contexto.barcoNombre} del ${formatearFecha(
          contexto.fecha
        )} (${contexto.claveFranja}) sale en menos de 24 h con el pre-embarque incompleto.\n\nPendiente: ${detalle}\n`,
      },
      { idempotencyKey: `alerta-pre-embarque-24h/${reservaId}` }
    );

    if (error) return { enviado: false, motivo: error.message, destinatario };
    return { enviado: true, id: data?.id ?? null, destinatario };
  } catch (error) {
    return {
      enviado: false,
      motivo:
        error instanceof Error ? error.message : 'Error desconocido al enviar la alerta interna',
    };
  }
}

/**
 * Seguimiento 24 h después del charter (v3 §11): agradecimiento e invitación a
 * valorar la experiencia respondiendo al email o escribiendo a la agencia.
 */
export async function enviarSeguimientoPostCharter24h(reservaId: string): Promise<ResultadoEmail> {
  try {
    const { contexto, motivo } = await cargarContextoReservaArm(reservaId);
    if (!contexto) return { enviado: false, motivo };

    if (contexto.estado !== 'completada' && contexto.estado !== 'pagada') {
      return {
        enviado: false,
        motivo: `La reserva está en estado ${contexto.estado || 'desconocido'}`,
        destinatario: contexto.clienteEmail,
      };
    }

    const html = plantillaSeguimiento(contexto);
    // Fase 10: cliente Resend por empresa (clave propia o respaldo global).
    const resolucion = resolverResendEmpresa({ resend_api_key: contexto.resendApiKey });
    if (!resolucion.cliente) {
      return { enviado: false, motivo: resolucion.motivo, destinatario: contexto.clienteEmail };
    }

    const { data, error } = await resolucion.cliente.emails.send({
      from: remitenteDe(contexto.branding),
      to: contexto.clienteEmail,
      subject: `Thank you for sailing with ${contexto.branding.nombre}`,
      html,
      text: `Thank you for sailing with us.\n\nWe hope you enjoyed ${contexto.barcoNombre} on ${formatearFecha(
        contexto.fecha
      )}.\n\nWe would love to hear how it went: reply to this email and tell us your favourite moment.\n\nSee you on board again soon!`,
    }, { idempotencyKey: `seguimiento-post-charter/${reservaId}` });

    if (error) {
      return {
        enviado: false,
        motivo: error.message,
        destinatario: contexto.clienteEmail,
      };
    }

    return { enviado: true, id: data?.id ?? null, destinatario: contexto.clienteEmail };
  } catch (error) {
    return {
      enviado: false,
      motivo: error instanceof Error ? error.message : 'Error desconocido al enviar el seguimiento',
    };
  }
}



/** Plantilla del email de confirmación (inglés por defecto, v3 §11). */
function plantillaConfirmacion(datos: DatosConfirmacion): string {
  const {
    branding,
    clienteNombre,
    barcoNombre,
    fecha,
    franja,
    horaInicio,
    horaFin,
    checkinUrl,
    firmaUrl,
  } = datos;

  const horario =
    horaInicio && horaFin ? `${formatearHora(horaInicio)} – ${formatearHora(horaFin)}` : franja;

  // Gate del QR (Bloque D, `0038`): sin firma no hay pase en el correo.
  const qr = checkinUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
        checkinUrl
      )}`
    : null;

  const bloquePase = checkinUrl
    ? `<div style="text-align:center;padding:16px;border:1px dashed #cbd5e1;border-radius:12px;margin-bottom:20px;">
                   <p style="margin:0 0 12px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">
                     Boarding pass
                   </p>
                   <img src="${qr}" alt="Boarding QR" width="200" height="200" style="display:block;margin:0 auto 12px;border-radius:8px;" />
                   <a href="${escapar(checkinUrl)}" style="font-size:13px;color:${branding.color};text-decoration:none;word-break:break-all;">${escapar(checkinUrl)}</a>
                   <p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;">
                     Show this QR to the crew when boarding. It is unique to your booking.
                   </p>
                 </div>`
    : firmaUrl
      ? `<div style="text-align:center;padding:16px;border:1px dashed #cbd5e1;border-radius:12px;margin-bottom:20px;">
                   <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">
                     Next step: sign your contract
                   </p>
                   <p style="margin:0 0 12px;font-size:13px;color:#334155;line-height:1.5;">
                     Sign your captain contract to unlock your boarding pass with QR.
                   </p>
                   <a href="${escapar(firmaUrl)}" style="display:inline-block;background:${branding.color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:10px;">Sign contract</a>
                   <p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;word-break:break-all;">
                     ${escapar(firmaUrl)}
                   </p>
                 </div>`
      : '';

  const logo = branding.logo
    ? `<img src="${escapar(branding.logo)}" alt="${escapar(branding.nombre)}" style="max-height:48px;display:block;margin:0 auto 12px;" />`
    : '';

  const contacto = [
    branding.contactoNombre ? escapar(branding.contactoNombre) : null,
    branding.contactoEmail
      ? `<a href="mailto:${escapar(branding.contactoEmail)}" style="color:${branding.color};text-decoration:none;">${escapar(branding.contactoEmail)}</a>`
      : null,
    branding.contactoTelefono ? escapar(branding.contactoTelefono) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:${branding.color};padding:24px;text-align:center;color:#ffffff;">
                ${logo}
                <p style="margin:0;font-size:18px;font-weight:bold;letter-spacing:0.02em;">${escapar(branding.nombre)}</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px 28px 8px;">
                <h1 style="margin:0 0 8px;font-size:22px;">Your booking is confirmed ✅</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#334155;">
                  Hi ${escapar(clienteNombre || 'there')}, we have received your payment and your charter is booked.
                  Here are the details of your trip.
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Boat</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(barcoNombre)}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Date</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(formatearFecha(fecha))}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Time</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(horario)}</td>
                  </tr>
                </table>

                ${bloquePase}

                ${
                  contacto
                    ? `<p style="margin:0 0 8px;font-size:13px;color:#334155;"><strong>Contact:</strong> ${contacto}</p>`
                    : ''
                }

                <p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.5;">
                  The balance, if any, is paid on board on the day of the charter. See you on board!
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 28px 24px;border-top:1px solid #e2e8f0;">
                <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.5;text-align:center;">
                  You are receiving this email because you booked a charter with ${escapar(branding.nombre)}.
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/* =============================================================================
 * Plantillas ARM 24 h (recordatorio previo y seguimiento posterior)
 * ============================================================================= */

/** Cabecera con el branding de la agencia emisora. */
function cabeceraMarca(branding: Branding): string {
  const logo = branding.logo
    ? `<img src="${escapar(branding.logo)}" alt="${escapar(
        branding.nombre
      )}" style="max-height:48px;display:block;margin:0 auto 12px;" />`
    : '';

  return `<tr>
    <td style="background:${branding.color};padding:24px;text-align:center;color:#ffffff;">
      ${logo}
      <p style="margin:0;font-size:18px;font-weight:bold;letter-spacing:0.02em;">${escapar(
        branding.nombre
      )}</p>
    </td>
  </tr>`;
}

/** Línea de contacto del cliente con los datos de la agencia. */
function bloqueContacto(branding: Branding): string {
  const contacto = [
    branding.contactoNombre ? escapar(branding.contactoNombre) : null,
    branding.contactoEmail
      ? `<a href="mailto:${escapar(branding.contactoEmail)}" style="color:${
          branding.color
        };text-decoration:none;">${escapar(branding.contactoEmail)}</a>`
      : null,
    branding.contactoTelefono ? escapar(branding.contactoTelefono) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return contacto
    ? `<p style="margin:0 0 8px;font-size:13px;color:#334155;"><strong>Contact:</strong> ${contacto}</p>`
    : '';
}

/** Pie común de los emails ARM. */
function pieEmail(branding: Branding, texto: string): string {
  return `<tr>
    <td style="padding:16px 28px 24px;border-top:1px solid #e2e8f0;">
      <p style="margin:0;font-size:11px;color:#94a3b8;line-height:1.5;text-align:center;">
        ${escapar(texto)} · ${escapar(branding.nombre)}
      </p>
    </td>
  </tr>`;
}

/** Recordatorio 24 h antes del charter (inglés por defecto, v3 §11). */
function plantillaRecordatorio(datos: ContextoReservaArm): string {
  const { branding, clienteNombre, barcoNombre, fecha, claveFranja, horaInicio, horaFin, puerto } =
    datos;

  const horario =
    horaInicio && horaFin ? `${formatearHora(horaInicio)} – ${formatearHora(horaFin)}` : claveFranja;

  // Gate del QR (Bloque D, `0038`): sin firma no hay pase en el recordatorio.
  const qr = datos.checkinUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
        datos.checkinUrl
      )}`
    : null;

  const bloquePase = datos.checkinUrl
    ? `<div style="text-align:center;padding:16px;border:1px dashed #cbd5e1;border-radius:12px;margin-bottom:20px;">
                    <p style="margin:0 0 12px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">Your boarding pass</p>
                    <img src="${qr}" alt="Boarding QR" width="200" height="200" style="display:block;margin:0 auto 12px;border-radius:8px;" />
                    <a href="${escapar(
                      datos.checkinUrl
                    )}" style="font-size:13px;color:${branding.color};text-decoration:none;word-break:break-all;">${escapar(
                      datos.checkinUrl
                    )}</a>
                    <p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;">Show this QR to the crew when boarding. Please arrive 15 minutes before departure.</p>
                  </div>`
    : datos.firmaUrl
      ? `<div style="text-align:center;padding:16px;border:1px dashed #f59e0b;border-radius:12px;margin-bottom:20px;background:#fffbeb;">
                    <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#92400e;">Action needed today: sign your contract</p>
                    <p style="margin:0 0 12px;font-size:13px;color:#78350f;line-height:1.5;">Your boarding pass is locked until you sign your captain contract.</p>
                    <a href="${escapar(
                      datos.firmaUrl
                    )}" style="display:inline-block;background:${branding.color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:10px;">Sign contract now</a>
                    <p style="margin:12px 0 0;font-size:12px;color:#92400e;line-height:1.5;word-break:break-all;">${escapar(
                      datos.firmaUrl
                    )}</p>
                  </div>`
      : '';

  const saldo =
    datos.saldoPendiente > 0
      ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:12px;padding:16px;margin-bottom:20px;">
           <p style="margin:0 0 4px;font-size:12px;font-weight:bold;letter-spacing:0.06em;text-transform:uppercase;color:#92400e;">Balance due on board</p>
           <p style="margin:0;font-size:22px;font-weight:bold;color:#0f172a;">${formatearImporte(
             datos.saldoPendiente
           )}</p>
           <p style="margin:6px 0 0;font-size:12px;color:#92400e;line-height:1.5;">Please settle the remaining balance with the crew on the day of your charter.</p>
         </div>`
      : `<div style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:12px;padding:14px;margin-bottom:20px;">
           <p style="margin:0;font-size:13px;color:#065f46;">Your charter is fully paid. Nothing to pay on board.</p>
         </div>`;

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            ${cabeceraMarca(branding)}
            <tr>
              <td style="padding:28px 28px 8px;">
                <h1 style="margin:0 0 8px;font-size:22px;">Your charter is tomorrow ⚓</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#334155;">
                  Hi ${escapar(clienteNombre || 'there')}, we are looking forward to welcoming you on board. Here is everything you need for tomorrow.
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Boat</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                      barcoNombre
                    )}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Date</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                      formatearFecha(fecha)
                    )}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Time</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                      horario
                    )}</td>
                  </tr>
                  ${
                    puerto
                      ? `<tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Port</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                          puerto
                        )}</td></tr>`
                      : ''
                  }
                </table>

                ${saldo}

                ${bloquePase}

                ${bloqueContacto(branding)}

                <p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.5;">
                  Pack sunscreen, swimwear and your favourite playlist. If anything changes, contact us as soon as possible.
                </p>
              </td>
            </tr>
            ${pieEmail(branding, 'You are receiving this reminder because you have a confirmed charter')}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Pre-embarque T-48h (Brief v1.0): contrato + lista de pasajeros. */
function plantillaPreEmbarque48h(datos: ContextoReservaArm): string {
  const { branding, clienteNombre, barcoNombre, fecha, claveFranja, horaInicio, horaFin, puerto } =
    datos;

  const horario =
    horaInicio && horaFin ? `${formatearHora(horaInicio)} – ${formatearHora(horaFin)}` : claveFranja;

  const bloqueAccion = datos.firmaUrl
    ? `<div style="text-align:center;padding:16px;border:1px dashed ${
        datos.contratoFirmado ? '#cbd5e1' : '#f59e0b'
      };border-radius:12px;margin-bottom:20px;background:${
        datos.contratoFirmado ? '#f8fafc' : '#fffbeb'
      };">
         <p style="margin:0 0 8px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">${
           datos.contratoFirmado ? 'Passenger list' : 'Two things before you board'
         }</p>
         <p style="margin:0 0 12px;font-size:13px;color:#334155;line-height:1.5;">${
           datos.contratoFirmado
             ? 'Add the full name and ID of every passenger so the crew can prepare the boarding passes.'
             : 'Sign your captain contract and complete the passenger list of your group.'
         }</p>
         <a href="${escapar(
           datos.firmaUrl
         )}" style="display:inline-block;background:${branding.color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:10px;">Open my portal</a>
         <p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;word-break:break-all;">${escapar(
           datos.firmaUrl
         )}</p>
       </div>`
    : '';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            ${cabeceraMarca(branding)}
            <tr>
              <td style="padding:28px 28px 8px;">
                <h1 style="margin:0 0 8px;font-size:22px;">Your charter is in 2 days ⚓</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.5;color:#334155;">
                  Hi ${escapar(clienteNombre || 'there')}, here is your checklist so everything is ready before you board.
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
                  <tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Boat</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                    barcoNombre
                  )}</td></tr>
                  <tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Date</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                    formatearFecha(fecha)
                  )}</td></tr>
                  <tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Time</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                    horario
                  )}</td></tr>
                  ${
                    puerto
                      ? `<tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Port</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
                          puerto
                        )}</td></tr>`
                      : ''
                  }
                </table>

                ${bloqueAccion}

                ${bloqueContacto(branding)}

                <p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.5;">
                  The passenger list must be complete 24 hours before departure. If anything changes, contact us as soon as possible.
                </p>
              </td>
            </tr>
            ${pieEmail(branding, 'You are receiving this email because your charter departs in 2 days')}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Alerta interna T-24h: pre-embarque incompleto (Brief v1.0). */
function plantillaAlertaPreEmbarque(datos: ContextoReservaArm, pendientes: string[]): string {
  const items =
    pendientes.length > 0
      ? pendientes.map((p) => `<li style="margin:0 0 6px;">${escapar(p)}</li>`).join('')
      : '<li style="margin:0 0 6px;">Pre-embarque sin completar</li>';

  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="padding:20px 28px;background:#b45309;color:#ffffff;">
                <p style="margin:0;font-size:16px;font-weight:bold;">⚠️ Pre-embarque incompleto (T-24 h)</p>
              </td>
            </tr>
            <tr>
              <td style="padding:24px 28px;">
                <p style="margin:0 0 12px;font-size:14px;line-height:1.5;color:#334155;">
                  La salida de <strong>${escapar(datos.barcoNombre)}</strong> del <strong>${escapar(
                    formatearFecha(datos.fecha)
                  )}</strong> (${escapar(datos.claveFranja)}) sale en menos de 24 h y el pre-embarque sigue incompleto.
                </p>
                <p style="margin:0 0 8px;font-size:13px;font-weight:bold;color:#0f172a;">Pendiente:</p>
                <ul style="margin:0 0 16px;padding-left:18px;font-size:13px;color:#334155;line-height:1.6;">${items}</ul>
                <p style="margin:0;font-size:13px;color:#64748b;line-height:1.5;">
                  Cliente: ${escapar(datos.clienteNombre || '—')} · ${escapar(datos.clienteEmail)}
                </p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Filas de resumen de la solicitud del lead (solo las que tienen dato). */
function filasSolicitudLead(datos: {
  fecha?: string | null;
  franja?: string | null;
  personas?: number | null;
  proveniencia?: string | null;
  provenienciaDetalle?: string | null;
  referidoPor?: string | null;
}): string {
  const filas: Array<[string, string]> = [];

  if (datos.fecha) filas.push(['Fecha deseada', formatearFecha(datos.fecha)]);
  if (datos.franja) filas.push(['Franja preferida', datos.franja]);
  if (datos.personas) filas.push(['Invitados', String(datos.personas)]);

  const proveniencia = etiquetaProveniencia(datos.proveniencia);
  if (proveniencia) {
    const detalle = (datos.provenienciaDetalle ?? '').trim();
    filas.push([
      'Cómo nos conociste',
      proveniencia === 'Otro' && detalle ? `${proveniencia} · ${detalle}` : proveniencia,
    ]);
  }

  if ((datos.referidoPor ?? '').trim()) filas.push(['Referido por', datos.referidoPor as string]);

  return filas
    .map(
      ([etiqueta, valor]) => `<tr>
        <td style="padding:4px 0;font-size:13px;color:#64748b;">${escapar(etiqueta)}</td>
        <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(
          valor
        )}</td>
      </tr>`
    )
    .join('');
}

/**
 * Plantilla del email de bienvenida al lead (español, estética de lujo).
 *
 * Reutiliza la cabecera con branding, el bloque de contacto y el pie comunes del
 * resto de emails transaccionales, así la agencia mantiene una sola identidad
 * visual en toda la conversación.
 */
function plantillaBienvenidaLead(datos: {
  branding: Branding;
  nombre: string;
  mensaje: string;
  fecha?: string | null;
  franja?: string | null;
  personas?: number | null;
  proveniencia?: string | null;
  provenienciaDetalle?: string | null;
  referidoPor?: string | null;
  whatsapp?: string | null;
  agente?: string | null;
}): string {
  const { branding, nombre, mensaje, whatsapp, agente } = datos;

  const filas = filasSolicitudLead(datos);
  const resumen = filas
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:20px;">
                         ${filas}
                       </table>`
    : '';

  const whatsappDigitos = (whatsapp ?? '').replace(/\D/g, '');
  const botonWhatsapp = whatsappDigitos
    ? `<a href="https://wa.me/${whatsappDigitos}" style="display:inline-block;background:${branding.color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 24px;border-radius:10px;margin:0 0 18px;">Hablar por WhatsApp</a>`
    : '';

  const fraseAgente = agente?.trim()
    ? `${escapar(agente.trim())} está revisando`
    : 'Estamos revisando';

  return `<!doctype html>
<html lang="es">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            ${cabeceraMarca(branding)}
            <tr>
              <td style="padding:28px 28px 8px;">
                <p style="margin:0 0 6px;font-size:11px;font-weight:bold;letter-spacing:0.16em;text-transform:uppercase;color:#C59B27;">
                  Solicitud recibida
                </p>
                <h1 style="margin:0 0 10px;font-size:22px;">¡Gracias por escribirnos, ${escapar(nombre || 'viajero/a')}!</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;">
                  ${escapar(mensaje)}
                </p>

                ${resumen}

                <div style="border:1px dashed #cbd5e1;border-radius:12px;padding:16px;margin-bottom:20px;">
                  <p style="margin:0 0 6px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">
                    Qué pasa ahora
                  </p>
                  <p style="margin:0;font-size:13px;line-height:1.6;color:#334155;">
                    ${fraseAgente} tu solicitud y te enviaremos una propuesta personalizada con el barco, el
                    horario y el desglose completo del charter en menos de 24 horas.
                  </p>
                </div>

                ${botonWhatsapp}
                ${bloqueContacto(branding)}

                <p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.5;">
                  Nos vemos pronto en Ibiza. Mientras tanto, cualquier duda nos la puedes responder
                  directamente a este correo.
                </p>
              </td>
            </tr>
            ${pieEmail(branding, 'Recibes este email porque solicitaste una propuesta de charter')}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Seguimiento 24 h después del charter (inglés por defecto, v3 §11). */
function plantillaSeguimiento(datos: ContextoReservaArm): string {
  const { branding, clienteNombre, barcoNombre, fecha, claveFranja, puerto } = datos;

  const fechaTexto = formatearFecha(fecha);
  const asuntoContacto = encodeURIComponent(`My charter on ${fechaTexto}`);
  const contacto = branding.contactoEmail
    ? `<a href="mailto:${escapar(branding.contactoEmail)}?subject=${asuntoContacto}" style="display:inline-block;background:${branding.color};color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:12px 22px;border-radius:10px;margin:4px 0 18px;">Share your experience</a>`
    : `<p style="margin:0 0 18px;font-size:14px;color:#334155;line-height:1.6;">Just reply to this email and tell us your favourite moment — it goes straight to our team.</p>`;

  const filaPuerto = puerto
    ? `<tr><td style="padding:4px 0;font-size:13px;color:#64748b;">Port</td><td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(puerto)}</td></tr>`
    : '';

  return `<!doctype html>
<html lang="en">
  <body style="margin:0;padding:0;background:#f1f5f9;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;">
            ${cabeceraMarca(branding)}
            <tr>
              <td style="padding:28px 28px 8px;text-align:center;">
                <h1 style="margin:0 0 8px;font-size:22px;">Thank you for sailing with us 🌊</h1>
                <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;text-align:left;">
                  Hi ${escapar(clienteNombre || 'there')}, we hope you had a wonderful day on board
                  ${escapar(barcoNombre)}. Thank you for choosing ${escapar(branding.nombre)}.
                </p>

                <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px;margin-bottom:22px;text-align:left;">
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Boat</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(barcoNombre)}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Date</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(fechaTexto)}</td>
                  </tr>
                  <tr>
                    <td style="padding:4px 0;font-size:13px;color:#64748b;">Charter</td>
                    <td style="padding:4px 0;font-size:14px;font-weight:bold;text-align:right;">${escapar(claveFranja)}</td>
                  </tr>
                  ${filaPuerto}
                </table>

                <h2 style="margin:0 0 8px;font-size:17px;text-align:left;">How was your experience?</h2>
                <p style="margin:0 0 16px;font-size:14px;color:#334155;line-height:1.6;text-align:left;">
                  Your opinion helps the crew and the whole team keep improving every charter. Tell us
                  what you loved, what we can do better and whether you would sail with us again.
                </p>

                ${contacto}

                ${bloqueContacto(branding)}

                <p style="margin:0 0 24px;font-size:13px;color:#64748b;line-height:1.5;text-align:left;">
                  We would love to welcome you back on board in Ibiza very soon.
                </p>
              </td>
            </tr>
            ${pieEmail(branding, 'You are receiving this email after your charter with us')}
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}




