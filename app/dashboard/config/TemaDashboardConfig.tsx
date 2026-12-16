"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Anchor, CheckCircle2, LoaderCircle, Paintbrush, Save } from "lucide-react";
import { toast } from "sonner";
import { guardarTemaDashboard, obtenerTemaDashboardActiva } from "@/app/actions/captacion";
import {
  ESTILOS_DASHBOARD,
  PALETAS_DASHBOARD,
  coloresEfectivosTema,
  paletaDashboardPorValor,
  type EstiloDashboard,
  type PaletaDashboard,
  type TemaDashboard,
} from "@/utils/tema-dashboard";

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

/**
 * Tema visual del panel por empresa (Fase 10). Se guarda en
 * `empresas.captacion_visual.tema_dashboard` y se aplica al shell del
 * dashboard mediante variables CSS (`--lux-sidebar/--lux-primary/--lux-accent`).
 * La vista previa reproduce en miniatura sidebar, KPI y botón con los colores
 * efectivos, sin aplicar nada hasta guardar.
 */
export default function TemaDashboardConfig() {
  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [nombre, setNombre] = useState("");
  const [paleta, setPaleta] = useState<PaletaDashboard>("superyacht_clasico");
  const [estilo, setEstilo] = useState<EstiloDashboard>("editorial_cristal");
  const [colorSidebar, setColorSidebar] = useState("#071A2F");
  const [colorPrimario, setColorPrimario] = useState("#0284C7");
  const [colorAcento, setColorAcento] = useState("#C59B27");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  const cargar = useCallback(async () => {
    const resultado = await obtenerTemaDashboardActiva();
    if (!resultado.ok) {
      setPuedeGestionar(false);
      setCargando(false);
      return;
    }
    const tema = resultado.data.temaDashboard;
    setPuedeGestionar(true);
    setNombre(resultado.data.empresaNombre);
    setPaleta(tema.paleta);
    setEstilo(tema.estilo);
    setColorSidebar(tema.color_sidebar);
    setColorPrimario(tema.color_primario);
    setColorAcento(tema.color_acento);
    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => { await cargar(); };
    void cargarInicial();
  }, [cargar]);

  const temaPrevia = useMemo<TemaDashboard>(
    () => ({
      paleta,
      estilo,
      color_sidebar: colorSidebar,
      color_primario: colorPrimario,
      color_acento: colorAcento,
    }),
    [paleta, estilo, colorSidebar, colorPrimario, colorAcento]
  );

  const colores = useMemo(() => coloresEfectivosTema(temaPrevia), [temaPrevia]);
  const esPersonalizada = paleta === "personalizada";

  const alCambiarPaleta = (valor: PaletaDashboard) => {
    setPaleta(valor);
    setGuardado(false);
    if (valor !== "personalizada") {
      const defecto = paletaDashboardPorValor(valor);
      setColorSidebar(defecto.sidebar);
      setColorPrimario(defecto.primario);
      setColorAcento(defecto.acento);
    }
  };

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando || cargando) return;
    setGuardando(true);
    setError(null);
    setGuardado(false);
    const resultado = await guardarTemaDashboard(temaPrevia);
    setGuardando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      toast.error(resultado.error);
      return;
    }
    setGuardado(true);
    toast.success("Tema del panel guardado");
    await cargar();
  };

  if (cargando || !puedeGestionar) return null;

  const radioTarjeta = estilo === "compacto_ejecutivo" ? "rounded-lg" : "rounded-xl";
  const fondoKpi =
    estilo === "editorial_cristal"
      ? "bg-white/85 shadow-sm ring-1 ring-slate-900/8 backdrop-blur"
      : estilo === "solido_elevado"
        ? "bg-white shadow ring-1 ring-slate-900/12"
        : "bg-white ring-1 ring-slate-900/8";

  return (
    <section data-seccion-tour="tema-panel" className="card-luxury relative min-w-0 overflow-x-clip rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-champagne via-lux-turquoise to-transparent" />
      <div className="border-b border-slate-900/8 p-5 md:p-6">
        <p className="lux-eyebrow text-lux-champagne">Panel interno · Solo tu empresa</p>
        <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
          <Paintbrush size={18} className="text-lux-sea" /> Tema del panel
        </h2>
        <p className="mt-1 text-xs text-slate-500 md:text-sm">
          Elige paleta y estilo para el dashboard de {nombre || "tu empresa"}. Se aplica a la sidebar, los acentos y los botones; el resto de usuarios de la empresa lo ve igual.
        </p>
      </div>

      <div className="grid gap-6 p-5 md:p-6 xl:grid-cols-[minmax(0,1fr)_minmax(320px,400px)] xl:items-start">
        <form onSubmit={guardar} className="space-y-4">
          <div>
            <label className={ETIQUETA} htmlFor="tema-paleta">Paleta de colores</label>
            <select id="tema-paleta" value={paleta} onChange={(e) => alCambiarPaleta(e.target.value as PaletaDashboard)} className={CAMPO}>
              {PALETAS_DASHBOARD.map((p) => (
                <option key={p.valor} value={p.valor}>{p.etiqueta}</option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-slate-400">{paletaDashboardPorValor(paleta).descripcion}</p>
          </div>

          <div>
            <label className={ETIQUETA} htmlFor="tema-estilo">Estilo del panel</label>
            <select id="tema-estilo" value={estilo} onChange={(e) => { setEstilo(e.target.value as EstiloDashboard); setGuardado(false); }} className={CAMPO}>
              {ESTILOS_DASHBOARD.map((p) => (
                <option key={p.valor} value={p.valor}>{p.etiqueta}</option>
              ))}
            </select>
            <p className="mt-1.5 text-[11px] text-slate-400">{ESTILOS_DASHBOARD.find((p) => p.valor === estilo)?.descripcion}</p>
          </div>

          <fieldset disabled={!esPersonalizada} className={esPersonalizada ? "" : "pointer-events-none opacity-50"}>
            <legend className={ETIQUETA}>Colores personalizados</legend>
            <div className="grid gap-4 sm:grid-cols-3">
              <ColorTema id="tema-sidebar" etiqueta="Sidebar" valor={colorSidebar} alCambiar={(v) => { setColorSidebar(v); setGuardado(false); }} />
              <ColorTema id="tema-primario" etiqueta="Primario" valor={colorPrimario} alCambiar={(v) => { setColorPrimario(v); setGuardado(false); }} />
              <ColorTema id="tema-acento" etiqueta="Acento" valor={colorAcento} alCambiar={(v) => { setColorAcento(v); setGuardado(false); }} />
            </div>
            {!esPersonalizada ? (
              <p className="mt-1.5 text-[11px] text-slate-400">Elige «Personalizada» para editar estos tres colores.</p>
            ) : null}
          </fieldset>

          {error ? (
            <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{error}</p>
          ) : null}
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              {guardado ? <><CheckCircle2 size={13} className="text-emerald-600" /> Tema guardado</> : "Se aplica al instante en todo el panel de tu empresa."}
            </p>
            <button type="submit" disabled={guardando} className="btn-lux sm:w-auto">
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Guardar tema
            </button>
          </div>
        </form>

        <aside className="xl:sticky xl:top-6" aria-label="Vista previa del tema">
          <p className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">Vista previa</p>
          <div className="overflow-hidden rounded-2xl border border-slate-900/10 bg-lux-mist shadow-sm">
            <div className="flex min-h-[220px]">
              <div className="w-28 shrink-0 p-3 text-white" style={{ backgroundColor: colores.sidebar }}>
                <div className="flex items-center gap-1.5">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg text-white" style={{ backgroundColor: colores.primario }}>
                    <Anchor size={13} />
                  </span>
                  <p className="truncate font-display text-xs font-semibold">THE TRIBE</p>
                </div>
                <div className="mt-1.5 h-[2px] w-8 rounded-full" style={{ backgroundColor: colores.acento }} />
                <div className="mt-3 space-y-1.5 text-[10px] font-medium">
                  <p className="rounded-md bg-white/15 px-2 py-1">Inicio</p>
                  <p className="px-2 py-1 opacity-70">Propuestas</p>
                  <p className="px-2 py-1 opacity-70">Flota</p>
                  <p className="px-2 py-1 opacity-70">Configuración</p>
                </div>
              </div>
              <div className="min-w-0 flex-1 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-bold text-lux-ink">{nombre || "Tu empresa"}</p>
                  <span className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white" style={{ backgroundColor: colores.acento }}>
                    {paletaDashboardPorValor(paleta).etiqueta}
                  </span>
                </div>
                <div className={`${radioTarjeta} ${fondoKpi} mt-3 p-3`}>
                  <p className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: colores.acento }}>Ingresos del mes</p>
                  <p className="font-display text-lg font-semibold text-lux-ink">12.450 €</p>
                  <p className="text-[10px] text-slate-500">3 reservas confirmadas</p>
                </div>
                <div className={`${radioTarjeta} mt-2 flex h-8 items-center justify-center text-xs font-bold text-white`} style={{ backgroundColor: colores.primario }}>
                  Nueva propuesta
                </div>
                <p className="mt-2 text-center text-[10px] text-slate-400">Sin guardar: así se verá tu panel.</p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}

function ColorTema({ id, etiqueta, valor, alCambiar }: { id: string; etiqueta: string; valor: string; alCambiar: (valor: string) => void }) {
  return (
    <div>
      <label className={ETIQUETA} htmlFor={id}>{etiqueta}</label>
      <div className="flex items-center gap-2">
        <input id={id} type="color" value={valor} onChange={(e) => alCambiar(e.target.value)} className="h-11 w-14 shrink-0 cursor-pointer rounded-xl border border-slate-900/12 bg-white p-1" />
        <input value={valor} onChange={(e) => alCambiar(e.target.value)} maxLength={9} className={CAMPO} aria-label={`${etiqueta} en hexadecimal`} />
      </div>
    </div>
  );
}

