import { notFound } from 'next/navigation';
import { Anchor, CheckCircle2, AlertTriangle } from 'lucide-react';
import { createAdminClient } from '@/utils/supabase-admin';

export const dynamic = 'force-dynamic';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Pase de embarque público (v3 §5.2 paso 5 y §11).
 *
 * Destino del QR que recibe el cliente por email y del que se abre al escanearlo
 * desde la operación diaria. Solo datos operativos del titular (sin precios,
 * comisiones ni capitán).
 */
export default async function CheckinPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID_RE.test(token)) notFound();

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return (
      <Contenedor titulo="Pase no disponible">
        <p className="text-sm text-slate-400">
          Falta configurar <code className="text-slate-200">SUPABASE_SERVICE_ROLE_KEY</code> en el
          servidor.
        </p>
      </Contenedor>
    );
  }

  const { data: reserva } = await admin
    .from('reservas')
    .select('id, status, fecha, clave_franja, barco_id, proposal_id, cliente_id')
    .eq('checkin_token', token)
    .maybeSingle();

  if (!reserva) notFound();

  const [{ data: barco }, { data: propuesta }, { data: cliente }, { data: franja }] =
    await Promise.all([
      reserva.barco_id
        ? admin.from('barcos').select('nombre, capacidad').eq('id', reserva.barco_id).maybeSingle()
        : Promise.resolve({ data: null }),
      reserva.proposal_id
        ? admin
            .from('propuestas')
            .select('agencia_id, empresas (nombre, brand_color, cliente_contacto_email)')
            .eq('id', reserva.proposal_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      reserva.cliente_id
        ? admin
            .from('clientes')
            .select('nombre, apellidos')
            .eq('id', reserva.cliente_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      admin
        .from('franjas_horarias')
        .select('hora_inicio, hora_fin')
        .eq('clave', reserva.clave_franja)
        .order('empresa_id', { nullsFirst: true })
        .limit(1)
        .maybeSingle(),
    ]);

  const agencia = (propuesta?.empresas ?? null) as {
    nombre?: string;
    brand_color?: string | null;
    cliente_contacto_email?: string | null;
  } | null;

  const estado = reserva.status ?? 'pendiente_pago';

  const valido = estado === 'confirmada' || estado === 'en_curso' || estado === 'completada';

  const titular = cliente
    ? `${cliente.nombre ?? ''} ${(cliente.apellidos ?? '').charAt(0)
        ? `${(cliente.apellidos ?? '').charAt(0)}.`
        : ''}`.trim()
    : null;

  const fecha = new Date(`${reserva.fecha}T12:00:00`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
  });

  const horario =
    franja?.hora_inicio && franja?.hora_fin
      ? `${franja.hora_inicio.slice(0, 5)} – ${franja.hora_fin.slice(0, 5)}`
      : reserva.clave_franja;

  return (
    <Contenedor titulo={agencia?.nombre ?? 'Boarding pass'} color={agencia?.brand_color ?? '#2563eb'}>
      <div
        className={`flex items-center gap-2 text-sm font-bold rounded-xl px-3 py-2 mb-4 ${
          valido
            ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
            : 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
        }`}
      >
        {valido ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
        {reserva.status === 'en_curso'
          ? 'Boarding in progress'
          : valido
            ? 'Boarding pass valid'
            : `Status: ${estado.replace('_', ' ')}`}
      </div>

      <dl className="space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">Boat</dt>
          <dd className="text-white font-medium text-right">{barco?.nombre ?? '—'}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">Date</dt>
          <dd className="text-white font-medium text-right capitalize">{fecha}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-slate-500">Time</dt>
          <dd className="text-white font-medium text-right">{horario}</dd>
        </div>
        {titular ? (
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Holder</dt>
            <dd className="text-white font-medium text-right">{titular}</dd>
          </div>
        ) : null}
        {barco?.capacidad ? (
          <div className="flex justify-between gap-4">
            <dt className="text-slate-500">Capacity</dt>
            <dd className="text-white font-medium text-right">{barco.capacidad} pax</dd>
          </div>
        ) : null}
      </dl>

      <p className="text-[11px] text-slate-500 mt-5 leading-snug">
        Show this pass to the crew when boarding. Contact:{' '}
        {agencia?.cliente_contacto_email ?? 'your charter company'}.
      </p>
    </Contenedor>
  );
}

function Contenedor({
  titulo,
  color = '#2563eb',
  children,
}: {
  titulo: string;
  color?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#0B1120] text-white flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm bg-white/5 border border-white/10 rounded-3xl overflow-hidden shadow-2xl">
        <div className="p-5 text-center text-white" style={{ backgroundColor: color }}>
          <Anchor size={24} className="mx-auto mb-2" />
          <h1 className="text-lg font-bold tracking-tight">{titulo}</h1>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
