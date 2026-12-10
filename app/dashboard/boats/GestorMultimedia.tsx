"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { createClient } from "@/utils/client";
import {
  guardarFichaTecnicaBarco,
  guardarMultimediaBarco,
  type ExperienciaBarcoInput,
} from "@/app/actions/registros";
import { toast } from "sonner";
import {
  MIME_POR_TIPO,
  TIPOS_DOCUMENTO,
  TIPOS_IMAGEN,
  extensionSegura,
  validarArchivoSeguro,
  type TipoArchivoSeguro,
} from "@/utils/archivos-seguros";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  ImagePlus,
  LoaderCircle,
  Plus,
  Star,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";

/**
 * Gestor multimedia profesional del armador (Fase 5).
 *
 * - Zona **drag & drop** con borde discontinuo turquesa/champán: sube varias
 *   fotos a la vez al bucket `barcos-media` (`<auth.uid()>/<barco>/…`), con
 *   previsualización inmediata e indicador de progreso.
 * - La **primera foto es la portada principal**: se puede marcar cualquiera como
 *   portada o mover con `←` / `→`; también se pueden eliminar.
 * - Sección **Experiencias a bordo** (`titulo`, `descripcion` y foto opcional).
 * - Todo se persiste en `barcos.imagenes` (text[]) y `barcos.experiencias`
 *   (jsonb) con la Server Action `guardarMultimediaBarco`.
 */

const BUCKET = "barcos-media";
const BUCKET_DOCS = "barcos-docs";
const TIPOS_PERMITIDOS = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const TAMANO_MAXIMO = 5 * 1024 * 1024; // 5 MB (límite del bucket)
const TAMANO_MAXIMO_PDF = 10 * 1024 * 1024; // 10 MB (límite de `barcos-docs`)
const MAX_FOTOS = 20;
const MAX_EXPERIENCIAS = 12;

export type ExperienciaBarco = {
  titulo: string;
  descripcion: string;
  imagenUrl: string | null;
};

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

/** Normaliza el jsonb `barcos.experiencias` a una lista segura para la UI. */
export function leerExperiencias(valor: unknown): ExperienciaBarco[] {
  if (!Array.isArray(valor)) return [];
  return valor.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const registro = item as Record<string, unknown>;
    const titulo = typeof registro.titulo === "string" ? registro.titulo : "";
    if (!titulo.trim()) return [];
    return [
      {
        titulo,
        descripcion: typeof registro.descripcion === "string" ? registro.descripcion : "",
        imagenUrl: typeof registro.imagen_url === "string" ? registro.imagen_url : null,
      },
    ];
  });
}

/** Ruta dentro del bucket a partir de su URL pública (para poder borrarla). */
export function rutaEnBucket(url: string, bucket = BUCKET): string | null {
  const marcador = `/object/public/${bucket}/`;
  const indice = url.indexOf(marcador);
  if (indice === -1) return null;
  return decodeURIComponent(url.slice(indice + marcador.length).split("?")[0]);
}

