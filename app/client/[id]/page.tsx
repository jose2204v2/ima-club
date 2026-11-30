import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { createAdminClient } from '@/utils/supabase-admin';
import PortalCliente from './PortalCliente';
import type {
  PortalLinea,
  PortalMensaje,
  PortalPropuesta,
  PortalReserva,
  PortalTbc,
} from './types';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function PortalNoConfigurado() {
  return (
    <div className="min-h-screen bg-[#0B1120] text-white flex items-center justify-center px-6 text-center">
      <div className="max-w-md bg-white/5 border border-white/10 rounded-2xl p-8">
        <h1 className="text-xl font-bold mb-2">Portal no disponible</h1>
        <p className="text-sm text-slate-400">
          Falta configurar <code className="text-slate-200">SUPABASE_SERVICE_ROLE_KEY</code> en el
          servidor. Contacta con tu agencia.
        </p>
      </div>
    </div>
  );
}

/**
 * Portal público del cliente (v3 §5.2 pasos 2–4 y §6.2).
 *
 * Server Component: lee con service role y solo expone los datos permitidos
 * (propuesta, barco sin capitán, desglose, TBC y chat). No hay políticas `anon`.
 */
export default async function ClientPortalPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return <PortalNoConfigurado />;
  }

  const { data: propuesta, error: propuestaError } = await admin
    .from('propuestas')
    .select(
      'id, fecha, clave_franja, status, base_price, total_price, barco_id, agencia_id, barcos (nombre, capacidad), empresas (nombre)'
    )
    .eq('id', id)
    .maybeSingle();

  if (propuestaError) throw new Error('No se pudo cargar la propuesta.');
  if (!propuesta) notFound();

  if (propuesta.status === 'rechazada' || propuesta.status === 'expirada') {
    return (
      <div className="min-h-screen bg-[#0B1120] text-white flex items-center justify-center px-6 text-center">
        <div className="max-w-md bg-white/5 border border-white/10 rounded-2xl p-8">
          <h1 className="text-xl font-bold mb-2">Propuesta no disponible</h1>
          <p className="text-sm text-slate-400">
            Esta propuesta está {propuesta.status === 'expirada' ? 'caducada' : 'cerrada'}. Pide una
            nueva propuesta a tu agencia.
          </p>
        </div>
      </div>
    );
  }

  const barco = propuesta.barcos as { nombre?: string; capacidad?: number } | null;
  const agencia = propuesta.empresas as { nombre?: string } | null;

  const { data: desglose } = await admin.rpc('desglose_propuesta', {
    p_propuesta_id: id,
  });

  const lineas: PortalLinea[] = (desglose ?? []).map((linea) => ({
    tipo: linea.tipo,
    concepto: linea.concepto,
    destinatario: linea.empresa_nombre,
    importe: Number(linea.importe),
    pctDeposito: linea.pct_deposito === null ? null : Number(linea.pct_deposito),
  }));

  const pagoInicial = lineas.reduce((total, linea) => total + linea.importe, 0);
  const depositoBarco = lineas
    .filter((linea) => linea.tipo === 'barco')
    .reduce((total, linea) => total + linea.importe, 0);
  const precioBarco = Number(propuesta.base_price) || Number(propuesta.total_price) || 0;
  const saldoBarco = Math.max(Math.round((precioBarco - depositoBarco) * 100) / 100, 0);

  const { data: reserva } = await admin
    .from('reservas')
    .select('id, status, total_price, checkin_token')
    .eq('proposal_id', id)
    .maybeSingle();

  let tbc: PortalTbc = null;
  if (propuesta.barco_id) {
    const { data: disponibilidad } = await admin
      .from('disponibilidad')
      .select('estado, expires_at')
      .eq('barco_id', propuesta.barco_id)
      .eq('fecha', propuesta.fecha)
      .eq('clave_franja', propuesta.clave_franja)
      .maybeSingle();

    if (disponibilidad) {
      tbc = {
        estado: disponibilidad.estado ?? 'disponible',
        expiraEl: disponibilidad.expires_at,
      };
    }
  }

  const { data: conversacion } = await admin
    .from('conversaciones')
    .upsert({ propuesta_id: id }, { onConflict: 'propuesta_id' })
    .select('id')
    .single();

  const { data: mensajesRaw } = conversacion
    ? await admin
        .from('mensajes')
        .select('id, sender_type, content, created_at')
        .eq('conversacion_id', conversacion.id)
        .order('created_at', { ascending: true })
    : { data: [] };

  const mensajes: PortalMensaje[] = (mensajesRaw ?? []).map((mensaje) => ({
    id: mensaje.id,
    remitente: mensaje.sender_type ?? 'agent',
    contenido: mensaje.content ?? '',
    creadoEl: mensaje.created_at ?? new Date().toISOString(),
  }));

  const propuestaPortal: PortalPropuesta = {
    id: propuesta.id,
    barcoNombre: barco?.nombre ?? 'Embarcación',
    barcoCapacidad: barco?.capacidad ?? null,
    agenciaNombre: agencia?.nombre ?? 'Boating Ibiza',
    fecha: propuesta.fecha,
    claveFranja: propuesta.clave_franja,
    estado: propuesta.status ?? 'borrador',
  };

  const reservaPortal: PortalReserva = reserva
    ? {
        id: reserva.id,
        estado: reserva.status ?? 'pendiente_pago',
        total: Number(reserva.total_price),
      }
    : null;

  const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? null;

  // QR de embarque (v3 §5.2 paso 5 y §11): URL pública del pase de check-in.
  const cabeceras = await headers();
  const host = cabeceras.get('host') ?? 'localhost:3000';
  const protocolo = host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https';
  const checkinUrl = reserva?.checkin_token
    ? `${protocolo}://${host}/checkin/${reserva.checkin_token}`
    : null;

  return (
    <PortalCliente
      propuesta={propuestaPortal}
      lineas={lineas}
      pagoInicial={pagoInicial}
      saldoBarco={saldoBarco}
      tbc={tbc}
      reserva={reservaPortal}
      mensajes={mensajes}
      publishableKey={publishableKey}
      checkinUrl={checkinUrl}
    />
  );
}
