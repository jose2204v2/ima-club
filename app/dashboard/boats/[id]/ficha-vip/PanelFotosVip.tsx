"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/utils/client";
import { guardarGaleriaVipBarco } from "@/app/actions/galeria-vip";
import {
  MIME_POR_TIPO,
  TAMANO_MAXIMO_IMAGEN_BYTES,
  TIPOS_IMAGEN,
  extensionSegura,
  validarArchivoSeguro,
  type TipoArchivoSeguro,
} from "@/utils/archivos-seguros";
import { toast } from "sonner";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  ImagePlus,
  Images,
  LoaderCircle,
  RotateCcw,
  Trash2,
} from "lucide-react";

/**
 * «Personalizar fotos (solo Joel VIP)» — migración 0046.
 *
 * Panel colapsable de la ficha PDF white-label (no se imprime) con el que el
 * agente VIP:
 *   * sube sus **propias fotos** por barco (bucket `barcos-media`, carpeta
 *     `<auth.uid()>/…`, Magic Bytes y 25 MB máximo),
 *   * decide qué fotos entran en la galería (propias + base de Marc) y en qué
 *     orden se pintan,
 *   * vuelve a las fotos base del armador con un clic (`seleccion_ordenada`
 *     vacía ⇒ la ficha y el portal usan `barcos.imagenes`).
 *
 * La galería base del armador (`barcos.imagenes`) nunca se toca: aquí solo se
 * guarda `public.agencia_barco_media`. El servidor revalida el rol VIP.
 */

const BUCKET = "barcos-media";
const TAMANO_MAXIMO = TAMANO_MAXIMO_IMAGEN_BYTES; // 25 MB (bucket 50 MiB)
const MAX_FOTOS = 40;

const unicas = (lista: string[]): string[] =>
  Array.from(new Set(lista.filter((url) => typeof url === "string" && url.trim().length > 0)));

/** Ruta dentro del bucket a partir de su URL pública (para poder borrarla). */
function rutaEnBucket(url: string): string | null {
  const marcador = `/object/public/${BUCKET}/`;
  const indice = url.indexOf(marcador);
  if (indice === -1) return null;
  return decodeURIComponent(url.slice(indice + marcador.length).split("?")[0]);
}

type PanelFotosVipProps = {
  barcoId: string;
  nombreBarco: string;
  /** Galería base del armador (`barcos.imagenes`): solo lectura. */
  fotosBase: string[];
  /** Fotos propias ya guardadas del agente VIP. */
  fotosPropias: string[];
  /** Selección ordenada guardada (vacía ⇒ se usan las fotos base). */
  seleccionOrdenada: string[];
};