export default function GestorMultimedia({
  barco,
  onClose,
  onSaved,
}: {
  barco: {
    id: string;
    nombre: string;
    imagenes: string[];
    experiencias: ExperienciaBarco[];
    fichaPdfUrl: string | null;
  };
  onClose: () => void;
  onSaved: () => void | Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const inputFotos = useRef<HTMLInputElement>(null);
  const inputFicha = useRef<HTMLInputElement>(null);

  const [imagenes, setImagenes] = useState<string[]>(barco.imagenes ?? []);
  const [experiencias, setExperiencias] = useState<ExperienciaBarco[]>(barco.experiencias ?? []);
  const [fichaPdfUrl, setFichaPdfUrl] = useState<string | null>(barco.fichaPdfUrl ?? null);
  const [arrastrando, setArrastrando] = useState(false);
  const [subiendo, setSubiendo] = useState<{ hechas: number; total: number } | null>(null);
  const [subiendoFicha, setSubiendoFicha] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [subiendoExp, setSubiendoExp] = useState<number | null>(null);
  const [estado, setEstado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const persistir = useCallback(
    async (nuevasImagenes: string[], nuevasExperiencias: ExperienciaBarco[]) => {
      setGuardando(true);
      setEstado("Guardando los cambios…");

      const resultado = await guardarMultimediaBarco({
        barcoId: barco.id,
        imagenes: nuevasImagenes,
        experiencias: nuevasExperiencias.map(
          (experiencia): ExperienciaBarcoInput => ({
            titulo: experiencia.titulo,
            descripcion: experiencia.descripcion,
            imagenUrl: experiencia.imagenUrl,
          })
        ),
      });

      setGuardando(false);

      if (!resultado.ok) {
        setError(resultado.error);
        setEstado(null);
        toast.error(resultado.error);
        return false;
      }

      setEstado("Cambios guardados");
      await onSaved();
      return true;
    },
    [barco.id, onSaved]
  );

  const subirFotoACarpeta = useCallback(
    async (archivo: File, indice = 0, tipo: TipoArchivoSeguro = "jpeg") => {
      const { data: sesion } = await supabase.auth.getUser();
      const authId = sesion?.user?.id;
      if (!authId) throw new Error("Sesión no válida: vuelve a iniciar sesión.");

      // Fase 8: extensión y MIME salen del contenido real detectado.
      const ruta = `${authId}/${barco.id}/${Date.now()}-${indice}.${extensionSegura(tipo)}`;
      const { error: errorSubida } = await supabase.storage
        .from(BUCKET)
        .upload(ruta, archivo, {
          cacheControl: "3600",
          upsert: false,
          contentType: MIME_POR_TIPO[tipo],
        });

      if (errorSubida) throw new Error(errorSubida.message);

      const { data: publica } = supabase.storage.from(BUCKET).getPublicUrl(ruta);
      return publica.publicUrl;
    },
    [barco.id, supabase]
  );

  const subirFotos = async (archivos: File[]) => {
    setError(null);
    if (archivos.length === 0) return;

    // Fase 8: se inspecciona el contenido real (Magic Bytes), no solo el MIME
    // declarado; un ejecutable renombrado a .jpg se rechaza aquí.
    const validos: Array<{ archivo: File; tipo: TipoArchivoSeguro }> = [];
    const rechazados: string[] = [];

    for (const archivo of archivos) {
      const revision = await validarArchivoSeguro(archivo, {
        tiposPermitidos: TIPOS_IMAGEN,
        tamanoMaximo: TAMANO_MAXIMO,
      });
      if (revision.ok) validos.push({ archivo, tipo: revision.tipo });
      else rechazados.push(revision.error);
    }

    if (rechazados.length > 0) {
      toast.warning(
        rechazados.length === 1
          ? rechazados[0]
          : `${rechazados.length} archivos ignorados: ${rechazados[0]}`
      );
    }
    if (validos.length === 0) {
      setError("Ningún archivo es válido. Usa JPG, PNG, WEBP o AVIF de hasta 5 MB.");
      return;
    }
    if (imagenes.length + validos.length > MAX_FOTOS) {
      setError(`Máximo ${MAX_FOTOS} fotos por barco. Elimina alguna antes de subir más.`);
      return;
    }

    setSubiendo({ hechas: 0, total: validos.length });
    const urls: string[] = [];

    for (let indice = 0; indice < validos.length; indice += 1) {
      try {
        const url = await subirFotoACarpeta(
          validos[indice].archivo,
          indice,
          validos[indice].tipo
        );
        urls.push(url);
      } catch (fallo) {
        const mensaje = fallo instanceof Error ? fallo.message : "Error al subir la foto.";
        setError(mensaje);
      }
      setSubiendo({ hechas: indice + 1, total: validos.length });
    }

    setSubiendo(null);
    if (urls.length === 0) return;

    const nuevas = [...imagenes, ...urls];
    setImagenes(nuevas);
    await persistir(nuevas, experiencias);
    toast.success(urls.length === 1 ? "Foto añadida" : `${urls.length} fotos añadidas`);
  };

  const moverFoto = async (indice: number, desplazamiento: number) => {
    const destino = indice + desplazamiento;
    if (destino < 0 || destino >= imagenes.length) return;
    const nuevas = [...imagenes];
    const [foto] = nuevas.splice(indice, 1);
    nuevas.splice(destino, 0, foto);
    setImagenes(nuevas);
    await persistir(nuevas, experiencias);
  };

  const marcarPortada = async (indice: number) => {
    if (indice === 0) return;
    const nuevas = [...imagenes];
    const [foto] = nuevas.splice(indice, 1);
    nuevas.unshift(foto);
    setImagenes(nuevas);
    await persistir(nuevas, experiencias);
    toast.success("Portada principal actualizada");
  };

  const eliminarFoto = async (indice: number) => {
    const url = imagenes[indice];
    const nuevas = imagenes.filter((_, posicion) => posicion !== indice);
    setImagenes(nuevas);

    // Se intenta borrar el archivo del bucket; si no es de nuestra carpeta la
    // política RLS lo impide y el cambio en la ficha se guarda igualmente.
    const ruta = rutaEnBucket(url);
    if (ruta) {
      await supabase.storage.from(BUCKET).remove([ruta]);
    }

    await persistir(nuevas, experiencias);
  };

  /**
   * Ficha técnica PDF del barco (Bloque 1). Se sube al bucket `barcos-docs`
   * (`<auth.uid()>/<barco>/ficha-<ts>.pdf`, 10 MB) y la URL pública se guarda en
   * `barcos.ficha_pdf_url` con la Server Action.
   */
  const subirFicha = async (archivo: File) => {
    setError(null);

    // Fase 8: el PDF se valida por su firma real (`%PDF-`), no por el nombre:
    // un `.exe` renombrado a `.pdf` no llega al bucket.
    const revision = await validarArchivoSeguro(archivo, {
      tiposPermitidos: TIPOS_DOCUMENTO,
      tamanoMaximo: TAMANO_MAXIMO_PDF,
    });

    if (!revision.ok) {
      setError(revision.error);
      return;
    }

    setSubiendoFicha(true);
    try {
      const { data: sesion } = await supabase.auth.getUser();
      const authId = sesion?.user?.id;
      if (!authId) throw new Error("Sesión no válida: vuelve a iniciar sesión.");

      const ruta = `${authId}/${barco.id}/ficha-${Date.now()}.pdf`;
      const { error: errorSubida } = await supabase.storage
        .from(BUCKET_DOCS)
        .upload(ruta, archivo, { cacheControl: "3600", upsert: true, contentType: "application/pdf" });

      if (errorSubida) throw new Error(errorSubida.message);

      const { data: publica } = supabase.storage.from(BUCKET_DOCS).getPublicUrl(ruta);
      const url = publica.publicUrl;

      const resultado = await guardarFichaTecnicaBarco({
        barcoId: barco.id,
        fichaPdfUrl: url,
      });

      if (!resultado.ok) throw new Error(resultado.error);

      // El PDF anterior de la carpeta propia se borra para no acumular ficheros.
      const rutaAnterior = fichaPdfUrl ? rutaEnBucket(fichaPdfUrl, BUCKET_DOCS) : null;
      if (rutaAnterior && rutaAnterior !== ruta) {
        await supabase.storage.from(BUCKET_DOCS).remove([rutaAnterior]);
      }

      setFichaPdfUrl(url);
      setEstado("Ficha técnica actualizada");
      toast.success("Ficha técnica PDF guardada");
      await onSaved();
    } catch (fallo) {
      const mensaje = fallo instanceof Error ? fallo.message : "No se pudo subir la ficha técnica.";
      setError(mensaje);
      toast.error(mensaje);
    } finally {
      setSubiendoFicha(false);
    }
  };

  const quitarFicha = async () => {
    setError(null);
    setSubiendoFicha(true);
    try {
      const resultado = await guardarFichaTecnicaBarco({
        barcoId: barco.id,
        fichaPdfUrl: null,
      });
      if (!resultado.ok) throw new Error(resultado.error);

      const ruta = fichaPdfUrl ? rutaEnBucket(fichaPdfUrl, BUCKET_DOCS) : null;
      if (ruta) await supabase.storage.from(BUCKET_DOCS).remove([ruta]);

      setFichaPdfUrl(null);
      setEstado("Ficha técnica eliminada");
      toast.success("Ficha técnica eliminada");
      await onSaved();
    } catch (fallo) {
      const mensaje = fallo instanceof Error ? fallo.message : "No se pudo eliminar la ficha técnica.";
      setError(mensaje);
      toast.error(mensaje);
    } finally {
      setSubiendoFicha(false);
    }
  };

  const actualizarExperiencia = (indice: number, cambios: Partial<ExperienciaBarco>) => {
    setExperiencias((previas) =>
      previas.map((experiencia, posicion) =>
        posicion === indice ? { ...experiencia, ...cambios } : experiencia
      )
    );
  };

  const anadirExperiencia = () => {
    if (experiencias.length >= MAX_EXPERIENCIAS) {
      setError(`Máximo ${MAX_EXPERIENCIAS} experiencias por barco.`);
      return;
    }
    setError(null);
    setExperiencias((previas) => [
      ...previas,
      { titulo: "", descripcion: "", imagenUrl: null },
    ]);
  };

  const eliminarExperiencia = async (indice: number) => {
    const experiencia = experiencias[indice];
    const nuevas = experiencias.filter((_, posicion) => posicion !== indice);
    setExperiencias(nuevas);
    const ruta = experiencia.imagenUrl ? rutaEnBucket(experiencia.imagenUrl) : null;
    if (ruta) await supabase.storage.from(BUCKET).remove([ruta]);
    await persistir(imagenes, nuevas);
  };

  const subirFotoExperiencia = async (indice: number, archivo: File) => {
    setError(null);

    // Fase 8: Magic Bytes también en las fotos de las experiencias.
    const revision = await validarArchivoSeguro(archivo, {
      tiposPermitidos: TIPOS_IMAGEN,
      tamanoMaximo: TAMANO_MAXIMO,
    });
    if (!revision.ok) {
      setError(revision.error);
      return;
    }

    setSubiendoExp(indice);
    try {
      const url = await subirFotoACarpeta(archivo, 900 + indice, revision.tipo);
      actualizarExperiencia(indice, { imagenUrl: url });
      const nuevas = experiencias.map((experiencia, posicion) =>
        posicion === indice ? { ...experiencia, imagenUrl: url } : experiencia
      );
      await persistir(imagenes, nuevas);
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : "No se pudo subir la foto.");
    } finally {
      setSubiendoExp(null);
    }
  };

  const guardarTodo = async () => {
    const limpias = experiencias.filter((experiencia) => experiencia.titulo.trim().length >= 2);
    if (limpias.length !== experiencias.length) {
      setError("Cada experiencia necesita un título de al menos 2 caracteres.");
      return;
    }
    setError(null);
    setExperiencias(limpias);
    const guardado = await persistir(imagenes, limpias);
    if (guardado) {
      toast.success("Multimedia del barco guardada");
      await onSaved();
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-lux-navy/50 p-3 backdrop-blur-sm md:p-6">
      <div className="flex h-full max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-slate-900/10 bg-white shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-900/8 bg-white px-5 py-4">
          <div>
            <p className="lux-eyebrow text-lux-champagne">Multimedia del barco</p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-lux-ink">
              {barco.nombre}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Galería ordenada (la primera foto es la portada) y experiencias que verá el cliente en
              su propuesta.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </header>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* ZONA DRAG & DROP */}
          <section>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div>
                <p className={ETIQUETA}>Galería de fotos</p>
                <p className="text-xs text-slate-500">
                  {imagenes.length} de {MAX_FOTOS} fotos · JPG, PNG, WEBP o AVIF hasta 5 MB
                </p>
              </div>
              <button
                type="button"
                onClick={() => inputFotos.current?.click()}
                disabled={Boolean(subiendo) || imagenes.length >= MAX_FOTOS}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-lux-turquoise/40 bg-white px-3 py-2 text-xs font-semibold text-lux-sea transition-colors hover:bg-lux-turquoise/5 disabled:opacity-50"
              >
                <ImagePlus size={15} /> Añadir fotos
              </button>
            </div>

            <input
              ref={inputFotos}
              type="file"
              multiple
              accept={TIPOS_PERMITIDOS.join(",")}
              className="hidden"
              onChange={(evento) => {
                const archivos = Array.from(evento.target.files ?? []);
                void subirFotos(archivos);
                evento.target.value = "";
              }}
            />

            <div
              role="button"
              tabIndex={0}
              onClick={() => inputFotos.current?.click()}
              onKeyDown={(evento) => {
                if (evento.key === "Enter" || evento.key === " ") inputFotos.current?.click();
              }}
              onDragOver={(evento) => {
                evento.preventDefault();
                setArrastrando(true);
              }}
              onDragLeave={() => setArrastrando(false)}
              onDrop={(evento) => {
                evento.preventDefault();
                setArrastrando(false);
                const archivos = Array.from(evento.dataTransfer.files ?? []);
                void subirFotos(archivos);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 py-7 text-center transition-all duration-200 ${
                arrastrando
                  ? "border-lux-turquoise bg-lux-turquoise/10"
                  : "border-lux-champagne/50 bg-lux-ivory/60 hover:border-lux-turquoise/70 hover:bg-lux-turquoise/5"
              }`}
            >
              {subiendo ? (
                <>
                  <LoaderCircle size={26} className="animate-spin text-lux-sea" />
                  <p className="text-sm font-semibold text-lux-ink">
                    Subiendo {subiendo.hechas} de {subiendo.total} fotos…
                  </p>
                  <div className="h-1.5 w-56 overflow-hidden rounded-full bg-slate-900/8">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-lux-champagne via-lux-turquoise to-lux-sea transition-all duration-300"
                      style={{
                        width: `${Math.round((subiendo.hechas / Math.max(subiendo.total, 1)) * 100)}%`,
                      }}
                    />
                  </div>
                </>
              ) : (
                <>
                  <UploadCloud size={26} className="text-lux-sea" />
                  <p className="text-sm font-semibold text-lux-ink">
                    Arrastra aquí las fotos o haz clic para elegirlas
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Puedes subir varias a la vez. La primera será la portada principal.
                  </p>
                </>
              )}
            </div>
          </section>

          {/* MINIATURAS CON PORTADA, ORDEN Y BORRADO */}
          {imagenes.length > 0 ? (
            <section>
              <p className={ETIQUETA}>Orden de la galería</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {imagenes.map((url, indice) => (
                  <div
                    key={`${url}-${indice}`}
                    className={`group relative overflow-hidden rounded-2xl border bg-white shadow-[var(--shadow-card)] ${
                      indice === 0
                        ? "border-lux-champagne/70 ring-1 ring-lux-champagne/40"
                        : "border-slate-900/10"
                    }`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={url}
                      alt={`Foto ${indice + 1} de ${barco.nombre}`}
                      className="h-28 w-full object-cover"
                      loading="lazy"
                    />

                    {indice === 0 ? (
                      <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-lux-champagne px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white shadow-sm">
                        <Star size={9} /> Portada principal
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void marcarPortada(indice)}
                        title="Marcar como portada principal"
                        className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/90 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-slate-600 opacity-0 shadow-sm transition-opacity hover:text-lux-champagne group-hover:opacity-100"
                      >
                        <Star size={9} /> Portada
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void eliminarFoto(indice)}
                      title="Eliminar foto"
                      className="absolute right-2 top-2 rounded-full bg-white/90 p-1.5 text-slate-500 shadow-sm transition-colors hover:text-rose-600"
                    >
                      <Trash2 size={13} />
                    </button>

                    <div className="flex items-center justify-between gap-1 border-t border-slate-900/8 bg-slate-50 px-2 py-1.5">
                      <button
                        type="button"
                        onClick={() => void moverFoto(indice, -1)}
                        disabled={indice === 0}
                        title="Mover a la izquierda"
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-white hover:text-lux-sea disabled:opacity-30"
                      >
                        <ArrowLeft size={14} />
                      </button>
                      <span className="text-[10px] font-semibold text-slate-400">{indice + 1}</span>
                      <button
                        type="button"
                        onClick={() => void moverFoto(indice, 1)}
                        disabled={indice === imagenes.length - 1}
                        title="Mover a la derecha"
                        className="rounded-md p-1 text-slate-500 transition-colors hover:bg-white hover:text-lux-sea disabled:opacity-30"
                      >
                        <ArrowRight size={14} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <p className="rounded-xl border border-slate-900/8 bg-slate-50 px-3 py-2.5 text-xs text-slate-500">
              Este barco todavía no tiene fotos. La portada aparecerá en la flota, en las propuestas
              y en el pase de embarque.
            </p>
          )}

          {/* FICHA TÉCNICA PDF (Bloque 1 de mejoras) */}
          <section className="rounded-2xl border border-slate-900/8 bg-white p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-lux-champagne/40 bg-lux-champagne/10 text-lux-champagne">
                  <FileText size={18} />
                </span>
                <div>
                  <p className={ETIQUETA}>Ficha Técnica (PDF)</p>
                  <p className="text-xs text-slate-500">
                    Documento con especificaciones del barco que el cliente puede descargar desde su
                    propuesta (PDF de hasta 10 MB).
                  </p>
                  {fichaPdfUrl ? (
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-medium text-emerald-700">
                      <CheckCircle2 size={12} /> Ficha publicada
                      <a
                        href={fichaPdfUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-lux-sea hover:text-lux-navy"
                      >
                        <ExternalLink size={11} /> Ver PDF
                      </a>
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-slate-400">Sin ficha técnica subida.</p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 flex-wrap gap-2">
                <input
                  ref={inputFicha}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="hidden"
                  onChange={(evento) => {
                    const archivo = evento.target.files?.[0];
                    if (archivo) void subirFicha(archivo);
                    evento.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => inputFicha.current?.click()}
                  disabled={subiendoFicha}
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-lux-turquoise/40 bg-white px-3 py-2 text-xs font-semibold text-lux-sea transition-colors hover:bg-lux-turquoise/5 disabled:opacity-50"
                >
                  {subiendoFicha ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : (
                    <UploadCloud size={14} />
                  )}
                  {fichaPdfUrl ? "Reemplazar PDF" : "Subir PDF"}
                </button>
                {fichaPdfUrl ? (
                  <button
                    type="button"
                    onClick={() => void quitarFicha()}
                    disabled={subiendoFicha}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-900/12 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:opacity-50"
                  >
                    <Trash2 size={13} /> Quitar
                  </button>
                ) : null}
              </div>
            </div>
          </section>

          {/* EXPERIENCIAS A BORDO */}
          <section className="rounded-2xl border border-slate-900/8 bg-lux-ivory/70 p-4">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <p className={ETIQUETA}>Experiencias a bordo</p>
                <p className="text-xs text-slate-500">
                  Se muestran al cliente bajo el carrusel de fotos de su propuesta.
                </p>
              </div>
              <button
                type="button"
                onClick={anadirExperiencia}
                disabled={experiencias.length >= MAX_EXPERIENCIAS}
                className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-3 py-2 text-xs font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:opacity-50"
              >
                <Plus size={14} /> Añadir
              </button>
            </div>

            {experiencias.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-900/12 bg-white px-3 py-3 text-center text-xs text-slate-500">
                Sin experiencias. Añade, por ejemplo, «Sunset en Formentera» o «Snorkel en Cala
                Comte».
              </p>
            ) : (
              <div className="space-y-3">
                {experiencias.map((experiencia, indice) => (
                  <article
                    key={`experiencia-${indice}`}
                    className="grid gap-3 rounded-xl border border-slate-900/8 bg-white p-3 sm:grid-cols-[96px_1fr]"
                  >
                    <div className="relative h-24 overflow-hidden rounded-lg border border-slate-900/8 bg-slate-100">
                      {experiencia.imagenUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={experiencia.imagenUrl}
                          alt={experiencia.titulo || "Experiencia a bordo"}
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <span className="flex h-full w-full items-center justify-center text-slate-400">
                          <ImagePlus size={20} />
                        </span>
                      )}
                      <label className="absolute inset-x-1 bottom-1 cursor-pointer rounded-md bg-white/90 px-1 py-1 text-center text-[9px] font-bold uppercase tracking-wide text-slate-600 shadow-sm hover:text-lux-sea">
                        {subiendoExp === indice
                          ? "Subiendo…"
                          : experiencia.imagenUrl
                            ? "Cambiar"
                            : "Añadir foto"}
                        <input
                          type="file"
                          accept={TIPOS_PERMITIDOS.join(",")}
                          className="hidden"
                          onChange={(evento) => {
                            const archivo = evento.target.files?.[0];
                            if (archivo) void subirFotoExperiencia(indice, archivo);
                            evento.target.value = "";
                          }}
                        />
                      </label>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-start gap-2">
                        <input
                          value={experiencia.titulo}
                          onChange={(evento) =>
                            actualizarExperiencia(indice, { titulo: evento.target.value })
                          }
                          placeholder="Título de la experiencia"
                          className="min-h-10 flex-1 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea"
                        />
                        <button
                          type="button"
                          onClick={() => void eliminarExperiencia(indice)}
                          title="Eliminar experiencia"
                          className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                      <textarea
                        value={experiencia.descripcion}
                        onChange={(evento) =>
                          actualizarExperiencia(indice, { descripcion: evento.target.value })
                        }
                        rows={2}
                        placeholder="Descripción breve para el cliente"
                        className="w-full resize-none rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs text-lux-ink outline-none focus:border-lux-sea"
                      />
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
            >
              {error}
            </p>
          ) : null}
        </div>

        <footer className="flex shrink-0 flex-col gap-2 border-t border-slate-900/8 bg-slate-50 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            {guardando ? (
              <>
                <LoaderCircle size={13} className="animate-spin text-lux-sea" /> Guardando…
              </>
            ) : estado ? (
              <>
                <CheckCircle2 size={13} className="text-emerald-600" /> {estado}
              </>
            ) : (
              "Las fotos se guardan solas; pulsa Guardar cambios para las experiencias."
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-lux-ink transition-colors hover:bg-slate-50 sm:flex-none"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={() => void guardarTodo()}
              disabled={guardando}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:opacity-50 sm:flex-none"
            >
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : null}
              Guardar cambios
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

