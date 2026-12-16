"use client";

import type { ReactNode } from "react";
import { motion, useReducedMotion } from "framer-motion";
import type { LucideIcon } from "lucide-react";
import { Compass } from "lucide-react";
import { usePathname } from "next/navigation";
import { useIdioma } from "./IdiomaProvider";
import { rutaTutorialDe, solicitarTutorialSeccion } from "@/utils/tutoriales-seccion";

/**
 * Cabecera editorial náutica de las pantallas internas (Fase 6).
 *
 * Replica la estética del hero del inicio: fondo marino abisal `#071A2F` con
 * malla luminosa turquesa, orbes y filete de oro champán `#C59B27`; etiqueta
 * superior (`eyebrow`) en oro, título grande en tipografía serif blanca,
 * subtítulo claro y un **slot `acciones`** a la derecha para los botones
 * principales de cada pantalla ("+ Nuevo Barco", "+ Nueva Propuesta"…).
 *
 * No usa estado ni efectos: puede renderizarse desde Server Components y desde
 * componentes cliente.
 */

export type TonoPill = "oro" | "turquesa" | "cristal";

export type PillNautica = {
  texto: string;
  tono?: TonoPill;
};

/** Curva editorial compartida con el resto de animaciones del sistema. */
const EASE_ENTRADA = [0.22, 1, 0.36, 1] as const;

const CLASES_PILL: Record<TonoPill, string> = {
  oro: "border-lux-champagne/50 bg-white/10 text-lux-champagne-soft",
  turquesa: "border-lux-turquoise/40 bg-lux-turquoise/15 text-lux-aqua",
  cristal: "border-white/20 bg-white/10 text-white/90",
};

export default function PageHeaderNautico({
  eyebrow,
  titulo,
  subtitulo,
  pills = [],
  acciones,
  icono: Icono,
  compacto = false,
}: {
  eyebrow: string;
  titulo: string;
  subtitulo?: string;
  pills?: PillNautica[];
  acciones?: ReactNode;
  icono?: LucideIcon;
  /** Reduce el padding en pantallas muy densas (operación, capitán). */
  compacto?: boolean;
}) {
  const reducido = useReducedMotion();
  const { t, tTexto } = useIdioma();
  const pathname = usePathname();
  const tieneGuiaSeccion = rutaTutorialDe(pathname) !== null;

  return (
    <motion.section
      data-seccion-tour="cabecera-seccion"
      initial={reducido ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducido ? 0 : 0.45, ease: EASE_ENTRADA }}
      className={`hero-nautico relative isolate overflow-x-clip overflow-y-visible rounded-3xl bg-lux-navy text-white shadow-[0_34px_70px_-40px_rgba(7,26,47,0.9)] ${
        compacto ? "p-5 md:p-6" : "p-5 md:p-8"
      }`}
    >
      {/* Malla luminosa turquesa (decorativa) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "linear-gradient(rgba(14,165,233,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(14,165,233,0.22) 1px, transparent 1px)",
          backgroundSize: "46px 46px",
          maskImage: "radial-gradient(circle at 16% 6%, black 0%, transparent 70%)",
          WebkitMaskImage: "radial-gradient(circle at 16% 6%, black 0%, transparent 70%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-lux-turquoise/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 left-1/4 h-64 w-64 rounded-full bg-lux-champagne/20 blur-3xl"
      />
      {/* Filete de oro champán */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-lux-champagne to-transparent" />

      <div className="relative z-10 flex flex-wrap items-start gap-x-5 gap-y-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hero-eyebrow inline-flex max-w-full items-center gap-1.5 rounded-full border border-lux-champagne/50 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-lux-champagne-soft backdrop-blur-sm">
              {Icono ? <Icono size={12} /> : null}
              {tTexto(eyebrow)}
            </span>
            {pills.map((pill) => (
              <span
                key={pill.texto}
                className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] backdrop-blur-sm ${
                  CLASES_PILL[pill.tono ?? "cristal"]
                }`}
              >
                {tTexto(pill.texto)}
              </span>
            ))}
          </div>

          <h1 className="mt-3 font-display text-3xl font-semibold leading-[1.08] tracking-tight text-white md:text-4xl">
            {tTexto(titulo)}
          </h1>
          <div className="gold-line mt-3 w-24" />
          {subtitulo ? (
            <p className="mt-3 max-w-2xl text-sm leading-relaxed text-sky-100/80">{tTexto(subtitulo)}</p>
          ) : null}
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2 md:justify-end">
          {tieneGuiaSeccion ? (
            <button
              type="button"
              onClick={solicitarTutorialSeccion}
              aria-label={t("tutorial.seccion-abrir")}
              title={t("tutorial.seccion-abrir")}
              className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-xs font-semibold text-white backdrop-blur-sm transition-all hover:-translate-y-0.5 hover:border-lux-champagne/70 hover:bg-white/15"
            >
              <Compass size={15} className="text-lux-champagne-soft" />
              {t("tutorial.seccion-boton")}
            </button>
          ) : null}
          {acciones}
        </div>
      </div>
    </motion.section>
  );
}