/** Miniatura con acciones (incluir / quitar / mover / borrar). */
function Miniatura({
  url,
  indice,
  etiqueta,
  onIncluir,
  onQuitar,
  onSubir,
  onBajar,
  onEliminar,
  ocupado,
}: {
  url: string;
  indice: number | null;
  etiqueta: string;
  onIncluir?: () => void;
  onQuitar?: () => void;
  onSubir?: () => void;
  onBajar?: () => void;
  onEliminar?: () => void;
  ocupado: boolean;
}) {
  const boton =
    "inline-flex h-7 w-7 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <li className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="relative h-24 w-full bg-slate-100">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={etiqueta} loading="lazy" className="h-full w-full object-cover" />
        {indice !== null ? (
          <span className="absolute left-1.5 top-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-900/80 px-1 text-[10px] font-bold text-white">
            {indice + 1}
          </span>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1 px-1.5 py-1.5">
        {onIncluir ? (
          <button
            type="button"
            onClick={onIncluir}
            disabled={ocupado}
            title="Incluir en la galería"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 disabled:opacity-40"
          >
            <Eye size={13} /> Incluir
          </button>
        ) : null}
        {onQuitar ? (
          <button
            type="button"
            onClick={onQuitar}
            disabled={ocupado}
            title="Quitar de la galería (la foto no se borra)"
            className={`${boton} w-auto px-2 text-[11px] font-semibold`}
          >
            <EyeOff size={13} /> Quitar
          </button>
        ) : null}
        {onSubir ? (
          <button
            type="button"
            onClick={onSubir}
            disabled={ocupado || indice === 0}
            title="Mover antes"
            aria-label="Mover antes"
            className={boton}
          >
            <ArrowUp size={14} />
          </button>
        ) : null}
        {onBajar ? (
          <button
            type="button"
            onClick={onBajar}
            disabled={ocupado}
            title="Mover después"
            aria-label="Mover después"
            className={boton}
          >
            <ArrowDown size={14} />
          </button>
        ) : null}
        {onEliminar ? (
          <button
            type="button"
            onClick={onEliminar}
            disabled={ocupado}
            title="Borrar mi foto"
            aria-label="Borrar mi foto"
            className={`${boton} text-rose-600 hover:border-rose-300 hover:text-rose-700`}
          >
            <Trash2 size={14} />
          </button>
        ) : null}
      </div>
    </li>
  );
}

export default function PanelFotosVip({
  barcoId,
  nombreBarco,
  fotosBase,
  fotosPropias,
  seleccionOrdenada,
}: PanelFotosVipProps) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const inputRef = useRef<HTMLInputElement>(null);

  const [abierto, setAbierto] = useState(false);
  const [propias, setPropias] = useState<string[]>(() => unicas(fotosPropias));
  const [seleccion, setSeleccion] = useState<string[]>(() => unicas(seleccionOrdenada));
  const [subiendo, setSubiendo] = useState<{ hechas: number; total: number } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const categorias = { base: unicas(fotosBase), propias: unicas(propias) };
  const disponiblesBase = categorias.base.filter((url) => !seleccion.includes(url));
  const disponiblesPropias = categorias.propias.filter((url) => !seleccion.includes(url));
  const ocupado = guardando || subiendo !== null;
  const usandoBase = seleccion.length === 0;

  const guardar = async (
    siguiente: { propias: string[]; seleccion: string[] },
    mensaje: string
  ): Promise<boolean> => {
    setGuardando(true);
    setError(null);

    const resultado = await guardarGaleriaVipBarco({
      barcoId,
      fotosPropias: siguiente.propias,
      seleccionOrdenada: siguiente.seleccion,
    });

    setGuardando(false);
    if (!resultado.ok) {
      setError(resultado.error);
      toast.error(resultado.error);
      return false;
    }

    setPropias(resultado.data.fotosPropias);
    setSeleccion(resultado.data.seleccionOrdenada);
    toast.success(mensaje);
    router.refresh();
    return true;
  };

  const subirFotos = async (archivos: File[]) => {
    if (archivos.length === 0) return;
    setError(null);

    // Fase 8: Magic Bytes antes de tocar Storage; la ruta y el MIME salen del
    // formato detectado, no de lo que declare el navegador.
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
      setError("Ningún archivo es válido. Usa JPG, PNG, WEBP o AVIF de hasta 25 MB.");
      return;
    }
    if (propias.length + validos.length > MAX_FOTOS) {
      setError(`Máximo ${MAX_FOTOS} fotos propias por barco. Elimina alguna antes de subir más.`);
      return;
    }

    const { data: sesion } = await supabase.auth.getUser();
    const authId = sesion?.user?.id;
    if (!authId) {
      setError("Sesión no válida: vuelve a iniciar sesión.");
      return;
    }

    setSubiendo({ hechas: 0, total: validos.length });
    const urls: string[] = [];

    for (let indice = 0; indice < validos.length; indice += 1) {
      const { archivo, tipo } = validos[indice];
      const ruta = `${authId}/${barcoId}/vip-${crypto.randomUUID()}-${indice}.${extensionSegura(tipo)}`;

      const { error: errorSubida } = await supabase.storage.from(BUCKET).upload(ruta, archivo, {
        cacheControl: "3600",
        upsert: false,
        contentType: MIME_POR_TIPO[tipo],
      });

      if (errorSubida) {
        setError(errorSubida.message);
      } else {
        const { data: publica } = supabase.storage.from(BUCKET).getPublicUrl(ruta);
        urls.push(publica.publicUrl);
      }

      setSubiendo({ hechas: indice + 1, total: validos.length });
    }

    setSubiendo(null);
    if (urls.length === 0) return;

    await guardar(
      { propias: [...propias, ...urls], seleccion: [...seleccion, ...urls] },
      urls.length === 1 ? "Foto propia añadida a la galería" : `${urls.length} fotos propias añadidas`
    );
  };

  const incluir = async (url: string) => {
    if (seleccion.includes(url)) return;
    await guardar(
      { propias, seleccion: [...seleccion, url] },
      "Foto incluida en la galería de la ficha y el portal"
    );
  };

  const quitar = async (url: string) => {
    await guardar(
      { propias, seleccion: seleccion.filter((actual) => actual !== url) },
      seleccion.length <= 1
        ? "Selección vacía: se usarán las fotos base del armador"
        : "Foto quitada de la galería (la foto no se borra)"
    );
  };

  const mover = async (indice: number, delta: number) => {
    const destino = indice + delta;
    if (destino < 0 || destino >= seleccion.length) return;
    const copia = [...seleccion];
    const [movida] = copia.splice(indice, 1);
    copia.splice(destino, 0, movida);
    await guardar({ propias, seleccion: copia }, "Orden de la galería actualizado");
  };

  const eliminarPropia = async (url: string) => {
    const siguiente = {
      propias: propias.filter((actual) => actual !== url),
      seleccion: seleccion.filter((actual) => actual !== url),
    };
    setError(null);

    const ruta = rutaEnBucket(url);
    if (ruta) await supabase.storage.from(BUCKET).remove([ruta]);

    await guardar(siguiente, "Foto propia eliminada");
  };

  const usarFotosBase = async () => {
    await guardar(
      { propias, seleccion: [] },
      "Galería restablecida: la ficha y el portal usan las fotos base del armador"
    );
  };

  const archivos = (evento: React.ChangeEvent<HTMLInputElement>) => {
    const lista = Array.from(evento.target.files ?? []);
    evento.target.value = "";
    void subirFotos(lista);
  };

  return (
    <section
      data-seccion-tour="fotos-vip"
      className="ficha-vip-no-imprimir mx-auto mt-4 w-full max-w-[210mm] rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400">
            Solo agente VIP · Joel / IMA Club
          </p>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Personalizar fotos (solo Joel VIP)
          </h2>
          <p className="mt-0.5 text-[11px] leading-snug text-slate-500">
            Sube tus propias fotos de {nombreBarco}, elige cuáles se ven y en qué orden. Las fotos
            base del armador no se modifican: si no eliges ninguna, se usan tal cual.
          </p>
        </div>
        <button
          type="button"
          data-seccion-tour="fotos-vip-toggle"
          onClick={() => setAbierto((previo) => !previo)}
          aria-expanded={abierto}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:bg-white"
        >
          {abierto ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          {abierto ? "Ocultar panel" : "Personalizar fotos"}
          {seleccion.length > 0 ? (
            <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-slate-900 px-1.5 text-[10px] font-bold text-white">
              {seleccion.length}
            </span>
          ) : null}
        </button>
      </div>

      {abierto ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={inputRef}
              id="fotos-vip-archivo"
              type="file"
              accept={TIPOS_IMAGEN.map((tipo) => MIME_POR_TIPO[tipo]).join(",")}
              multiple
              className="sr-only"
              onChange={archivos}
            />
            <button
              type="button"
              data-seccion-tour="fotos-vip-subir"
              onClick={() => inputRef.current?.click()}
              disabled={ocupado || propias.length >= MAX_FOTOS}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {subiendo ? (
                <>
                  <LoaderCircle size={15} className="animate-spin" /> Subiendo {subiendo.hechas}/
                  {subiendo.total}…
                </>
              ) : (
                <>
                  <ImagePlus size={15} /> Subir mis fotos
                </>
              )}
            </button>
            <button
              type="button"
              onClick={usarFotosBase}
              disabled={ocupado || usandoBase}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={14} /> Usar fotos base del armador
            </button>
            <span className="text-[11px] text-slate-500">
              {propias.length}/{MAX_FOTOS} fotos propias · JPG, PNG, WEBP o AVIF hasta 25 MB
            </span>
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error}
            </p>
          ) : null}

          <div>
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <Images size={13} /> Galería de la ficha y del portal ({seleccion.length})
            </p>
            {usandoBase ? (
              <p className="mt-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
                Sin selección propia: la ficha A4 y el portal muestran las fotos base del armador
                (hasta 9 en la ficha). Pulsa «Incluir» en cualquier foto para crear tu selección.
              </p>
            ) : (
              <ol
                data-seccion-tour="fotos-vip-seleccion"
                className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4"
              >
                {seleccion.map((url, indice) => (
                  <Miniatura
                    key={`${url}-${indice}`}
                    url={url}
                    indice={indice}
                    etiqueta={`${nombreBarco} · galería ${indice + 1}`}
                    onQuitar={() => void quitar(url)}
                    onSubir={() => void mover(indice, -1)}
                    onBajar={() => void mover(indice, 1)}
                    onEliminar={
                      categorias.propias.includes(url) ? () => void eliminarPropia(url) : undefined
                    }
                    ocupado={ocupado}
                  />
                ))}
              </ol>
            )}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                Fotos base del armador ({disponiblesBase.length} sin incluir)
              </p>
              {disponiblesBase.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Todas las fotos base están ya en la galería.
                </p>
              ) : (
                <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {disponiblesBase.map((url, indice) => (
                    <Miniatura
                      key={`${url}-${indice}`}
                      url={url}
                      indice={null}
                      etiqueta={`${nombreBarco} · foto base ${indice + 1}`}
                      onIncluir={() => void incluir(url)}
                      ocupado={ocupado}
                    />
                  ))}
                </ul>
              )}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                Mis fotos ({categorias.propias.length})
              </p>
              {categorias.propias.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Aún no has subido fotos propias de este barco.
                </p>
              ) : disponiblesPropias.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">
                  Todas tus fotos están incluidas en la galería.
                </p>
              ) : (
                <>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Sin incluir en la galería ({disponiblesPropias.length}):
                  </p>
                  <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {disponiblesPropias.map((url, indice) => (
                      <Miniatura
                        key={`${url}-${indice}`}
                        url={url}
                        indice={null}
                        etiqueta={`${nombreBarco} · mi foto ${indice + 1}`}
                        onIncluir={() => void incluir(url)}
                        onEliminar={() => void eliminarPropia(url)}
                        ocupado={ocupado}
                      />
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>

          <p className="text-[11px] leading-snug text-slate-500">
            Cada cambio se guarda al instante en tu galería VIP de este barco. La ficha A4 muestra
            hasta 9 fotos en el orden elegido; el portal del cliente muestra la galería completa de
            tu agencia.
          </p>
        </div>
      ) : null}
    </section>
  );
}





