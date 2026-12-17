import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { createAdminClient } from '@/utils/supabase-admin';

/**
 * Widget embebible de disponibilidad (Brief Técnico v1.0).
 *
 * Solo lectura y sin datos de clientes: nunca se exponen reservas, nombres ni
 * importes, únicamente el estado de cada franja (`disponible`, `tbc`,
 * `reservado`, `bloqueado`).
 *
 * Modos de la URL:
 * - `?barco=<id>`: un barco de una empresa con `nivel_agente = 'vip'`.
 * - `?empresa=<id>&flota=1`: toda la flota de una empresa VIP.
 * - `?agencia=<id>` (o `?agencia=<id>&flota=1`): flota cubierta por los acuerdos
 *   **firmados por ambas partes** de una agencia VIP (Joel / IMA Club). El widget
 *   es white-label con el logo y el color de la agencia.
 * - `&lang=es|en`: idioma del widget (castellano por defecto).
 *
 * La lectura usa el cliente admin porque el widget es público, pero solo
 * responde tras validar `nivel_agente = 'vip'` y, en modo agencia, acuerdos
 * firmados por las dos partes.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Disponibilidad · Availability',
  robots: { index: false, follow: false },
};

const DIAS_DEFECTO = 14;
const DIAS_MIN = 7;
const DIAS_MAX = 30;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CAMPOS_BARCO = 'id, nombre, empresa_id, capacidad, activo, estado_flota';

type Idioma = 'es' | 'en';
type EstadoFranja = 'disponible' | 'tbc' | 'reservado' | 'bloqueado';
type FranjaWidget = { empresa_id: string | null; clave: string; nombre: string; hora_inicio: string | null; hora_fin: string | null };
type BarcoWidget = { id: string; nombre: string; empresa_id: string | null; capacidad: number | null; activo: boolean | null; estado_flota: string | null };
type MarcaWidget = { nombre: string; brand_logo_url: string | null; brand_color: string | null };
type CeldaWidget = { barco_id: string; fecha: string; clave_franja: string; estado: string | null; expires_at: string | null };

type TextosWidget = {
  faltaBarco: string;
  noEncontrado: string;
  soloVip: string;
  sinFlota: string;
  dias: string;
  pasajeros: string;
  fecha: string;
  noOperativa: string;
  sinFranjas: string;
  pie: string;
  flotaTitulo: string;
};

const TEXTOS: Record<Idioma, TextosWidget> = {
  es: {
    faltaBarco: 'Falta el parámetro barco (o flota=1) en la URL del widget.',
    noEncontrado: 'No encontramos este barco o no está publicado.',
    soloVip: 'El widget de disponibilidad está disponible solo para agentes VIP.',
    sinFlota: 'No hay embarcaciones publicadas para este widget.',
    dias: 'días',
    pasajeros: 'pasajeros',
    fecha: 'Fecha',
    noOperativa: 'Esta embarcación no está operativa en este momento. Consúltanos alternativas.',
    sinFranjas: 'Este barco todavía no tiene franjas horarias publicadas.',
    pie: 'Disponibilidad orientativa · se confirma al emitir la propuesta',
    flotaTitulo: 'Disponibilidad de la flota',
  },
  en: {
    faltaBarco: 'The barco (or flota=1) parameter is missing from the widget URL.',
    noEncontrado: 'We could not find this boat, or it is not published.',
    soloVip: 'The availability widget is only available to VIP agents.',
    sinFlota: 'There are no boats published for this widget.',
    dias: 'days',
    pasajeros: 'guests',
    fecha: 'Date',
    noOperativa: 'This boat is not operational right now. Ask us about alternatives.',
    sinFranjas: 'This boat has no time slots published yet.',
    pie: 'Indicative availability · confirmed when your proposal is issued',
    flotaTitulo: 'Fleet availability',
  },
};

const ESTILO_ESTADO: Record<EstadoFranja, { clase: string; es: { texto: string; etiqueta: string }; en: { texto: string; etiqueta: string } }> = {
  disponible: { clase: 'bg-emerald-50 text-emerald-700', es: { texto: 'Libre', etiqueta: 'Disponible' }, en: { texto: 'Free', etiqueta: 'Available' } },
  tbc: { clase: 'bg-amber-50 text-amber-700', es: { texto: 'En proceso', etiqueta: 'En proceso de reserva' }, en: { texto: 'On hold', etiqueta: 'Booking in progress' } },
  reservado: { clase: 'bg-rose-50 text-rose-700', es: { texto: 'Ocupado', etiqueta: 'Reservado' }, en: { texto: 'Busy', etiqueta: 'Booked' } },
  bloqueado: { clase: 'bg-slate-100 text-slate-500', es: { texto: 'No disponible', etiqueta: 'Bloqueado' }, en: { texto: 'Unavailable', etiqueta: 'Blocked' } },
};

const ORDEN_ESTADOS: EstadoFranja[] = ['disponible', 'tbc', 'reservado', 'bloqueado'];

/** Traducciones de los nombres de franja de plataforma más habituales. */
const NOMBRES_FRANJA_EN: Record<string, string> = {
  'Medio día mañana': 'Half Day Morning',
  'Medio día tarde': 'Half Day Afternoon',
  'Full Day Mañana': 'Full Day Morning',
  'Full Day Tarde': 'Full Day Afternoon',
  Mañana: 'Morning',
  Tarde: 'Afternoon',
  Noche: 'Evening',
};


