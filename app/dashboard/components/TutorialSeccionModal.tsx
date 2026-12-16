"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { usePathname } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Compass, X } from "lucide-react";
import { useIdioma } from "./IdiomaProvider";
import {
  EVENTO_ABRIR_TUTORIAL_SECCION,
  pasosDeSeccion,
  rutaTutorialDe,
} from "@/utils/tutoriales-seccion";
import { desplazarVerticalSuave } from "@/utils/scroll-seguro";

/**
 * Tutorial detallado por sección (Fase 14): replica la mecánica estricta de
 * `TutorialModal` (spotlight `z-[9999]`, bloqueo fuera del objetivo, tarjeta
 * Anterior/Siguiente/Finalizar + «Saltar tutorial», fallback centrado). Se
 * abre con `EVENTO_ABRIR_TUTORIAL_SECCION` desde `PageHeaderNautico` /
 * `HeroNautico` y se monta una sola vez en `DashboardShell`.
 */

const ANCHO_TARJETA = 352;
const ALTO_TARJETA = 246;
const MARGEN = 12;

type Caja = { top: number; left: number; width: number; height: number; bottom: number; right: number };

function aCaja(rect: DOMRect): Caja {
  return {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    bottom: Math.round(rect.bottom),
    right: Math.round(rect.right),
  };
}

/** Elemento enfocable: existe, mide más de 4x4 y está dentro del viewport. */
function esEnfocable(elemento: HTMLElement | null): elemento is HTMLElement {
  if (!elemento) return false;
  const rect = elemento.getBoundingClientRect();
  const estilo = window.getComputedStyle(elemento);
  return (
    rect.width > 4 &&
    rect.height > 4 &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight &&
    estilo.visibility !== "hidden" &&
    estilo.display !== "none"
  );
}

/** Objetivo: primero `data-seccion-tour`; respaldo `data-tour` (compartidos). */
function buscarObjetivo(objetivo: string): HTMLElement | null {
  const porSeccion = document.querySelector<HTMLElement>(`[data-seccion-tour="${objetivo}"]`);
  if (porSeccion) return porSeccion;
  return document.querySelector<HTMLElement>(`[data-tour="${objetivo}"]`);
}

