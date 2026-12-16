"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import {
  Anchor,
  ArrowUpRight,
  CalendarCheck,
  CheckCircle2,
  CircleDollarSign,
  Clock,
  FileText,
  Gift,
  Package,
  Ship,
  Target,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  AnimatedNumber,
  StaggerGrid,
  StaggerItem,
  type FormatoNumero,
} from "./components/MotionPrimitives";
import ChecklistReserva from "./components/ChecklistReserva";

/**
 * Resumen del dashboard adaptado a la empresa activa y al puesto (v3 §3.2–§3.3).
 * Recibe los KPI ya calculados en el servidor; aquí solo se pinta la UI con el
 * sistema visual "Superyacht Charter": tarjetas blancas, barra de acento por KPI
 * e iconografía náutica.
 */

export type ClaveKpi =
  | "barcos"
  | "reservas"
  | "salidas"
  | "comisiones"
  | "cobros"
  | "leads"
  | "tbc"
  | "confirmadas"
  | "extras"
  | "servicios";

export type Kpi = {
  clave: ClaveKpi;
  titulo: string;
  valor: string;
  detalle: string;
};

export type SalidaProxima = {
  id: string;
  fecha: string;
  claveFranja: string;
  estado: string;
  barco: string | null;
  titular: string | null;
};

const ICONOS: Record<ClaveKpi, LucideIcon> = {
  barcos: Ship,
  reservas: CalendarCheck,
  salidas: Clock,
  comisiones: CircleDollarSign,
  cobros: CircleDollarSign,
  leads: Target,
  tbc: FileText,
  confirmadas: CheckCircle2,
  extras: Gift,
  servicios: Package,
};

/** Alterna turquesa (operación) y champán (dinero) para dar jerarquía visual. */
const ACENTOS: Record<ClaveKpi, { barra: string; icono: string }> = {
  barcos: {
    barra: "from-lux-turquoise to-lux-sea",
    icono: "bg-lux-turquoise/10 text-lux-sea ring-lux-turquoise/20",
  },
  reservas: {
    barra: "from-lux-sea to-lux-aqua",
    icono: "bg-lux-sea/10 text-lux-sea ring-lux-sea/20",
  },
  salidas: {
    barra: "from-lux-turquoise to-lux-aqua",
    icono: "bg-lux-turquoise/10 text-lux-sea ring-lux-turquoise/20",
  },
  comisiones: {
    barra: "from-lux-champagne to-lux-champagne-soft",
    icono: "bg-lux-champagne/10 text-lux-champagne ring-lux-champagne/25",
  },
  cobros: {
    barra: "from-lux-champagne to-lux-champagne-soft",
    icono: "bg-lux-champagne/10 text-lux-champagne ring-lux-champagne/25",
  },
  leads: {
    barra: "from-lux-turquoise to-lux-sea",
    icono: "bg-lux-turquoise/10 text-lux-sea ring-lux-turquoise/20",
  },
  tbc: {
    barra: "from-lux-champagne to-lux-champagne-soft",
    icono: "bg-lux-champagne/10 text-lux-champagne ring-lux-champagne/25",
  },
  confirmadas: {
    barra: "from-emerald-500 to-lux-turquoise",
    icono: "bg-emerald-500/10 text-emerald-700 ring-emerald-500/20",
  },
  extras: {
    barra: "from-lux-turquoise to-lux-aqua",
    icono: "bg-lux-turquoise/10 text-lux-sea ring-lux-turquoise/20",
  },
  servicios: {
    barra: "from-lux-sea to-lux-turquoise",
    icono: "bg-lux-sea/10 text-lux-sea ring-lux-sea/20",
  },
};

const ACENTO_POR_DEFECTO = {
  barra: "from-lux-turquoise to-lux-champagne",
  icono: "bg-lux-turquoise/10 text-lux-sea ring-lux-turquoise/20",
};

function colorEstado(estado: string): string {
  if (estado === "confirmada")
    return "bg-lux-turquoise/10 text-lux-sea border-lux-turquoise/30";
  if (estado === "en_curso") return "bg-amber-500/10 text-amber-700 border-amber-500/30";
  if (estado === "completada" || estado === "pagada")
    return "bg-emerald-500/10 text-emerald-700 border-emerald-500/30";
  return "bg-slate-500/10 text-slate-600 border-slate-400/30";
}

/**
 * Convierte el texto de un KPI en número **solo si es seguro animarlo**
 * (Fase 6). Si el valor lleva texto ("8 barcos"), se pinta tal cual.
 */
function numeroDeKpi(valor: string): number | null {
  if (/[a-záéíóúñ]/i.test(valor)) return null;

  const limpio = valor
    .replace(/[€%\s]/g, "")
    .replace(/\.(?=\d{3}(\D|$))/g, "")
    .replace(",", ".");

  if (!/\d/.test(limpio)) return null;

  const numero = Number(limpio);
  return Number.isFinite(numero) ? numero : null;
}

