import type { Metadata } from 'next';
import { createAdminClient } from '@/utils/supabase-admin';

/**
 * Widget embebible de disponibilidad (Brief Técnico v1.0).
 *
 * - Ruta pública (`proxy.ts` solo protege `/dashboard/*`), pensada para ir
 *   dentro de un `<iframe>` en la web del agente VIP.
 * - White-label: solo se sirve a empresas con `empresas.nivel_agente = 'vip'`.
 * - Parámetro obligatorio `barco` (uuid). Opcional `dias` (7–30, por defecto 14).
 * - Read-only: nunca expone datos de clientes ni reservas, solo el estado de las
 *   franjas (`disponible | tbc | reservado | bloqueado`). Un TBC caducado se
 *   muestra como libre.
 */

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Disponibilidad',
  robots: { index: false, follow: false },
};

const DIAS_DEFECTO = 14;
const DIAS_MIN = 7;
const DIAS_MAX = 30;

type EstadoFranja = 'disponible' | 'tbc' | 'reservado' | 'bloqueado';

const ESTILO_ESTADO: Record<EstadoFranja, { texto: string; etiqueta: string; clase: string }> = {
  disponible: {
    texto: 'Libre',
    etiqueta: 'Disponible',
    clase: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  },
  tbc: {
    texto: 'En proceso',
    etiqueta: 'En proceso de reserva',
    clase: 'bg-amber-50 text-amber-700 ring-amber-200',
  },
  reservado: {
    texto: 'Ocupado',
    etiqueta: 'Reservado',
    clase: 'bg-rose-50 text-rose-700 ring-rose-200',
  },
  bloqueado: {
    texto: 'No disponible',
    etiqueta: 'Bloqueado',
    clase: 'bg-slate-100 text-slate-500 ring-slate-200',
  },
};