export default function TutorialSeccionModal() {
  const { idioma, t } = useIdioma();
  const pathname = usePathname();
  const ruta = useMemo(() => rutaTutorialDe(pathname), [pathname]);
  const pasos = useMemo(() => pasosDeSeccion(pathname), [pathname]);

  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState(0);
  const [caja, setCaja] = useState<Caja | null>(null);
  const [sinObjetivo, setSinObjetivo] = useState(false);

  // Al navegar a otra ruta se abandona la guía (patrón sin efecto, como en
  // `TutorialModal`): guardar la ruta previa durante el render.
  const [rutaPrevia, setRutaPrevia] = useState(ruta);
  if (ruta !== rutaPrevia) {
    setRutaPrevia(ruta);
    setPaso(0);
    setCaja(null);
    setAbierto(false);
  }

  const abrir = useCallback(() => {
    if (pasosDeSeccion(window.location.pathname).length === 0) return;
    setPaso(0);
    setCaja(null);
    setAbierto(true);
  }, []);

  useEffect(() => {
    const alAbrir = () => abrir();
    window.addEventListener(EVENTO_ABRIR_TUTORIAL_SECCION, alAbrir);
    return () => window.removeEventListener(EVENTO_ABRIR_TUTORIAL_SECCION, alAbrir);
  }, [abrir]);

  const actual = pasos[Math.min(paso, Math.max(pasos.length - 1, 0))];
  const esUltimo = paso >= pasos.length - 1;

  /**
   * Mide el objetivo y devuelve si ya es enfocable. Solo centra/falla cuando
   * `agotar` es true: durante los reintentos por animación (o tras el
   * auto-clic) la tarjeta conserva su último encuadre en lugar de parpadear
   * al fallback.
   */
  const intentarMedir = useCallback(
    (agotar: boolean): boolean => {
      if (typeof window === "undefined" || !actual) return false;
      const elemento = buscarObjetivo(actual.objetivo);
      if (!esEnfocable(elemento)) {
        if (agotar) {
          setCaja(null);
          setSinObjetivo(true);
        }
        return false;
      }
      setSinObjetivo(false);
      const siguiente = aCaja(elemento.getBoundingClientRect());
      setCaja((previo) =>
        previo &&
        previo.top === siguiente.top &&
        previo.left === siguiente.left &&
        previo.width === siguiente.width &&
        previo.height === siguiente.height
          ? previo
          : siguiente
      );
      return true;
    },
    [actual],
  );

  /** Mide el objetivo; si no es enfocable, `caja = null` centra la tarjeta. */
  const medir = useCallback(() => {
    intentarMedir(true);
  }, [intentarMedir]);

  /**
   * Auto-navegación entre vistas: si el objetivo vive en una pestaña/toggle/
   * acordeón oculto y el paso define `prepararSelector`, se pulsa el botón
   * una única vez (nunca si el preparador coincide con el propio objetivo,
   * p. ej. `toggle-vista`) y se re-mide tras el cambio de vista.
   */
  const prepararObjetivo = useCallback((): boolean => {
    if (typeof window === "undefined" || !actual?.prepararSelector) return false;
    if (esEnfocable(buscarObjetivo(actual.objetivo))) return true;
    const selectores = Array.isArray(actual.prepararSelector)
      ? actual.prepararSelector
      : [actual.prepararSelector];
    let preparado = false;
    for (const selector of selectores) {
      const disparador = document.querySelector<HTMLElement>(selector);
      if (!disparador || !esEnfocable(disparador)) continue;
      if (
        disparador.closest(`[data-seccion-tour="${actual.objetivo}"]`) ||
        disparador.closest(`[data-tour="${actual.objetivo}"]`)
      ) {
        continue;
      }
      disparador.click();
      preparado = true;
      if (esEnfocable(buscarObjetivo(actual.objetivo))) break;
    }
    return preparado;
  }, [actual]);

  useEffect(() => {
    if (!abierto || !actual) return;
    // Si el paso abre otra vista, se pulsa ahora; el objetivo se re-mide a
    // los 250 ms (y en reintentos suaves) una vez renderizada la sub-sección.
    prepararObjetivo();
    // Solo scroll vertical (contenedor de contenido o window): jamás el
    // scroll nativo con alineación inline, que desplazaría ancestros `overflow-x-auto`.
    const objetivo = buscarObjetivo(actual.objetivo);
    if (objetivo) desplazarVerticalSuave(objetivo);
    const retrasos = [0, 250, 450, 900, 1500];
    const temporizadores = retrasos.map((retraso, indice) =>
      window.setTimeout(() => intentarMedir(indice === retrasos.length - 1), retraso),
    );
    return () => temporizadores.forEach((temporizador) => window.clearTimeout(temporizador));
  }, [abierto, actual, intentarMedir, prepararObjetivo]);

  useEffect(() => {
    if (!abierto) return;
    const alCambiar = () => medir();
    window.addEventListener("resize", alCambiar);
    window.addEventListener("scroll", alCambiar, true);
    return () => {
      window.removeEventListener("resize", alCambiar);
      window.removeEventListener("scroll", alCambiar, true);
    };
  }, [abierto, medir]);

  useEffect(() => {
    if (!abierto) return;
    const intervalo = window.setInterval(medir, 700);
    return () => window.clearInterval(intervalo);
  }, [abierto, medir]);

  /** Cierra la guía de sección (no toca el «ya visto» del tour global). */
  const cerrar = useCallback(() => setAbierto(false), []);

  /** Avanza al siguiente paso o finaliza el recorrido en el último. */
  const avanzar = useCallback(() => {
    if (paso >= pasos.length - 1) {
      cerrar();
      return;
    }
    setPaso((previo) => Math.min(previo + 1, pasos.length - 1));
  }, [cerrar, paso, pasos.length]);

  /**
   * Modo guiado estricto: un clic real sobre el elemento iluminado avanza al
   * siguiente paso —o finaliza si es el último— sin necesidad de usar la
   * tarjeta. El elemento conserva su acción porque el clic solo se observa.
   */
  useEffect(() => {
    if (!abierto || !actual) return;
    let ultimoClic = 0;
    const alHacerClic = (evento: MouseEvent) => {
      const nodo = evento.target as Element | null;
      if (!nodo || typeof nodo.closest !== "function") return;
      if (
        !nodo.closest(`[data-seccion-tour="${actual.objetivo}"]`) &&
        !nodo.closest(`[data-tour="${actual.objetivo}"]`)
      ) {
        return;
      }
      const ahora = Date.now();
      if (ahora - ultimoClic < 400) return;
      ultimoClic = ahora;
      avanzar();
    };
    document.addEventListener("click", alHacerClic, true);
    return () => document.removeEventListener("click", alHacerClic, true);
  }, [abierto, actual, avanzar]);

  const posicion = useMemo(() => {
    if (typeof window === "undefined" || !caja) {
      return { centrada: true, estilo: {} as CSSProperties };
    }
    const ancho = Math.min(ANCHO_TARJETA, window.innerWidth - MARGEN * 2);
    let top = caja.bottom + MARGEN;
    if (top + ALTO_TARJETA > window.innerHeight - MARGEN) {
      top = Math.max(MARGEN, caja.top - ALTO_TARJETA - MARGEN);
    }
    let left = caja.left + caja.width / 2 - ancho / 2;
    left = Math.min(Math.max(MARGEN, left), Math.max(MARGEN, window.innerWidth - ancho - MARGEN));
    return { centrada: false, estilo: { top, left, width: ancho } as CSSProperties };
  }, [caja]);

  if (!abierto || !actual || pasos.length === 0) return null;

  const etiquetaSeccion = `${t("tutorial.guia")} ${ruta ?? pathname ?? ""} · ${t("tutorial.paso")} ${paso + 1} ${t("tutorial.de")} ${pasos.length}`;
  const hueco = caja;

  return (
    <div className="pointer-events-none fixed inset-0 z-[9999]">
      {hueco ? (
        <>
          <div
            className="pointer-events-auto fixed left-0 right-0 top-0 bg-lux-navy/70 backdrop-blur-[1px]"
            style={{ height: Math.max(hueco.top, 0) }}
          />
          <div
            className="pointer-events-auto fixed bottom-0 left-0 right-0 bg-lux-navy/70 backdrop-blur-[1px]"
            style={{ top: hueco.bottom }}
          />
          <div
            className="pointer-events-auto fixed bg-lux-navy/70"
            style={{ top: hueco.top, height: hueco.height, left: 0, width: Math.max(hueco.left, 0) }}
          />
          <div
            className="pointer-events-auto fixed bg-lux-navy/70"
            style={{ top: hueco.top, height: hueco.height, left: hueco.right, right: 0 }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none fixed rounded-xl border-2 border-lux-turquoise/90 shadow-[0_0_0_3px_rgba(197,155,39,0.55),0_0_38px_rgba(14,165,233,0.45)] transition-all duration-200"
            style={{ top: hueco.top - 6, left: hueco.left - 6, width: hueco.width + 12, height: hueco.height + 12 }}
          />
        </>
      ) : (
        <div className="pointer-events-auto fixed inset-0 bg-lux-navy/75 backdrop-blur-sm" />
      )}

      <div
        role="dialog"
        aria-modal="true"
        aria-live="polite"
        aria-label={etiquetaSeccion}
        style={posicion.estilo}
        className={`pointer-events-auto fixed animate-scale-in overflow-x-clip rounded-2xl border border-slate-900/10 bg-white shadow-[0_34px_70px_-30px_rgba(7,26,47,0.65)] ${
          posicion.centrada
            ? "left-1/2 top-1/2 max-h-[calc(100vh-2rem)] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-visible overflow-y-auto custom-scrollbar"
            : ""
        }`}
      >
        <div className="flex gap-1 bg-slate-50 p-3">
          {pasos.map((_, indice) => (
            <div
              key={indice}
              className={`h-1.5 flex-1 rounded-full transition-colors ${
                indice <= paso
                  ? "bg-gradient-to-r from-lux-turquoise to-lux-champagne"
                  : "bg-slate-200"
              }`}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={cerrar}
          aria-label={t("tutorial.saltar")}
          className="absolute right-3 top-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2 py-1 text-[11px] font-semibold text-slate-500 shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
        >
          <X size={12} /> {t("tutorial.saltar")}
        </button>

        <div className="px-5 pb-4 pt-4">
          <p className="lux-eyebrow">{etiquetaSeccion}</p>
          <h2 className="mt-1.5 flex items-center gap-2 pr-24 font-display text-lg font-semibold leading-tight tracking-tight text-lux-ink">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20">
              <Compass size={16} />
            </span>
            {actual.titulo[idioma]}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{actual.descripcion[idioma]}</p>
          {sinObjetivo && (
            <p className="mt-3 rounded-lg border border-lux-champagne/30 bg-lux-champagne/5 p-2.5 text-[11px] leading-snug text-slate-600">
              {t("tutorial.seccion-sin-objetivo")}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-900/8 bg-slate-50 p-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setPaso((previo) => Math.max(previo - 1, 0))}
              disabled={paso === 0}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-900/10 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-lux-sea/30 disabled:opacity-40"
            >
              <ArrowLeft size={13} />
              {t("tutorial.anterior")}
            </button>
            <button
              type="button"
              onClick={avanzar}
              className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-3.5 text-xs font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5"
            >
              {esUltimo ? (
                <>
                  {t("tutorial.finalizar")} <Check size={13} />
                </>
              ) : (
                <>
                  {t("tutorial.siguiente")} <ArrowRight size={13} />
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
