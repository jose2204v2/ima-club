import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { createAdminClient } from '@/utils/supabase-admin';
import PortalCliente from './PortalCliente';
import type {
  PortalAsesor,
  PortalExperiencia,
  PortalGaleria,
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
    <div className="flex min-h-screen items-center justify-center px-6 text-center text-lux-ink">
      <div className="card-luxury max-w-md p-8">
        <h1 className="font-display text-xl font-semibold text-lux-ink mb-2">Portal no disponible</h1>
        <p className="text-sm text-slate-600">
          Falta configurar <code className="text-lux-ink">SUPABASE_SERVICE_ROLE_KEY</code> en el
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
      'id, fecha, clave_franja, status, base_price, total_price, barco_id, agencia_id, barcos (nombre, capacidad, imagenes, experiencias), empresas (nombre)'
    )
    .eq('id', id)
    .maybeSingle();

  if (propuestaError) throw new Error('No se pudo cargar la propuesta.');
  if (!propuesta) notFound();

  if (propuesta.status === 'rechazada' || propuesta.status === 'expirada') {
    return (
      <div className="flex min-h-screen items-center justify-center px-6 text-center text-lux-ink">
        <div className="card-luxury max-w-md p-8">
          <h1 className="font-display text-xl font-semibold text-lux-ink mb-2">
            Propuesta no disponible
          </h1>
          <p className="text-sm text-slate-600">
            Esta propuesta está {propuesta.status === 'expirada' ? 'caducada' : 'cerrada'}. Pide una
            nueva propuesta a tu agencia.
          </p>
        </div>
      </div>
    );
  }

  const barco = propuesta.barcos as {
    nombre?: string;
    capacidad?: number;
    imagenes?: string[] | null;
    experiencias?: unknown;
  } | null;
  const agencia = propuesta.empresas as { nombre?: string } | null;

  // Fase 5: galería del barco, experiencias a bordo y asesor que firma la
  // propuesta. Todo son datos públicos del charter: nunca tarifas del armador ni
  // comisiones (v3 §3.3).
  const galeria: PortalGaleria = (barco?.imagenes ?? []).filter(
    (url): url is string => typeof url === 'string' && url.trim().length > 0
  );
  const experiencias: PortalExperiencia[] = leerExperienciasPortal(barco?.experiencias);
  const asesor: PortalAsesor = await cargarAsesorPropuesta(admin, propuesta.agencia_id);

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
      galeria={galeria}
      experiencias={experiencias}
      asesor={asesor}
    />
  );
}

/**
 * Asesor que firma la propuesta (Fase 5).
 *
 * `propuestas` no guarda el usuario creador, así que se usa el primer
 * coordinador o comercial **activo** de la agencia de la propuesta y, si no hay,
 * cualquier miembro activo. Solo se devuelven nombre y foto: nunca datos
 * internos.
 */
async function cargarAsesorPropuesta(
  admin: ReturnType<typeof createAdminClient>,
  agenciaId: string | null
): Promise<PortalAsesor> {
  if (!agenciaId) return null;

  const { data: miembros } = await admin
    .from('membresias')
    .select('usuario_id, puesto')
    .eq('empresa_id', agenciaId)
    .eq('activo', true)
    .order('created_at', { ascending: true });

  const lista = miembros ?? [];
  if (lista.length === 0) return null;

  const puesto = (valor: string | null) => (valor ?? '').toLowerCase();
  const elegido =
    lista.find(
      (miembro) =>
        puesto(miembro.puesto).includes('coordinador') ||
        puesto(miembro.puesto).includes('comercial') ||
        puesto(miembro.puesto).includes('agencia')
    ) ?? lista[0];

  const { data: perfil } = await admin
    .from('usuarios')
    .select('first_name, last_name, email, avatar_url')
    .eq('id', elegido.usuario_id)
    .maybeSingle();

  const nombre = [perfil?.first_name, perfil?.last_name]
    .filter((parte): parte is string => Boolean(parte && parte.trim()))
    .join(' ')
    .trim();

  if (!nombre && !perfil?.avatar_url) return null;

  return {
    nombre: nombre || perfil?.email || 'tu asesor',
    avatarUrl: perfil?.avatar_url ?? null,
  };
}

/** Normaliza el jsonb `barcos.experiencias` a las tarjetas del portal. */
function leerExperienciasPortal(valor: unknown): PortalExperiencia[] {
  if (!Array.isArray(valor)) return [];

  return valor.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const registro = item as Record<string, unknown>;
    const titulo = typeof registro.titulo === 'string' ? registro.titulo : '';
    if (!titulo.trim()) return [];

    return [
      {
        titulo,
        descripcion: typeof registro.descripcion === 'string' ? registro.descripcion : '',
        imagenUrl: typeof registro.imagen_url === 'string' ? registro.imagen_url : null,
      },
    ];
  });
}
