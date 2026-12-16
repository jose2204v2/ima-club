"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Anchor,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  ImagePlus,
  Images,
  LoaderCircle,
  Palette,
  RefreshCw,
  Save,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/utils/client";
import { guardarDisenoCaptacion, obtenerDisenoCaptacionActiva } from "@/app/actions/captacion";
import {
  MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO,
  claseSuperficieTarjeta,
  esUrlDeVideo,
  parsearCaptacionVisual,
  resolverDisenoPropuesta,
  PALETAS_CAPTACION,
  type EstiloTarjetaCaptacion,
  type HeroMediaTipo,
  type PaletaCaptacion,
} from "@/utils/captacion-visual";
import {
  ES_VIDEO,
  MIME_POR_TIPO,
  TIPOS_HERO,
  TIPOS_IMAGEN,
  extensionSegura,
  validarArchivoSeguro,
  TAMANO_MAXIMO_IMAGEN_BYTES,
  TAMANO_MAXIMO_VIDEO_BYTES,
  type TipoArchivoSeguro,
} from "@/utils/archivos-seguros";
import { formatearEuros } from "@/app/client/[id]/formato";

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

const BUCKET = "barcos-media";
const TAMANO_MAXIMO = TAMANO_MAXIMO_IMAGEN_BYTES; // 25 MB imágenes (Bloque D; bucket 50 MiB)
const TAMANO_MAXIMO_HERO = TAMANO_MAXIMO_VIDEO_BYTES; // 50 MB vídeo Hero (Bloque D)
const MAX_GALERIA = 8;

/** Glifo de WhatsApp (lucide no incluye iconos de marca): mismo SVG que el portal. */
function WhatsappIcono({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.966 1.164-.198.199-.396.223-.693.075-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.019-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.05-.52-.099-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.999-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0 0 20.463 3.488" />
    </svg>
  );
}

type PestanaPrevia = "captacion" | "propuesta";

function rutaEnBucket(url: string, bucket = BUCKET): string | null {
  const marcador = `/object/public/${bucket}/`;
  const indice = url.indexOf(marcador);
  if (indice === -1) return null;
  return decodeURIComponent(url.slice(indice + marcador.length).split("?")[0]);
}

function nombreCortoDeUrl(url: string): string {
  try {
    const ruta = rutaEnBucket(url);
    return ruta ? ruta.split("/").pop() ?? url : url;
  } catch {
    return url;
  }
}

/**
 * Personalizador visual de captación (Fase 9, v3 §5.2 paso 1) + ampliación.
 * Edita `empresas.captacion_visual`; solo si la empresa activa es agencia.
 * Subida directa a `barcos-media/<auth.uid()>/captacion/…` con Magic Bytes y
 * vista previa en vivo de captación y de la página de propuesta/pago.
 */