export default function ResumenDashboard({
  nombre,
  empresaNombre,
  tipoEtiqueta,
  puesto,
  kpis,
  salidas,
  accion,
  hero = true,
}: {
  nombre: string;
  empresaNombre: string;
  tipoEtiqueta: string;
  puesto: string | null;
  kpis: Kpi[];
  salidas: SalidaProxima[];
  accion: { href: string; label: string };
  /** `false` cuando la página ya pinta el `HeroNautico` (Fase 6). */
  hero?: boolean;
}) {
  const primerNombre = nombre.split(" ")[0] || nombre;
  const mostrarTitular = salidas.some((salida) => Boolean(salida.titular));

  return (
    <div className="space-y-6">
      {/* CABECERA */}
      {hero ? (
      <motion.section
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="card-luxury relative overflow-x-clip overflow-y-visible p-6 md:p-8"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-lux-turquoise/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-lux-champagne/15 blur-3xl" />
        <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-turquoise via-lux-champagne to-transparent" />

        <div className="relative z-10 flex flex-wrap items-start gap-x-5 gap-y-5 md:flex-row md:items-end md:justify-between">
          <div className="min-w-0 flex-1 basis-64">
            <p className="lux-eyebrow">THE TRIBE</p>
            <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-lux-ink md:text-4xl">
              Hola, {primerNombre}
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-600">
              Este es el resumen de{" "}
              <span className="font-semibold text-lux-ink">{empresaNombre}</span> hoy.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="lux-pill border-lux-turquoise/25 bg-lux-turquoise/10 text-lux-sea">
                <Anchor size={11} /> {tipoEtiqueta}
              </span>
              {puesto && (
                <span className="lux-pill border-lux-champagne/30 bg-lux-champagne/10 text-lux-champagne">
                  {puesto}
                </span>
              )}
            </div>
          </div>

          <Link
            href={accion.href}
            className="group inline-flex items-center gap-2 self-start rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-all hover:-translate-y-0.5 hover:shadow-[0_22px_42px_-20px_rgba(2,132,199,0.85)] md:self-auto"
          >
            {accion.label}
            <ArrowUpRight size={16} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </motion.section>
      ) : null}

      {/* KPI — aparición escalonada y contador animado (Fase 6) */}
      <div data-seccion-tour="kpis-inicio">
      <StaggerGrid className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icono = ICONOS[kpi.clave] ?? TrendingUp;
          const acento = ACENTOS[kpi.clave] ?? ACENTO_POR_DEFECTO;
          const numero = numeroDeKpi(kpi.valor);
          const formato: FormatoNumero = kpi.valor.includes("€") ? "euros" : "entero";

          return (
            <StaggerItem key={kpi.clave} className="h-full">
              <article className="card-luxury card-luxury-hover relative flex h-full flex-col overflow-hidden p-5">
                <span className={`absolute inset-x-0 top-0 h-1 bg-gradient-to-r ${acento.barra}`} />
                <div className="pointer-events-none absolute -bottom-6 -right-5 text-slate-900/[0.04]">
                  <Icono size={88} />
                </div>
                <div className="relative z-10">
                  <div className="mb-3 flex items-center gap-2.5">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl ring-1 ${acento.icono}`}
                    >
                      <Icono size={17} />
                    </span>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
                      {kpi.titulo}
                    </p>
                  </div>
                  {numero === null ? (
                    <p className="font-display text-3xl font-semibold tracking-tight text-lux-ink">
                      {kpi.valor}
                    </p>
                  ) : (
                    <AnimatedNumber
                      value={numero}
                      formato={formato}
                      className="font-display text-3xl font-semibold tracking-tight text-lux-ink"
                    />
                  )}
                  <p className="mt-1 text-[11px] text-slate-500">{kpi.detalle}</p>
                </div>
              </article>
            </StaggerItem>
          );
        })}
      </StaggerGrid>
      </div>

      {/* PRÓXIMAS SALIDAS */}
      <motion.section
        data-seccion-tour="salidas-inicio"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.35 }}
        className="card-luxury min-w-0 overflow-x-clip"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 p-5">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold tracking-tight text-lux-ink">
              Próximas salidas
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {salidas.length === 0
                ? "Sin salidas programadas por ahora."
                : `${salidas.length} salida(s) en el calendario.`}
            </p>
          </div>
          <Link
            href="/dashboard/reservations"
            className="rounded-lg border border-slate-900/10 bg-white px-3 py-2 text-xs font-semibold text-slate-600 transition-colors hover:border-lux-sea/40 hover:text-lux-sea"
          >
            Ver todas
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left align-middle">
            <thead>
              <tr className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="px-3 py-2.5 font-semibold">Fecha</th>
                {mostrarTitular && <th className="px-3 py-2.5 font-semibold">Titular</th>}
                <th className="px-3 py-2.5 font-semibold">Barco</th>
                <th className="px-3 py-2.5 font-semibold">Franja</th>
                <th className="px-3 py-2.5 text-right font-semibold">Estado</th>
                <th className="px-3 py-2.5 font-semibold">Preparación</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/6">
              {salidas.length === 0 ? (
                <tr>
                  <td
                    colSpan={mostrarTitular ? 6 : 5}
                    className="px-6 py-10 text-center text-sm text-slate-500"
                  >
                    No hay salidas próximas.
                  </td>
                </tr>
              ) : (
                salidas.map((salida) => (
                  <tr key={salida.id} className="transition-colors hover:bg-slate-50">
                    <td className="px-3 py-3 text-sm font-semibold text-lux-ink">{salida.fecha}</td>
                    {mostrarTitular && (
                      <td className="px-3 py-3 text-sm text-slate-700">
                        {salida.titular ?? "—"}
                      </td>
                    )}
                    <td className="px-3 py-3 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1.5">
                        <Anchor size={13} className="text-lux-sea" />
                        {salida.barco ?? "Barco"}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-500">{salida.claveFranja}</td>
                    <td className="px-3 py-3 text-right">
                      <span className={`lux-pill ${colorEstado(salida.estado)}`}>
                        {salida.estado.replace("_", " ")}
                      </span>
                    </td>
                    {/* THE TRIBE 0036: checklist del día anterior (se oculta si no hay ítems) */}
                    <td className="px-3 py-3 align-top whitespace-nowrap">
                      <ChecklistReserva reservaId={salida.id} tourId="checklist-inicio" />
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </motion.section>
    </div>
  );
}
