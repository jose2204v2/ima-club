"use client";

import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import {
  Anchor,
  ArrowUpRight,
  CalendarCheck,
  CheckSquare,
  CircleDollarSign,
  Gift,
  Ship,
  Tags,
  Target,
  UserCog,
  FileText,
  Users,
  Compass,
} from "lucide-react";
import { usePathname } from "next/navigation";
import { useIdioma } from "./IdiomaProvider";
import { solicitarTutorialSeccion } from "@/utils/tutoriales-seccion";
import type { LucideIcon } from "lucide-react";

/**
 * Hero banner náutico del inicio (Fase 6).
 *
 * Fondo marino abisal `#071A2F` con malla luminosa turquesa, orbes y filete de
 * oro champán `#C59B27`; tipografía editorial serif en blanco, insignias de la
 * empresa activa en oro/cristal y accesos rápidos iluminados. Contrasta con las
 * tarjetas KPI blancas que van justo debajo.
 *
 * Es un Server Component: no usa estado ni efectos, solo enlaces y estilos.
 */

export type ClaveAcceso =
  | "flota"
  | "tarifas"
  | "operacion"
  | "trabajadores"
  | "propuestas"
  | "leads"
  | "reservas"
  | "clientes"
  | "extras"
  | "comisiones"
  | "admin";

export type AccesoRapido = {
  href: string;
  label: string;
  clave: ClaveAcceso;
};

const ICONOS_ACCESO: Record<ClaveAcceso, LucideIcon> = {
  flota: Ship,
  tarifas: Tags,
  operacion: CheckSquare,
  trabajadores: UserCog,
  propuestas: FileText,
  leads: Target,
  reservas: CalendarCheck,
  clientes: Users,
  extras: Gift,
  comisiones: CircleDollarSign,
  admin: Anchor,
};

export default function HeroNautico({
  nombre,
  empresaNombre,
  tipoEtiqueta,
  puesto,
  accesos,
  accion,
}: {
  nombre: string;
  empresaNombre: string;
  tipoEtiqueta: string;
  puesto: string | null;
  accesos: AccesoRapido[];
  accion: { href: string; label: string };
}) {
  const reducido = useReducedMotion();
  const { t } = useIdioma();
  const pathname = usePathname();
  const primerNombre = nombre.split(" ")[0] || nombre;

  return (
    <motion.section
      data-seccion-tour="hero-inicio"
      initial={reducido ? false : { opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reducido ? 0 : 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="hero-nautico relative isolate overflow-x-clip overflow-y-visible rounded-3xl bg-lux-navy p-6 text-white shadow-[0_40px_80px_-40px_rgba(7,26,47,0.9)] md:p-10"
    >
      {/* Malla luminosa turquesa (decorativa) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            "linear-gradient(rgba(14,165,233,0.22) 1px, transparent 1px), linear-gradient(90deg, rgba(14,165,233,0.22) 1px, transparent 1px)",
          backgroundSize: "46px 46px",
          maskImage: "radial-gradient(circle at 18% 8%, black 0%, transparent 68%)",
          WebkitMaskImage: "radial-gradient(circle at 18% 8%, black 0%, transparent 68%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-32 h-80 w-80 rounded-full bg-lux-turquoise/30 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 left-1/3 h-72 w-72 rounded-full bg-lux-champagne/25 blur-3xl"
      />
      {/* Filete de oro champán */}
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-lux-champagne to-transparent" />

      <div className="relative z-10 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="hero-eyebrow inline-flex max-w-full items-center gap-1.5 rounded-full border border-lux-champagne/50 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-lux-champagne-soft backdrop-blur-sm">
            <Anchor size={12} className="shrink-0" /> {tipoEtiqueta}
          </span>
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-white/90 backdrop-blur-sm">
            {empresaNombre}
          </span>
          {puesto ? (
            <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-lux-turquoise/40 bg-lux-turquoise/15 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-lux-aqua backdrop-blur-sm">
              {puesto}
            </span>
          ) : null}
        </div>

        <h1 className="mt-5 font-display text-4xl font-semibold leading-[1.04] tracking-tight text-white md:text-6xl">
          Hola, {primerNombre}
        </h1>
        <div className="gold-line mt-4 w-28" />
        <p className="mt-4 max-w-2xl text-sm leading-relaxed text-sky-100/85 md:text-base">
          Tu flota, tus salidas y tus ingresos en una sola vista. El pulso del charter, hoy.
        </p>

        <div data-seccion-tour="accesos-inicio" className="mt-7 flex min-w-0 flex-wrap items-center gap-2.5">
          {accesos.map(({ href, label, clave }) => {
            const Icono = ICONOS_ACCESO[clave] ?? CalendarCheck;
            return (
              <Link
                key={href}
                href={href}
                className="group inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-lux-champagne/60 hover:bg-white/15 hover:shadow-[0_16px_30px_-18px_rgba(14,165,233,0.9)]"
              >
                <Icono
                  size={15}
                  className="text-lux-aqua transition-colors group-hover:text-lux-champagne-soft"
                />
                {label}
              </Link>
            );
          })}

          {pathname === "/dashboard" ? (
            <button
              type="button"
              onClick={solicitarTutorialSeccion}
              aria-label={t("tutorial.seccion-abrir")}
              title={t("tutorial.seccion-abrir")}
              className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2.5 text-xs font-semibold text-white backdrop-blur-sm transition-all duration-200 hover:-translate-y-0.5 hover:border-lux-champagne/60 hover:bg-white/15"
            >
              <Compass size={15} className="text-lux-champagne-soft" />
              {t("tutorial.seccion-boton")}
            </button>
          ) : null}

          <Link
            href={accion.href}
            className="group inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-lux-champagne to-lux-champagne-soft px-4 py-2.5 text-xs font-bold uppercase tracking-[0.12em] text-lux-navy shadow-[0_18px_36px_-20px_rgba(197,155,39,0.95)] transition-transform duration-200 hover:-translate-y-0.5"
          >
            {accion.label}
            <ArrowUpRight
              size={15}
              className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </Link>
        </div>
      </div>
    </motion.section>
  );
}