export default function DisenoCaptacion() {
  const supabase = useMemo(() => createClient(), []);
  const inputHero = useRef<HTMLInputElement>(null);
  const inputGaleria = useRef<HTMLInputElement>(null);
  const inputPropuesta = useRef<HTMLInputElement>(null);

  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [nombre, setNombre] = useState("");
  const [hero, setHero] = useState("");
  const [heroMediaTipo, setHeroMediaTipo] = useState<HeroMediaTipo>("imagen");
  const [galeria, setGaleria] = useState<string[]>([]);
  // Maqueta de carrusel en la preview de propuesta (Fase 10).
  const [indiceCarruselPrevia, setIndiceCarruselPrevia] = useState(0);
  const [titulo, setTitulo] = useState("");
  const [subtitulo, setSubtitulo] = useState("");
  const [paleta, setPaleta] = useState<PaletaCaptacion>("marfil_oro");
  const [primario, setPrimario] = useState("#0284C7");
  const [acento, setAcento] = useState("#C59B27");
  const [estilo, setEstilo] = useState<EstiloTarjetaCaptacion>("cristal");
  const [aplicarEnPropuesta, setAplicarEnPropuesta] = useState(true);
  const [mensajePropuesta, setMensajePropuesta] = useState(MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO);
  const [imagenPropuesta, setImagenPropuesta] = useState("");
  const [pestana, setPestana] = useState<PestanaPrevia>("captacion");
  const [subiendo, setSubiendo] = useState<string | null>(null);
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
    setHeroMediaTipo(visual.hero_media_tipo);
    setGaleria(visual.galeria_urls);
    setTitulo(visual.titulo_hero);
    setSubtitulo(visual.subtitulo_hero);
    setPaleta(visual.paleta);
    setPrimario(visual.color_primario);
    setAcento(visual.color_acento);
    setEstilo(visual.estilo_tarjeta);
    setAplicarEnPropuesta(visual.aplicar_en_propuesta);
    setMensajePropuesta(visual.mensaje_cabecera_propuesta);
    setImagenPropuesta(visual.imagen_cabecera_propuesta_url ?? "");
    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => { await cargar(); };
    void cargarInicial();
  }, [cargar]);
  const subirUnArchivo = useCallback(
    async (
      archivo: File,
      carpeta: string,
      opciones: { tiposPermitidos: TipoArchivoSeguro[]; tamanoMaximo: number }
    ): Promise<{ url: string; tipo: TipoArchivoSeguro } | null> => {
      const revision = await validarArchivoSeguro(archivo, {
        tiposPermitidos: opciones.tiposPermitidos,
        tamanoMaximo: opciones.tamanoMaximo,
      });
      if (!revision.ok) {
        setError(revision.error);
        toast.error(revision.error);
        return null;
      }
      const { tipo } = revision;
      const { data: sesion } = await supabase.auth.getUser();
      const authId = sesion?.user?.id;
      if (!authId) {
        const mensaje = "Sesión no válida: vuelve a iniciar sesión.";
        setError(mensaje);
        toast.error(mensaje);
        return null;
      }
      const ruta = `${authId}/captacion/${carpeta}-${crypto.randomUUID()}.${extensionSegura(tipo)}`;
      const { error: errorSubida } = await supabase.storage.from(BUCKET).upload(ruta, archivo, {
        cacheControl: "3600",
        upsert: false,
        contentType: MIME_POR_TIPO[tipo],
      });
      if (errorSubida) {
        setError(errorSubida.message);
        toast.error("No se pudo subir la imagen: " + errorSubida.message);
        return null;
      }
      const { data: publica } = supabase.storage.from(BUCKET).getPublicUrl(ruta);
      return { url: publica.publicUrl, tipo };
    },
    [supabase]
  );

  const quitarDeStorageSiEsDelBucket = useCallback(
    async (url: string | null | undefined) => {
      if (!url) return;
      const ruta = rutaEnBucket(url);
      if (ruta) await supabase.storage.from(BUCKET).remove([ruta]);
    },
    [supabase]
  );

  const alCambiarHero = async (archivo: File) => {
    setError(null);
    setSubiendo("hero");
    const subida = await subirUnArchivo(archivo, "hero", {
      tiposPermitidos: TIPOS_HERO,
      // Bloque D: imagen Hero ≤25 MB, vídeo Hero ≤50 MB (por MIME declarado;
      // el contenido real se valida con Magic Bytes en subirUnArchivo).
      tamanoMaximo: archivo.type.startsWith("video/") ? TAMANO_MAXIMO_HERO : TAMANO_MAXIMO,
    });
    if (subida) {
      await quitarDeStorageSiEsDelBucket(hero || null);
      setHero(subida.url);
      const esVideo = ES_VIDEO[subida.tipo];
      setHeroMediaTipo(esVideo ? "video" : "imagen");
      setGuardado(false);
      toast.success(esVideo ? "Vídeo Hero subido" : "Imagen Hero subida");
    }
    setSubiendo(null);
  };

  const alCambiarImagenPropuesta = async (archivo: File) => {
    setError(null);
    setSubiendo("propuesta");
    const subida = await subirUnArchivo(archivo, "propuesta", {
      tiposPermitidos: TIPOS_IMAGEN,
      tamanoMaximo: TAMANO_MAXIMO,
    });
    if (subida) {
      await quitarDeStorageSiEsDelBucket(imagenPropuesta || null);
      setImagenPropuesta(subida.url);
      setGuardado(false);
      toast.success("Imagen de la propuesta subida");
    }
    setSubiendo(null);
  };

  const alCambiarGaleria = async (archivos: FileList | null) => {
    if (!archivos || archivos.length === 0) return;
    setError(null);
    const lista = Array.from(archivos);
    const hueco = MAX_GALERIA - galeria.length;
    if (lista.length > hueco) {
      const mensaje = `La galería admite máximo ${MAX_GALERIA} fotos. Se subirán las primeras ${hueco}.`;
      setError(mensaje);
      toast.warning(mensaje);
    }
    const seleccionados = lista.slice(0, Math.max(hueco, 0));
    if (seleccionados.length === 0) return;
    setSubiendo("galeria");
    const urls: string[] = [];
    for (const archivo of seleccionados) {
      const subida = await subirUnArchivo(archivo, "galeria", {
        tiposPermitidos: TIPOS_IMAGEN,
        tamanoMaximo: TAMANO_MAXIMO,
      });
      if (subida) urls.push(subida.url);
    }
    setSubiendo(null);
    if (urls.length > 0) {
      setGaleria((previas) => [...previas, ...urls].slice(0, MAX_GALERIA));
      setGuardado(false);
      toast.success(urls.length === 1 ? "Foto añadida" : `${urls.length} fotos añadidas`);
    }
  };

  const eliminarHero = async () => {
    await quitarDeStorageSiEsDelBucket(hero || null);
    setHero("");
    setHeroMediaTipo("imagen");
    setGuardado(false);
  };

  const eliminarImagenPropuesta = async () => {
    await quitarDeStorageSiEsDelBucket(imagenPropuesta || null);
    setImagenPropuesta("");
    setGuardado(false);
  };

  const eliminarDeGaleria = async (indice: number) => {
    const url = galeria[indice];
    setGaleria((previas) => previas.filter((_, posicion) => posicion !== indice));
    setGuardado(false);
    await quitarDeStorageSiEsDelBucket(url);
  };

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando || subiendo) return;
    setGuardando(true);
    setError(null);
    setGuardado(false);
    const resultado = await guardarDisenoCaptacion({
      hero_imagen_url: hero,
      hero_media_tipo: heroMediaTipo,
      galeria_urls: galeria,
      titulo_hero: titulo,
      subtitulo_hero: subtitulo,
      paleta,
      color_primario: primario,
      color_acento: acento,
      estilo_tarjeta: estilo,
      aplicar_en_propuesta: aplicarEnPropuesta,
      mensaje_cabecera_propuesta: mensajePropuesta,
      imagen_cabecera_propuesta_url: imagenPropuesta,
    });
    setGuardando(false);
    if (!resultado.ok) { setError(resultado.error); toast.error(resultado.error); return; }
    setGuardado(true);
    toast.success("Diseño guardado");
    await cargar();
  };

  const visualPrevia = useMemo(
    () =>
      parsearCaptacionVisual({
        hero_imagen_url: hero || null,
        hero_media_tipo: heroMediaTipo,
        galeria_urls: galeria,
        titulo_hero: titulo,
        subtitulo_hero: subtitulo,
        paleta,
        color_primario: primario,
        color_acento: acento,
        estilo_tarjeta: estilo,
        aplicar_en_propuesta: aplicarEnPropuesta,
        mensaje_cabecera_propuesta: mensajePropuesta,
        imagen_cabecera_propuesta_url: imagenPropuesta || null,
      }),
    [hero, heroMediaTipo, galeria, titulo, subtitulo, paleta, primario, acento, estilo, aplicarEnPropuesta, mensajePropuesta, imagenPropuesta]
  );

  const disenoPropuestaPrevia = useMemo(
    () => resolverDisenoPropuesta(visualPrevia, primario),
    [visualPrevia, primario]
  );

  if (cargando || !puedeGestionar) return null;

  const claseTarjetaPrevia = claseSuperficieTarjeta(estilo);
  const fondoPrevia = `linear-gradient(90deg, ${primario}, ${acento})`;

  return (
    <section data-seccion-tour="diseno-captacion" className="card-luxury relative min-w-0 overflow-x-clip rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-champagne via-lux-turquoise to-transparent" />
      <div className="border-b border-slate-900/8 p-5 md:p-6">
        <p className="lux-eyebrow text-lux-champagne">Formulario público · /inquire y propuesta · /client</p>
        <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
          <Palette size={18} className="text-lux-sea" /> Personalizador visual de captación
        </h2>
        <p className="mt-1 text-xs text-slate-500 md:text-sm">
          Sube las fotos directamente, elige titular y paleta de {nombre || "tu agencia"} y mira en vivo cómo verán el formulario y la propuesta. Vacío = diseño por defecto.
        </p>
      </div>

      <div className="grid gap-6 p-5 md:p-6 xl:grid-cols-[minmax(0,1fr)_minmax(340px,420px)] xl:items-start">
        <form onSubmit={guardar} className="space-y-4">
          <div>
            <span className={ETIQUETA}>Hero: imagen o vídeo</span>
            <div className="mb-2 grid grid-cols-2 gap-1 rounded-full border border-slate-900/10 bg-white p-1" role="tablist" aria-label="Tipo de Hero">
              <button type="button" role="tab" aria-selected={heroMediaTipo === "imagen" && !esUrlDeVideo(hero)} onClick={() => setHeroMediaTipo("imagen")} className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${heroMediaTipo === "imagen" && !esUrlDeVideo(hero) ? "bg-lux-navy text-white shadow" : "text-slate-600 hover:text-lux-ink"}`}>
                <ImagePlus size={12} /> Imagen
              </button>
              <button type="button" role="tab" aria-selected={heroMediaTipo === "video" || esUrlDeVideo(hero)} onClick={() => setHeroMediaTipo("video")} className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${heroMediaTipo === "video" || esUrlDeVideo(hero) ? "bg-lux-navy text-white shadow" : "text-slate-600 hover:text-lux-ink"}`}>
                <Video size={12} /> Vídeo
              </button>
            </div>
            <input
              ref={inputHero}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
              className="hidden"
              onChange={(evento) => {
                const archivo = evento.target.files?.[0];
                evento.target.value = "";
                if (archivo) void alCambiarHero(archivo);
              }}
            />
            {hero ? (
              <div className="relative overflow-hidden rounded-2xl ring-1 ring-slate-900/10">
                {heroMediaTipo === "video" || esUrlDeVideo(hero) ? (
                  <video src={hero} autoPlay muted loop playsInline className="h-44 w-full object-cover" aria-label="Vídeo Hero de captación" />
                ) : (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={hero} alt="Imagen Hero de captación" className="h-44 w-full object-cover" />
                  </>
                )}
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-slate-950/70 to-transparent px-3 pb-2.5 pt-8">
                  <span className="truncate text-[11px] font-medium text-white">{nombreCortoDeUrl(hero)}</span>
                  <span className="flex shrink-0 gap-1.5">
                    <button type="button" onClick={() => inputHero.current?.click()} disabled={subiendo !== null} className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] font-bold text-lux-ink transition hover:bg-white disabled:opacity-50">
                      <RefreshCw size={12} /> Reemplazar
                    </button>
                    <button type="button" onClick={() => void eliminarHero()} disabled={subiendo !== null} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-500 disabled:opacity-50">
                      <Trash2 size={12} /> Eliminar
                    </button>
                  </span>
                </div>
                {subiendo === "hero" ? <div className="absolute inset-0 flex items-center justify-center bg-white/60"><LoaderCircle size={22} className="animate-spin text-lux-sea" /></div> : null}
              </div>
            ) : (
              <button type="button" onClick={() => inputHero.current?.click()} disabled={subiendo !== null} className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-lux-turquoise/50 bg-lux-turquoise/5 px-4 py-8 text-center transition hover:border-lux-turquoise hover:bg-lux-turquoise/10 disabled:opacity-50">
                {subiendo === "hero" ? <LoaderCircle size={26} className="animate-spin text-lux-sea" /> : heroMediaTipo === "video" ? <Video size={26} className="text-lux-sea" /> : <ImagePlus size={26} className="text-lux-sea" />}
                <span className="text-sm font-bold text-lux-ink">{heroMediaTipo === "video" ? "Subir vídeo Hero" : "Subir imagen Hero"}</span>
                <span className="text-xs text-slate-500">Imagen: JPG, PNG, WEBP o AVIF hasta 25 MB · Vídeo: MP4 o WEBM hasta 50 MB · se valida el contenido real</span>
              </button>
            )}
          </div>

          <div>
            <input
              ref={inputGaleria}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(evento) => {
                void alCambiarGaleria(evento.target.files);
                evento.target.value = "";
              }}
            />
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className={ETIQUETA}>Fotos de la galería</span>
              <span className="text-[11px] font-medium text-slate-400">{galeria.length}/{MAX_GALERIA}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {galeria.map((url, indice) => (
                <div key={`${url}-${indice}`} className="group relative overflow-hidden rounded-xl ring-1 ring-slate-900/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Foto ${indice + 1} de la galería`} className="h-20 w-full object-cover" />
                  <button type="button" aria-label={`Eliminar foto ${indice + 1}`} onClick={() => void eliminarDeGaleria(indice)} disabled={subiendo !== null} className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-rose-600 text-white shadow transition hover:bg-rose-500 disabled:opacity-50">
                    <X size={13} />
                  </button>
                </div>
              ))}
              {galeria.length < MAX_GALERIA ? (
                <button type="button" onClick={() => inputGaleria.current?.click()} disabled={subiendo !== null} className="flex h-20 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-lux-turquoise/50 bg-lux-turquoise/5 text-lux-sea transition hover:border-lux-turquoise hover:bg-lux-turquoise/10 disabled:opacity-50">
                  {subiendo === "galeria" ? <LoaderCircle size={18} className="animate-spin" /> : <Images size={18} />}
                  <span className="text-[10px] font-bold uppercase tracking-wider">Añadir</span>
                </button>
              ) : null}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">Puedes elegir varias a la vez. Al eliminar una foto también se borra del almacenamiento.</p>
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
              <select id="captacion-estilo" value={estilo} onChange={(e) => setEstilo(e.target.value as EstiloTarjetaCaptacion)} className={CAMPO}>
                <option value="cristal">Cristal</option><option value="solido">Sólido</option><option value="editorial">Editorial</option>
              </select>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorCampo id="captacion-primario" etiqueta="Color primario" valor={primario} alCambiar={setPrimario} />
            <ColorCampo id="captacion-acento" etiqueta="Color de acento" valor={acento} alCambiar={setAcento} />
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-900/8 bg-slate-50/70 p-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-bold text-lux-ink">Aplicar también en la página de propuesta y pago</p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                  La página /client de tus propuestas usará esta paleta, el estilo de tarjeta y tu mensaje editorial. Si no subes una imagen propia, se reutiliza la Hero.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={aplicarEnPropuesta}
                aria-label="Aplicar el diseño en la página de propuesta"
                onClick={() => setAplicarEnPropuesta((valor) => !valor)}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${aplicarEnPropuesta ? "bg-lux-sea" : "bg-slate-300"}`}
              >
                <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${aplicarEnPropuesta ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </div>

            <div className={aplicarEnPropuesta ? "" : "pointer-events-none opacity-50"}>
              <span className={ETIQUETA}>Imagen de cabecera de la propuesta (opcional)</span>
              <input
                ref={inputPropuesta}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(evento) => {
                  const archivo = evento.target.files?.[0];
                  evento.target.value = "";
                  if (archivo) void alCambiarImagenPropuesta(archivo);
                }}
              />
              {imagenPropuesta ? (
                <div className="relative overflow-hidden rounded-2xl ring-1 ring-slate-900/10">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={imagenPropuesta} alt="Imagen de cabecera de la propuesta" className="h-36 w-full object-cover" />
                  <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-2 bg-gradient-to-t from-slate-950/70 to-transparent px-3 pb-2.5 pt-8">
                    <span className="truncate text-[11px] font-medium text-white">{nombreCortoDeUrl(imagenPropuesta)}</span>
                    <span className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => inputPropuesta.current?.click()} disabled={subiendo !== null} className="inline-flex items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1.5 text-[11px] font-bold text-lux-ink transition hover:bg-white disabled:opacity-50">
                        <RefreshCw size={12} /> Reemplazar
                      </button>
                      <button type="button" onClick={() => void eliminarImagenPropuesta()} disabled={subiendo !== null} className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:bg-rose-500 disabled:opacity-50">
                        <Trash2 size={12} /> Eliminar
                      </button>
                    </span>
                  </div>
                </div>
              ) : (
                <button type="button" onClick={() => inputPropuesta.current?.click()} disabled={subiendo !== null} className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-lux-turquoise/50 bg-white px-4 py-6 text-center transition hover:border-lux-turquoise disabled:opacity-50">
                  {subiendo === "propuesta" ? <LoaderCircle size={22} className="animate-spin text-lux-sea" /> : <ImagePlus size={22} className="text-lux-sea" />}
                  <span className="text-sm font-bold text-lux-ink">Subir imagen de la propuesta</span>
                  <span className="text-xs text-slate-500">Opcional: sin foto propia se reutiliza la imagen Hero.</span>
                </button>
              )}
              <div className="mt-4">
                <label className={ETIQUETA} htmlFor="captacion-mensaje-propuesta">Mensaje editorial de la propuesta</label>
                <textarea id="captacion-mensaje-propuesta" value={mensajePropuesta} onChange={(e) => setMensajePropuesta(e.target.value)} maxLength={280} rows={2} className={`${CAMPO} resize-y`} placeholder={MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO} />
              </div>
            </div>
          </div>

          {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700">{error}</p> : null}
          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              {guardado ? <><CheckCircle2 size={13} className="text-emerald-600" /> Diseño guardado</> : "Se aplica al instante en /inquire y en la propuesta del cliente."}
            </p>
            <button type="submit" disabled={guardando || subiendo !== null} className="btn-lux sm:w-auto">
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />} Guardar diseño
            </button>
          </div>
        </form>

        <aside className="xl:sticky xl:top-6" aria-label="Vista previa en vivo">
          <div className="mb-3 flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <Eye size={14} className="text-lux-sea" /> Vista previa en vivo
            </p>
            <span className="text-[11px] font-medium text-slate-400">Sin guardar</span>
          </div>

          <div className="mb-3 grid grid-cols-2 gap-1 rounded-full border border-slate-900/10 bg-white p-1" role="tablist" aria-label="Selector de vista previa">
            <button type="button" role="tab" aria-selected={pestana === "captacion"} onClick={() => setPestana("captacion")} className={`rounded-full px-3 py-2 text-[11px] font-bold transition ${pestana === "captacion" ? "bg-lux-navy text-white shadow" : "text-slate-600 hover:text-lux-ink"}`}>
              Formulario Captación
            </button>
            <button type="button" role="tab" aria-selected={pestana === "propuesta"} onClick={() => setPestana("propuesta")} className={`rounded-full px-3 py-2 text-[11px] font-bold transition ${pestana === "propuesta" ? "bg-lux-navy text-white shadow" : "text-slate-600 hover:text-lux-ink"}`}>
              Página de Propuesta
            </button>
          </div>

          {pestana === "captacion" ? (
            <div className="relative overflow-hidden rounded-3xl border border-slate-900/10 bg-lux-ivory">
              {visualPrevia.hero_imagen_url ? (
                <>
                  {visualPrevia.hero_media_tipo === "video" ? (
                    <video src={visualPrevia.hero_imagen_url} autoPlay muted loop playsInline aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" />
                  ) : (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={visualPrevia.hero_imagen_url} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" aria-hidden="true" />
                    </>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/30 via-transparent to-lux-ivory/60" aria-hidden="true" />
                </>
              ) : null}
              <div className="pointer-events-none absolute -left-10 -top-10 h-36 w-36 rounded-full blur-3xl" style={{ backgroundColor: primario, opacity: 0.14 }} />
              <div className="pointer-events-none absolute -bottom-12 -right-8 h-40 w-40 rounded-full blur-3xl" style={{ backgroundColor: acento, opacity: 0.18 }} />

              <div className="relative p-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl text-white shadow" style={{ background: fondoPrevia }}>
                    <Anchor size={18} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: acento }}>Private charter · Ibiza</p>
                    <p className="truncate font-display text-base font-semibold text-lux-ink">{nombre || "Tu agencia"}</p>
                  </div>
                </div>

                <h3 className="mt-4 font-display text-2xl font-semibold leading-tight tracking-tight" style={{ color: primario }}>
                  {visualPrevia.titulo_hero || "Tu titular"}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{visualPrevia.subtitulo_hero}</p>

                {visualPrevia.galeria_urls.length > 0 ? (
                  <div className="mt-3 grid grid-cols-3 gap-1.5">
                    {visualPrevia.galeria_urls.slice(0, 6).map((url, indice) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img key={`${url}-${indice}`} src={url} alt="" className="h-16 w-full rounded-lg object-cover ring-1 ring-slate-900/8" />
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 rounded-xl border border-dashed border-slate-300 bg-white/60 px-3 py-3 text-center text-[11px] font-medium text-slate-400">Sube fotos para ver aquí tu galería</p>
                )}

                <div className={`${claseTarjetaPrevia} mt-4 p-4`} style={estilo === "editorial" ? { borderTopColor: acento } : undefined}>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: acento }}>Formulario de captación</p>
                  <div className="mt-3 space-y-2">
                    <div className="h-9 rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs text-slate-400">Nombre y apellidos</div>
                    <div className="h-9 rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs text-slate-400">Email</div>
                    <div className="h-9 rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs text-slate-400">Fechas y huéspedes</div>
                  </div>
                  <div className="mt-3 flex h-10 items-center justify-center rounded-xl text-sm font-bold text-white" style={{ background: fondoPrevia }}>
                    Enviar solicitud
                  </div>
                  <a href="https://wa.me/34600000000" target="_blank" rel="noopener noreferrer" onClick={(evento) => evento.preventDefault()} className="mt-2 flex h-10 items-center justify-center gap-2 rounded-xl bg-[#25D366] text-sm font-bold text-white shadow transition hover:brightness-105">
                    <WhatsappIcono className="h-4 w-4" /> Contactar por WhatsApp directo
                  </a>
                  <p className="mt-2 text-center text-[10px] text-slate-400">Vista previa: no se envía ningún dato. El botón abre WhatsApp si la agencia tiene número comercial.</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="relative overflow-hidden rounded-3xl border border-slate-900/10 bg-lux-ivory">
              {disenoPropuestaPrevia.imagenCabecera ? (
                <>
                  {disenoPropuestaPrevia.cabeceraEsVideo ? (
                    <video src={disenoPropuestaPrevia.imagenCabecera} autoPlay muted loop playsInline aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" />
                  ) : (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={disenoPropuestaPrevia.imagenCabecera} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" aria-hidden="true" />
                    </>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/30 via-transparent to-lux-ivory/60" aria-hidden="true" />
                </>
              ) : null}
              <div className="pointer-events-none absolute -left-10 -top-10 h-36 w-36 rounded-full blur-3xl" style={{ backgroundColor: disenoPropuestaPrevia.colorPrimario, opacity: 0.14 }} />
              <div className="pointer-events-none absolute -bottom-12 -right-8 h-40 w-40 rounded-full blur-3xl" style={{ backgroundColor: disenoPropuestaPrevia.colorAcento, opacity: 0.16 }} />

              <div className="relative p-4">
                <div className="text-center">
                  <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow ring-1 ring-white/40" style={{ background: `linear-gradient(135deg, ${disenoPropuestaPrevia.colorPrimario}, ${disenoPropuestaPrevia.colorAcento})` }}>
                    <Anchor size={20} />
                  </span>
                  <p className="lux-eyebrow mt-2.5" style={{ color: disenoPropuestaPrevia.colorAcento }}>THE TRIBE</p>
                  <p className="mt-1 font-display text-2xl font-semibold tracking-tight" style={{ color: disenoPropuestaPrevia.colorPrimario }}>
                    {nombre || "Tu agencia"}
                  </p>
                  <div className="mx-auto mt-2.5 h-[3px] w-24 rounded-full" style={{ backgroundColor: disenoPropuestaPrevia.colorAcento }} />
                  <p className="mt-2 text-xs text-slate-600">
                    {disenoPropuestaPrevia.aplicar ? disenoPropuestaPrevia.mensajeCabecera : MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO}
                  </p>
                </div>

                <div className="mt-4 flex items-center gap-3 rounded-2xl border border-slate-900/8 bg-white/80 p-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ background: fondoPrevia }}>
                    {(nombre || "Tu agencia").slice(0, 1).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-lux-ink">Tu asesor · {nombre || "Tu agencia"}</p>
                    <p className="text-[11px] text-slate-500">Te acompaña en todo el charter · respuesta en menos de 24 h</p>
                  </div>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-[#25D366]/15 px-2 py-1 text-[10px] font-bold text-[#128C4B]">
                    <WhatsappIcono className="h-3 w-3" /> WhatsApp
                  </span>
                </div>

                {visualPrevia.galeria_urls[0] ? (
                  <div className="mt-3">
                    <div className="group relative aspect-[16/10] overflow-hidden rounded-2xl ring-1 ring-slate-900/10">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        key={visualPrevia.galeria_urls[Math.min(indiceCarruselPrevia, visualPrevia.galeria_urls.length - 1)]}
                        src={visualPrevia.galeria_urls[Math.min(indiceCarruselPrevia, visualPrevia.galeria_urls.length - 1)]}
                        alt="Barco de la propuesta"
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-slate-950/70 to-transparent" />
                      <span className="absolute bottom-2 left-2 rounded-full bg-slate-950/60 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">Barco</span>
                      <span className="absolute bottom-2 right-2 rounded-full bg-slate-950/60 px-2 py-0.5 text-[9px] font-bold text-white">
                        {Math.min(indiceCarruselPrevia, visualPrevia.galeria_urls.length - 1) + 1}/{visualPrevia.galeria_urls.length}
                      </span>
                      {visualPrevia.galeria_urls.length > 1 ? (
                        <>
                          <button
                            type="button"
                            aria-label="Foto anterior"
                            onClick={() => setIndiceCarruselPrevia((actual) => (actual - 1 + visualPrevia.galeria_urls.length) % visualPrevia.galeria_urls.length)}
                            className="absolute left-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow transition hover:bg-white"
                          >
                            <ChevronLeft size={15} />
                          </button>
                          <button
                            type="button"
                            aria-label="Foto siguiente"
                            onClick={() => setIndiceCarruselPrevia((actual) => (actual + 1) % visualPrevia.galeria_urls.length)}
                            className="absolute right-2 top-1/2 inline-flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-slate-800 shadow transition hover:bg-white"
                          >
                            <ChevronRight size={15} />
                          </button>
                        </>
                      ) : null}
                    </div>
                    {visualPrevia.galeria_urls.length > 1 ? (
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex gap-1.5">
                          {visualPrevia.galeria_urls.map((url, indice) => (
                            <button
                              key={`${url}-punto-${indice}`}
                              type="button"
                              aria-label={`Ir a la foto ${indice + 1}`}
                              onClick={() => setIndiceCarruselPrevia(indice)}
                              className={`h-1.5 rounded-full transition-all ${indice === Math.min(indiceCarruselPrevia, visualPrevia.galeria_urls.length - 1) ? "w-5 bg-slate-800" : "w-1.5 bg-slate-300"}`}
                            />
                          ))}
                        </div>
                        <div className="flex gap-1 overflow-x-auto">
                          {visualPrevia.galeria_urls.slice(0, 5).map((url, indice) => (
                            <button
                              key={`${url}-mini-${indice}`}
                              type="button"
                              onClick={() => setIndiceCarruselPrevia(indice)}
                              className={`h-9 w-14 shrink-0 overflow-hidden rounded-lg ring-2 transition ${indice === Math.min(indiceCarruselPrevia, visualPrevia.galeria_urls.length - 1) ? "ring-slate-800" : "ring-transparent opacity-70"}`}
                              aria-label={`Miniatura ${indice + 1}`}
                            >
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img src={url} alt="" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <div className={`${claseTarjetaPrevia} relative mt-4 overflow-hidden p-4`} style={estilo === "editorial" ? { borderTopColor: acento } : undefined}>
                  <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: fondoPrevia }} />
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[9px] font-bold uppercase tracking-[0.16em]" style={{ color: acento }}>Embarcación</p>
                      <p className="truncate font-display text-lg font-semibold text-lux-ink">Tu embarcación</p>
                      <p className="text-[11px] text-slate-500">Hasta 12 personas</p>
                    </div>
                    <div className="rounded-xl border border-slate-900/8 bg-slate-50 px-2.5 py-1.5 text-right">
                      <p className="text-[8px] font-bold uppercase tracking-[0.14em]" style={{ color: acento }}>Total hoy</p>
                      <p className="font-display text-base font-semibold" style={{ color: primario }}>{formatearEuros(1230)}</p>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-slate-900/8 bg-slate-50 p-2.5 text-[11px]">
                    <span className="flex items-center gap-1.5 font-medium text-slate-700"><Calendar size={12} /> 12 jun 2027</span>
                    <span className="flex items-center gap-1.5 font-medium text-slate-700"><Clock size={12} /> 10:00–18:00</span>
                  </div>

                  <div className="mt-3 flex items-center justify-center gap-2 rounded-xl py-3 text-sm font-bold text-white" style={{ background: fondoPrevia }}>
                    <CreditCard size={17} /> Pagar {formatearEuros(1230)} y confirmar
                  </div>
                  <p className="mt-2 text-center text-[10px] text-slate-400">Vista previa: el cliente pagará aquí tras introducir su tarjeta.</p>
                </div>

                {!disenoPropuestaPrevia.aplicar ? (
                  <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] font-semibold text-amber-800">
                    Diseño desactivado: la propuesta se verá con el diseño de plataforma.
                  </p>
                ) : null}
              </div>
            </div>
          )}
        </aside>
      </div>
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