function nombreFranja(nombre: string, idioma: Idioma): string {
  if (idioma === 'es') return nombre;
  return NOMBRES_FRANJA_EN[nombre] ?? nombre;
}

function recortarHora(hora: string | null): string {
  return hora ? hora.slice(0, 5) : '';
}

function fechaMadrid(ahora: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora);
}

function sumarDias(fecha: string, dias: number): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const base = new Date(Date.UTC(anio, (mes ?? 1) - 1, dia ?? 1));
  base.setUTCDate(base.getUTCDate() + dias);
  return base.toISOString().slice(0, 10);
}

function formatearDia(fecha: string, idioma: Idioma): string {
  const [anio, mes, dia] = fecha.split('-').map(Number);
  const base = new Date(Date.UTC(anio, (mes ?? 1) - 1, dia ?? 1));
  const locale = idioma === 'en' ? 'en-GB' : 'es-ES';
  return new Intl.DateTimeFormat(locale, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(base);
}

function Marco({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 p-3 text-slate-900">
      <div className="mx-auto max-w-5xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">{children}</div>
    </main>
  );
}

function Aviso({ children }: { children: ReactNode }) {
  return <p className="px-6 py-10 text-center text-sm text-slate-500">{children}</p>;
}

export default async function EmbedDisponibilidadPage({
  searchParams,
}: {
  searchParams: Promise<{ barco?: string; dias?: string; lang?: string; agencia?: string; empresa?: string; flota?: string }>;
}) {
  const parametros = await searchParams;
  const idioma: Idioma = (parametros.lang ?? '').trim().toLowerCase().startsWith('en') ? 'en' : 'es';
  const textos = TEXTOS[idioma];
  const barcoId = (parametros.barco ?? '').trim();
  const agenciaId = (parametros.agencia ?? '').trim();
  const empresaParam = (parametros.empresa ?? '').trim();
  const flotaCompleta = parametros.flota === '1' || parametros.flota === 'true';

  const diasPedidos = Number.parseInt(parametros.dias ?? '', 10);
  const dias = Number.isFinite(diasPedidos) ? Math.min(DIAS_MAX, Math.max(DIAS_MIN, diasPedidos)) : DIAS_DEFECTO;

  const admin = createAdminClient();
  const respuestaAviso = (mensaje: string) => (
    <Marco>
      <Aviso>{mensaje}</Aviso>
    </Marco>
  );

  let marca: MarcaWidget | null = null;
  let barcosWidget: BarcoWidget[] = [];

  if (UUID_RE.test(agenciaId)) {
    // Modo agencia VIP: white-label con la flota de sus acuerdos firmados.
    const { data: agencia } = await admin
      .from('empresas')
      .select('id, nombre, brand_logo_url, brand_color, nivel_agente')
      .eq('id', agenciaId)
      .maybeSingle();
    if (!agencia || agencia.nivel_agente !== 'vip') return respuestaAviso(textos.soloVip);

    const { data: acuerdos } = await admin
      .from('acuerdos_agencia')
      .select('armador_id, flota_completa, barcos, firmado_armador_el, firmado_agencia_el')
      .eq('agencia_id', agencia.id);

    const firmados = (acuerdos ?? []).filter(
      (acuerdo) => Boolean(acuerdo.firmado_armador_el) && Boolean(acuerdo.firmado_agencia_el),
    );
    const empresasCubiertas = new Set<string>([agencia.id]);
    const barcosExplicitos = new Set<string>();
    for (const acuerdo of firmados) {
      if (acuerdo.flota_completa) {
        empresasCubiertas.add(acuerdo.armador_id);
      } else {
        for (const id of acuerdo.barcos ?? []) barcosExplicitos.add(id);
      }
    }

    const consultas = [
      admin.from('barcos').select(CAMPOS_BARCO).in('empresa_id', [...empresasCubiertas]),
    ];
    if (barcosExplicitos.size > 0) {
      consultas.push(admin.from('barcos').select(CAMPOS_BARCO).in('id', [...barcosExplicitos]));
    }
    const resultados = await Promise.all(consultas);
    const mapa = new Map<string, BarcoWidget>();
    for (const resultado of resultados) {
      for (const barco of (resultado.data ?? []) as BarcoWidget[]) mapa.set(barco.id, barco);
    }

    let flota = [...mapa.values()].sort((a, b) => a.nombre.localeCompare(b.nombre));
    if (barcoId) {
      flota = flota.filter((barco) => barco.id === barcoId);
      if (flota.length === 0) return respuestaAviso(textos.noEncontrado);
    }
    if (flota.length === 0) return respuestaAviso(textos.sinFlota);

    marca = { nombre: agencia.nombre, brand_logo_url: agencia.brand_logo_url, brand_color: agencia.brand_color };
    barcosWidget = flota;
  } else {
    // Modo clásico: un barco suelto o la flota de una empresa VIP.
    const empresaIdParam = UUID_RE.test(empresaParam) ? empresaParam : null;
    if (!barcoId && !(flotaCompleta && empresaIdParam)) return respuestaAviso(textos.faltaBarco);

    if (empresaIdParam) {
      const { data: empresa } = await admin
        .from('empresas')
        .select('id, nombre, brand_logo_url, brand_color, nivel_agente')
        .eq('id', empresaIdParam)
        .maybeSingle();
      if (!empresa || empresa.nivel_agente !== 'vip') return respuestaAviso(textos.soloVip);
      const { data: filas } = await admin
        .from('barcos')
        .select(CAMPOS_BARCO)
        .eq('empresa_id', empresa.id)
        .order('nombre', { ascending: true });
      let flota = (filas ?? []) as BarcoWidget[];
      if (barcoId) flota = flota.filter((barco) => barco.id === barcoId);
      if (flota.length === 0) return respuestaAviso(textos.noEncontrado);
      marca = { nombre: empresa.nombre, brand_logo_url: empresa.brand_logo_url, brand_color: empresa.brand_color };
      barcosWidget = flota;
    } else {
      const { data: barco, error: errorBarco } = await admin
        .from('barcos')
        .select(CAMPOS_BARCO)
        .eq('id', barcoId)
        .maybeSingle();
      if (errorBarco || !barco || !barco.empresa_id) return respuestaAviso(textos.noEncontrado);
      const { data: empresa } = await admin
        .from('empresas')
        .select('nombre, brand_logo_url, brand_color, nivel_agente')
        .eq('id', barco.empresa_id)
        .maybeSingle();
      if (!empresa || empresa.nivel_agente !== 'vip') return respuestaAviso(textos.soloVip);
      marca = { nombre: empresa.nombre, brand_logo_url: empresa.brand_logo_url, brand_color: empresa.brand_color };
      barcosWidget = [barco as BarcoWidget];
    }
  }

  if (!marca) return respuestaAviso(textos.soloVip);
  const marcaWidget: MarcaWidget = marca;
  const color = marcaWidget.brand_color || '#0ea5e9';
  const hoy = fechaMadrid(new Date());
  const hasta = sumarDias(hoy, dias);
  const ahoraIso = new Date().toISOString();
  const barcoIds = barcosWidget.map((barco) => barco.id);
  const empresaIds = [
    ...new Set(barcosWidget.map((barco) => barco.empresa_id).filter((id): id is string => Boolean(id))),
  ];

  const condicionesFranjas = ['empresa_id.is.null', ...empresaIds.map((id) => `empresa_id.eq.${id}`)].join(',');
  const [{ data: franjas }, { data: celdas }] = await Promise.all([
    admin
      .from('franjas_horarias')
      .select('empresa_id, clave, nombre, hora_inicio, hora_fin')
      .or(condicionesFranjas)
      .order('hora_inicio', { ascending: true }),
    admin
      .from('disponibilidad')
      .select('barco_id, fecha, clave_franja, estado, expires_at')
      .in('barco_id', barcoIds)
      .gte('fecha', hoy)
      .lte('fecha', hasta),
  ]);

  const franjasTodas = (franjas ?? []) as FranjaWidget[];
  const celdasTodas = (celdas ?? []) as CeldaWidget[];
  const fechas = Array.from({ length: dias }, (_, indice) => sumarDias(hoy, indice));
  const esFlota = barcosWidget.length > 1;

  const datosPorBarco = barcosWidget.map((barco) => {
    const franjasBarco = franjasTodas.filter(
      (franja) => franja.empresa_id === null || franja.empresa_id === barco.empresa_id,
    );
    const mapaCeldas = new Map<string, { estado: EstadoFranja; expira: string | null }>();
    for (const celda of celdasTodas) {
      if (celda.barco_id !== barco.id) continue;
      mapaCeldas.set(`${celda.fecha}|${celda.clave_franja}`, {
        estado: (celda.estado ?? 'disponible') as EstadoFranja,
        expira: celda.expires_at ?? null,
      });
    }
    const estadoDe = (fecha: string, clave: string): EstadoFranja => {
      const celda = mapaCeldas.get(`${fecha}|${clave}`);
      if (!celda) return 'disponible';
      // Un `tbc` caducado vuelve a mostrarse como libre.
      if (celda.estado === 'tbc' && celda.expira && celda.expira < ahoraIso) return 'disponible';
      return celda.estado;
    };
    const fueraDeServicio =
      barco.activo === false || (barco.estado_flota ? barco.estado_flota !== 'operativo' : false);
    return { barco, franjasBarco, fueraDeServicio, estadoDe };
  });

  const barcoUnico = barcosWidget.length === 1 ? barcosWidget[0] : null;
  const tituloCabecera = barcoUnico ? barcoUnico.nombre : marcaWidget.nombre;
  const subtituloCabecera = barcoUnico
    ? `${marcaWidget.nombre}${barcoUnico.capacidad ? ` · ${barcoUnico.capacidad} ${textos.pasajeros}` : ''}`
    : `${textos.flotaTitulo} · ${barcosWidget.length}`;

  return (
    <Marco>
      <header className="flex items-center gap-3 border-b border-slate-200 px-6 py-4">
        {marcaWidget.brand_logo_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={marcaWidget.brand_logo_url}
            alt={marcaWidget.nombre}
            className="h-10 w-auto max-w-[160px] object-contain"
          />
        ) : (
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-sm font-black text-white"
            style={{ backgroundColor: color }}
          >
            {marcaWidget.nombre.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold" style={{ color }}>
            {tituloCabecera}
          </h1>
          <p className="truncate text-xs text-slate-500">{subtituloCabecera}</p>
        </div>
        <span className="ml-auto shrink-0 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-500">
          {dias} {textos.dias}
        </span>
      </header>

      {datosPorBarco.map(({ barco, franjasBarco, fueraDeServicio, estadoDe }, indice) => (
        <section key={barco.id} className={indice > 0 ? 'border-t border-slate-200' : undefined}>
          {esFlota ? (
            <div className="flex flex-wrap items-baseline gap-2 px-6 pt-4">
              <h2 className="text-sm font-semibold" style={{ color }}>
                {barco.nombre}
              </h2>
              {barco.capacidad ? (
                <span className="text-[11px] text-slate-400">
                  {barco.capacidad} {textos.pasajeros}
                </span>
              ) : null}
            </div>
          ) : null}

          {fueraDeServicio ? (
            <p className="mx-6 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {textos.noOperativa}
            </p>
          ) : null}

          {franjasBarco.length === 0 ? (
            <Aviso>{textos.sinFranjas}</Aviso>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80">
                    <th className="sticky left-0 z-10 min-w-[92px] border-b border-slate-200 bg-slate-50/95 px-3 py-2 text-left font-semibold text-slate-500">
                      {textos.fecha}
                    </th>
                    {franjasBarco.map((franja) => (
                      <th
                        key={franja.clave}
                        className="border-b border-slate-200 px-2 py-2 text-center font-semibold text-slate-500"
                      >
                        <span className="block whitespace-nowrap text-[11px] leading-tight text-slate-700">
                          {nombreFranja(franja.nombre, idioma)}
                        </span>
                        <span className="block text-[10px] font-normal leading-tight">
                          {recortarHora(franja.hora_inicio)}–{recortarHora(franja.hora_fin)}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {fechas.map((fecha) => (
                    <tr key={fecha}>
                      <th
                        scope="row"
                        className="sticky left-0 z-10 whitespace-nowrap border-b border-slate-100 bg-white px-3 py-1.5 text-left font-semibold text-slate-700"
                      >
                        {formatearDia(fecha, idioma)}
                      </th>
                      {franjasBarco.map((franja) => {
                        const estado = estadoDe(fecha, franja.clave);
                        const estilo = ESTILO_ESTADO[estado];
                        const textosEstado = estilo[idioma];
                        return (
                          <td
                            key={`${fecha}-${franja.clave}`}
                            className="border-b border-slate-100 px-1.5 py-1.5 text-center"
                          >
                            <span
                              title={textosEstado.etiqueta}
                              className={`inline-block w-full whitespace-nowrap rounded-md px-1.5 py-1 text-[10px] font-bold ${estilo.clase}`}
                            >
                              {textosEstado.texto}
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
        </section>
      ))}

      <footer className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200 bg-slate-50/60 px-6 py-3 text-[10px] text-slate-400">
        {ORDEN_ESTADOS.map((estado) => (
          <span key={estado} className="inline-flex items-center gap-1">
            <span
              className={`h-2 w-2 rounded-full border border-current ${ESTILO_ESTADO[estado].clase}`}
              aria-hidden="true"
            />
            {ESTILO_ESTADO[estado][idioma].etiqueta}
          </span>
        ))}
        <span className="ml-auto">{textos.pie}</span>
      </footer>
    </Marco>
  );
}




