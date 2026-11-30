import 'server-only';

import { createAdminClient } from '@/utils/supabase-admin';
import { enviarEmailConfirmacionReserva } from '@/utils/emails';

/**
 * Confirmación de reserva + comisión pendiente (v3 §6.4 y §7).
 *
 * Se llama desde `/api/stripe/cobrar` y desde el webhook (idempotente): solo
 * confirma cuando la suma de `pagos` completados cubre todas las
 * `lineas_reserva` del pago inicial.
 */

const redondear = (valor: number) => Math.round(valor * 100) / 100;

export type ResultadoFinalizacion = {
  confirmada: boolean;
  comision: number | null;
};

export async function finalizarReservaSiPagada(
  reservaId: string
): Promise<ResultadoFinalizacion> {
  const admin = createAdminClient();

  const { data: reserva } = await admin
    .from('reservas')
    .select('id, proposal_id, status')
    .eq('id', reservaId)
    .maybeSingle();

  if (!reserva) return { confirmada: false, comision: null };

  const { data: lineas } = await admin
    .from('lineas_reserva')
    .select('importe')
    .eq('reserva_id', reservaId);

  const totalLineas = redondear(
    (lineas ?? []).reduce((total, linea) => total + Number(linea.importe), 0)
  );

  const { data: pagos } = await admin
    .from('pagos')
    .select('amount, status')
    .eq('reserva_id', reservaId)
    .eq('status', 'completado');

  const totalPagado = redondear(
    (pagos ?? []).reduce((total, pago) => total + Number(pago.amount), 0)
  );

  if (totalLineas <= 0 || totalPagado + 0.01 < totalLineas) {
    return { confirmada: false, comision: null };
  }

  const yaConfirmada = reserva.status === 'confirmada';

  if (!yaConfirmada) {
    await admin.from('reservas').update({ status: 'confirmada' }).eq('id', reservaId);
  }

  let comision: number | null = null;

  if (reserva.proposal_id) {
    const { data: propuesta } = await admin
      .from('propuestas')
      .select('id, agencia_id, barco_id, base_price, extras_price')
      .eq('id', reserva.proposal_id)
      .maybeSingle();

    if (propuesta?.barco_id && propuesta.agencia_id) {
      const { data: barco } = await admin
        .from('barcos')
        .select('empresa_id')
        .eq('id', propuesta.barco_id)
        .maybeSingle();

      const armadorId = barco?.empresa_id ?? null;

      if (armadorId) {
        const { data: acuerdo } = await admin
          .from('acuerdos_agencia')
          .select('pct_comision, base_comisionable')
          .eq('armador_id', armadorId)
          .eq('agencia_id', propuesta.agencia_id)
          .maybeSingle();

        if (acuerdo && acuerdo.pct_comision !== null) {
          // v3 §7: base configurable por acuerdo. En el piloto `solo_barco`.
          const incluyeExtras =
            Boolean(acuerdo.base_comisionable) && acuerdo.base_comisionable !== 'solo_barco';
          const base = redondear(
            Number(propuesta.base_price ?? 0) +
              (incluyeExtras ? Number(propuesta.extras_price ?? 0) : 0)
          );
          comision = redondear((base * Number(acuerdo.pct_comision)) / 100);

          await admin.from('comisiones').upsert(
            {
              reserva_id: reservaId,
              agency_id: propuesta.agencia_id,
              owner_id: armadorId,
              porcentaje: Number(acuerdo.pct_comision),
              base_amount: base,
              commission_amount: comision,
              estado: 'pendiente',
            },
            { onConflict: 'reserva_id', ignoreDuplicates: true }
          );
        }
      }

      if (!yaConfirmada) {
        const { data: miembros } = await admin
          .from('membresias')
          .select('usuario_id')
          .eq('empresa_id', propuesta.agencia_id)
          .eq('activo', true);

        if (miembros && miembros.length > 0) {
          await admin.from('notificaciones').insert(
            miembros.map((m) => ({
              usuario_id: m.usuario_id,
              type: 'reserva_confirmada',
              content: 'El pago se ha completado y la reserva ha pasado a confirmada.',
            }))
          );
        }
      }
    }
  }

  // v3 §11: confirmación al cliente con branding y QR de embarque. Idempotente
  // (`reservas.email_confirmacion_el`) y nunca bloquea la confirmación del cobro.
  await enviarEmailConfirmacionReserva(reservaId);

  return { confirmada: true, comision };
}
