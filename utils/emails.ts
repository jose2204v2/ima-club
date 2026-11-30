import 'server-only';

import { Resend } from 'resend';
import { createAdminClient } from '@/utils/supabase-admin';

/**
 * Emails transaccionales con Resend y branding de la empresa emisora (v3 §11).
 *
 * - `RESEND_API_KEY` se lee en runtime: si falta, el envío devuelve
 *   `{ enviado: false }` y **nunca** rompe el build ni el cobro.
 * - El remitente, el logo y el color salen de `empresas` (`email_from`,
 *   `brand_logo_url`, `brand_color`); el idioma por defecto del cliente es inglés.
 * - El email de confirmación incluye el **QR de embarque** con un token único
 *   (`reservas.checkin_token`, migración 0012).
 */

export type ResultadoEmail = {
  enviado: boolean;
  motivo?: string;
  id?: string | null;
};

/** Indica si el entorno puede enviar emails. */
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

let clienteResend: Resend | null = null;

function resend(): Resend {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error('❌ Falta RESEND_API_KEY (solo servidor) para enviar emails.');
  }
  if (!clienteResend) clienteResend = new Resend(apiKey);
  return clienteResend;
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

type Branding = {
  nombre: string;
  logo: string | null;
  color: string;
  emailFrom: string | null;
  contactoEmail: string | null;
  contactoNombre: string | null;
  contactoTelefono: string | null;
};

const BRANDING_POR_DEFECTO: Branding = {
  nombre: 'Boating Ibiza',
  logo: null,
  color: '#2563eb',
  emailFrom: null,
  contactoEmail: null,
  contactoNombre: null,
  contactoTelefono: null,
};

/**
 * Envía al cliente el email de confirmación con su QR de embarque (v3 §11).
 *
 * Idempotente: si `reservas.email_confirmacion_el` ya tiene valor no se reenvía.
 * Nunca lanza: cualquier fallo se devuelve como `{ enviado: false, motivo }` para
 * no romper el cobro ni el webhook.
 */
export async function enviarEmailConfirmacionReserva(reservaId: string): Promise<ResultadoEmail> {
  if (!emailsConfigurados()) {
    return { enviado: false, motivo: 'RESEND_API_KEY no configurada' };
  }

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
            'nombre, email_from, brand_logo_url, brand_color, cliente_contacto_nombre, cliente_contacto_email, cliente_contacto_telefono'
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

    const branding: Branding = {
      nombre: empresa?.nombre ?? BRANDING_POR_DEFECTO.nombre,
      logo: empresa?.brand_logo_url ?? null,
      color: empresa?.brand_color ?? BRANDING_POR_DEFECTO.color,
      emailFrom: empresa?.email_from ?? null,
      contactoEmail: empresa?.cliente_contacto_email ?? null,
      contactoNombre: empresa?.cliente_contacto_nombre ?? null,
      contactoTelefono: empresa?.cliente_contacto_telefono ?? null,
    };

    const checkinUrl = urlCheckin(reserva.checkin_token);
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
    });

    const remitente = branding.emailFrom
      ? `${branding.nombre} <${branding.emailFrom}>`
      : `${branding.nombre} <onboarding@resend.dev>`;

    const { data, error } = await resend().emails.send({
      from: remitente,
      to: cliente.email,
      subject: `Booking confirmed · ${nombreBarco} · ${formatearFecha(reserva.fecha)}`,
      html,
      text: `Your booking is confirmed.\n\nBoat: ${nombreBarco}\nDate: ${formatearFecha(
        reserva.fecha
      )}\nTime: ${reserva.clave_franja}\n\nBoarding pass: ${checkinUrl}\n\nSee you on board!`,
    });

    if (error) return { enviado: false, motivo: error.message };

    await admin
      .from('reservas')
      .update({ email_confirmacion_el: new Date().toISOString() })
      .eq('id', reservaId)
      .is('email_confirmacion_el', null);

    return { enviado: true, id: data?.id ?? null };
  } catch (error) {
    return {
      enviado: false,
      motivo: error instanceof Error ? error.message : 'Error desconocido al enviar el email',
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
  checkinUrl: string;
};

/** Plantilla del email de confirmación (inglés por defecto, v3 §11). */
function plantillaConfirmacion(datos: DatosConfirmacion): string {
  const { branding, clienteNombre, barcoNombre, fecha, franja, horaInicio, horaFin, checkinUrl } =
    datos;

  const horario =
    horaInicio && horaFin ? `${formatearHora(horaInicio)} – ${formatearHora(horaFin)}` : franja;

  const qr = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(
    checkinUrl
  )}`;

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

                <div style="text-align:center;padding:16px;border:1px dashed #cbd5e1;border-radius:12px;margin-bottom:20px;">
                  <p style="margin:0 0 12px;font-size:12px;font-weight:bold;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;">
                    Boarding pass
                  </p>
                  <img src="${qr}" alt="Boarding QR" width="200" height="200" style="display:block;margin:0 auto 12px;border-radius:8px;" />
                  <a href="${escapar(checkinUrl)}" style="font-size:13px;color:${branding.color};text-decoration:none;word-break:break-all;">${escapar(checkinUrl)}</a>
                  <p style="margin:12px 0 0;font-size:12px;color:#64748b;line-height:1.5;">
                    Show this QR to the crew when boarding. It is unique to your booking.
                  </p>
                </div>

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