function fechaMadrid(ahora: Date): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora);

  const valor = (tipo: Intl.DateTimeFormatPartTypes) =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';

  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function sumarDias(fecha: string, dias: number): string {
  const base = new Date(`${fecha}T12:00:00Z`);
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function formatearDia(fecha: string): string {
  return new Intl.DateTimeFormat('es-ES', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${fecha}T12:00:00Z`));
}

function recortarHora(hora: string | null | undefined): string {
  if (!hora) return '';
  return hora.slice(0, 5);
}

function Marco({ color, children }: { color?: string | null; children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-white p-4 text-slate-800">
      <div
        className="mx-auto max-w-4xl overflow-hidden rounded-2xl ring-1 ring-slate-200"
        style={color ? { boxShadow: `inset 0 4px 0 0 ${color}` } : undefined}
      >
        {children}
      </div>
    </main>
  );
}

function Aviso({ children }: { children: React.ReactNode }) {
  return <p className="px-6 py-10 text-center text-sm text-slate-500">{children}</p>;
}

export default async function EmbedDisponibilidadPage({
  searchParams,
}: {
  searchParams: Promise<{ barco?: string; dias?: string }>;
}) {
  const parametros = await searchParams;
  const barcoId = (parametros.barco ?? '').trim();

  if (!barcoId) {
    return (
      <Marco>
        <Aviso>
          Falta el parámetro <code className="font-mono">barco</code> en la URL del widget.
        </Aviso>
      </Marco>
    );
  }

  const diasPedidos = Number.parseInt(parametros.dias ?? '', 10);
  const dias = Number.isFinite(diasPedidos)
    ? Math.min(DIAS_MAX, Math.max(DIAS_MIN, diasPedidos))
    : DIAS_DEFECTO;

  const admin = createAdminClient();

  const { data: barco, error: errorBarco } = await admin
    .from('barcos')
    .select('id, nombre, empresa_id, capacidad, activo, estado_flota')
    .eq('id', barcoId)
    .maybeSingle();

  if (errorBarco || !barco || !barco.empresa_id) {
    return (
      <Marco>
        <Aviso>No encontramos este barco o no está publicado.</Aviso>
      </Marco>
    );
  }

  const { data: empresa } = await admin
    .from('empresas')
    .select('nombre, brand_logo_url, brand_color, nivel_agente')
    .eq('id', barco.empresa_id)
    .maybeSingle();

  if (!empresa || empresa.nivel_agente !== 'vip') {
    return (
      <Marco>
        <Aviso>El widget de disponibilidad está disponible solo para agentes VIP.</Aviso>
      </Marco>
    );
  }

  const color = empresa.brand_color || '#0ea5e9';
  const hoy = fechaMadrid(new Date());
  const hasta = sumarDias(hoy, dias);
  const ahoraIso = new Date().toISOString();

  const [{ data: franjas }, { data: celdas }] = await Promise.all([
    admin
      .from('franjas_horarias')
      .select('clave, nombre, hora_inicio, hora_fin')
      .or(`empresa_id.eq.${barco.empresa_id},empresa_id.is.null`)
      .order('hora_inicio', { ascending: true }),
    admin
      .from('disponibilidad')
      .select('fecha, clave_franja, estado, expires_at')
      .eq('barco_id', barcoId)
      .gte('fecha', hoy)
      .lte('fecha', hasta),
  ]);

  const franjasWidget = franjas ?? [];
  const mapaCeldas = new Map<string, { estado: EstadoFranja; expira: string | null }>();
  for (const celda of celdas ?? []) {
    mapaCeldas.set(`${celda.fecha}|${celda.clave_franja}`, {
      estado: (celda.estado ?? 'disponible') as EstadoFranja,
      expira: celda.expires_at ?? null,
    });
  }

  const fechas = Array.from({ length: dias }, (_, indice) => sumarDias(hoy, indice));
  const barcoFueraDeServicio =
    barco.activo === false || (barco.estado_flota ? barco.estado_flota !== 'operativo' : false);

  /** Estado efectivo de una celda: un TBC caducado equivale a libre. */
  const estadoDe = (fecha: string, clave: string): EstadoFranja => {
    if (barcoFueraDeServicio) return 'bloqueado';
    const celda = mapaCeldas.get(`${fecha}|${clave}`);
    if (!celda) return 'disponible';
    if (celda.estado === 'tbc' && celda.expira && celda.expira <= ahoraIso) {
      return 'disponible';
    }
    return celda.estado;
  };

  return (
    <Marco color={color}>
      <header className="flex items-center gap-3 border-b border-slate-100 px-6 py-4">
        {empresa.brand_logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={empresa.brand_logo_url}
            alt={empresa.nombre}
            className="h-9 w-auto max-w-[120px] object-contain"
          />
        ) : null}
        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold" style={{ color }}>
            {barco.nombre}
          </h1>
          <p className="truncate text-xs text-slate-500">
            {empresa.nombre}
            {barco.capacidad ? ` · ${barco.capacidad} pasajeros` : ''}
          </p>
        </div>
        <span className="ml-auto shrink-0 rounded-full bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-500 ring-1 ring-slate-200">
          {dias} días
        </span>
      </header>

      {barcoFueraDeServicio ? (
        <p className="border-b border-amber-100 bg-amber-50 px-6 py-3 text-xs text-amber-800">
          Esta embarcación no está operativa en este momento. Consulta para alternativas.
        </p>
      ) : null}

      {franjasWidget.length === 0 ? (
        <Aviso>Este barco todavía no tiene franjas horarias publicadas.</Aviso>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 text-left text-slate-500">
                <th className="sticky left-0 z-10 bg-slate-50 px-4 py-2 font-medium">Fecha</th>
                {franjasWidget.map((franja) => (
                  <th key={franja.clave} className="px-3 py-2 font-medium">
                    <span className="block text-slate-700">{franja.nombre}</span>
                    <span className="block text-[11px] text-slate-400">
                      {recortarHora(franja.hora_inicio)}–{recortarHora(franja.hora_fin)}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {fechas.map((fecha) => (
                <tr key={fecha} className="border-t border-slate-100">
                  <th className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-2 text-left font-medium capitalize text-slate-600">
                    {formatearDia(fecha)}
                  </th>
                  {franjasWidget.map((franja) => {
                    const estado = estadoDe(fecha, franja.clave);
                    const estilo = ESTILO_ESTADO[estado];
                    return (
                      <td key={`${fecha}-${franja.clave}`} className="px-2 py-1.5">
                        <span
                          title={estilo.etiqueta}
                          className={`block rounded-md px-2 py-1 text-center text-[11px] font-medium ring-1 ${estilo.clase}`}
                        >
                          {estilo.texto}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <footer className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-6 py-3 text-[11px] text-slate-400">
        {(Object.keys(ESTILO_ESTADO) as EstadoFranja[]).map((estado) => (
          <span key={estado} className="inline-flex items-center gap-1.5">
            <span
              className={`inline-block h-2 w-2 rounded-full ring-1 ${ESTILO_ESTADO[estado].clase}`}
            />
            {ESTILO_ESTADO[estado].etiqueta}
          </span>
        ))}
        <span className="ml-auto">
          Disponibilidad orientativa · confirmada al emitir la propuesta
        </span>
      </footer>
    </Marco>
  );
}

