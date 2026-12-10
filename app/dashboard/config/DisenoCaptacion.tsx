"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, LoaderCircle, Palette, Save } from "lucide-react";
import { toast } from "sonner";
import { guardarDisenoCaptacion, obtenerDisenoCaptacionActiva } from "@/app/actions/captacion";
import { parsearCaptacionVisual, PALETAS_CAPTACION, type PaletaCaptacion } from "@/utils/captacion-visual";

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

/**
 * Personalizador visual de captación (Fase 9, v3 §5.2 paso 1).
 * Edita `empresas.captacion_visual`; solo se muestra si la empresa activa es agencia.
 */
export default function DisenoCaptacion() {
  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [nombre, setNombre] = useState("");
  const [hero, setHero] = useState("");
  const [galeria, setGaleria] = useState("");
  const [titulo, setTitulo] = useState("");
  const [subtitulo, setSubtitulo] = useState("");
  const [paleta, setPaleta] = useState<PaletaCaptacion>("marfil_oro");
  const [primario, setPrimario] = useState("#0284C7");
  const [acento, setAcento] = useState("#C59B27");
  const [estilo, setEstilo] = useState<"cristal" | "solido" | "editorial">("cristal");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const resultado = await obtenerDisenoCaptacionActiva();
    if (!resultado.ok) { setPuedeGestionar(false); setCargando(false); return; }
    const visual = parsearCaptacionVisual(resultado.data.captacionVisual);
    setPuedeGestionar(true);
    setNombre(resultado.data.empresaNombre);
    setHero(visual.hero_imagen_url ?? "");
    setGaleria(visual.galeria_urls.join("\n"));
    setTitulo(visual.titulo_hero);
    setSubtitulo(visual.subtitulo_hero);
    setPaleta(visual.paleta);
    setPrimario(visual.color_primario);
    setAcento(visual.color_acento);
    setEstilo(visual.estilo_tarjeta);
    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando) return;
    setGuardando(true); setError(null); setGuardado(false);
    const resultado = await guardarDisenoCaptacion({
      hero_imagen_url: hero,
      galeria_urls: galeria.split(/[\n,]+/).map((url) => url.trim()).filter(Boolean),
      titulo_hero: titulo,
      subtitulo_hero: subtitulo,
      paleta,
      color_primario: primario,
      color_acento: acento,
      estilo_tarjeta: estilo,
    });
    setGuardando(false);
    if (!resultado.ok) { setError(resultado.error); toast.error(resultado.error); return; }
    setGuardado(true); toast.success("Diseño de captación guardado");
    await cargar();
  };

  if (cargando || !puedeGestionar) return null;
  return (
    <section className="card-luxury relative overflow-hidden rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-champagne via-lux-turquoise to-transparent" />
      <div className="border-b border-slate-900/8 p-5 md:p-6">
        <p className="lux-eyebrow text-lux-champagne">Formulario público · /inquire</p>
        <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl"><Palette size={18} className="text-lux-sea" /> Personalizador visual de captación</h2>
        <p className="mt-1 text-xs text-slate-500 md:text-sm">Imagen Hero, fotos, titular y paleta de {nombre || "tu agencia"}. Vacío = diseño por defecto.</p>
      </div>
      <form onSubmit={guardar} className="space-y-4 p-5 md:p-6">
        <div>
          <label className={ETIQUETA} htmlFor="captacion-hero">Imagen Hero (URL pública)</label>
          <input id="captacion-hero" value={hero} onChange={(e) => setHero(e.target.value)} placeholder="https://…/hero.jpg" className={CAMPO} />
        </div>
        <div>
          <label className={ETIQUETA} htmlFor="captacion-galeria">Fotos de la galería (una URL por línea)</label>
          <textarea id="captacion-galeria" value={galeria} onChange={(e) => setGaleria(e.target.value)} rows={4} placeholder={"https://…/foto1.jpg\nhttps://…/foto2.jpg"} className={`${CAMPO} resize-y`} />
        </div>
        <div>
          <label className={ETIQUETA} htmlFor="captacion-titulo">Titular Hero</label>
          <input id="captacion-titulo" value={titulo} onChange={(e) => setTitulo(e.target.value)} maxLength={160} className={CAMPO} />
        </div>
        <div>
          <label className={ETIQUETA} htmlFor="captacion-subtitulo">Subtítulo Hero</label>
          <textarea id="captacion-subtitulo" value={subtitulo} onChange={(e) => setSubtitulo(e.target.value)} maxLength={320} rows={3} className={`${CAMPO} resize-y`} />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={ETIQUETA} htmlFor="captacion-paleta">Paleta de colores</label>
            <select id="captacion-paleta" value={paleta} onChange={(e) => setPaleta(e.target.value as PaletaCaptacion)} className={CAMPO}>
              {PALETAS_CAPTACION.map((p) => <option key={p.valor} value={p.valor}>{p.etiqueta}</option>)}
            </select>
          </div>
          <div>
            <label className={ETIQUETA} htmlFor="captacion-estilo">Estilo de tarjeta</label>
            <select id="captacion-estilo" value={estilo} onChange={(e) => setEstilo(e.target.value as typeof estilo)} className={CAMPO}>
              <option value="cristal">Cristal</option><option value="solido">Sólido</option><option value="editorial">Editorial</option>
            </select>
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <ColorCampo id="captacion-primario" etiqueta="Color primario" valor={primario} alCambiar={setPrimario} />
          <ColorCampo id="captacion-acento" etiqueta="Color de acento" valor={acento} alCambiar={setAcento} />
        </div>
        {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{error}</p> : null}
        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            {guardado ? <><CheckCircle2 size={13} className="text-emerald-600" /> Diseño guardado</> : "Se aplica al instante en /inquire."}
          </p>
          <button type="submit" disabled={guardando} className="btn-lux sm:w-auto">
            {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Guardar diseño
          </button>
        </div>
      </form>
    </section>
  );
}

function ColorCampo({ id, etiqueta, valor, alCambiar }: { id: string; etiqueta: string; valor: string; alCambiar: (valor: string) => void }) {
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
