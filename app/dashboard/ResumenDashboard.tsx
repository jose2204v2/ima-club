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

/**
 * Resumen del dashboard adaptado a la empresa activa y al puesto (v3 §3.2–§3.3).
 * Recibe los KPI ya calculados en el servidor; aquí solo se pinta la UI.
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

function colorEstado(estado: string): string {
  if (estado === "confirmada")
    return "bg-ibiza-turquoise/10 text-ibiza-aqua border-ibiza-turquoise/30";
  if (estado === "en_curso") return "bg-amber-400/10 text-amber-300 border-amber-400/30";
  if (estado === "completada" || estado === "pagada")
    return "bg-emerald-400/10 text-emerald-300 border-emerald-400/30";
  return "bg-slate-400/10 text-slate-300 border-slate-400/30";
}

export default function ResumenDashboard({
  nombre,
  empresaNombre,
  tipoEtiqueta,
  puesto,
  kpis,
  salidas,
  accion,
}: {
  nombre: string;
  empresaNombre: string;
  tipoEtiqueta: string;
  puesto: string | null;
  kpis: Kpi[];
  salidas: SalidaProxima[];
  accion: { href: string; label: string };
}) {
  const primerNombre = nombre.split(" ")[0] || nombre;
  const mostrarTitular = salidas.some((salida) => Boolean(salida.titular));

  return (
    <div className="space-y-6">
      {/* CABECERA */}
      <motion.section
        initial={{ opacity: 0, y: -12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="surface relative overflow-hidden p-6 md:p-8"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-ibiza-turquoise/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 left-1/3 h-48 w-48 rounded-full bg-ibiza-gold/10 blur-3xl" />

        <div className="relative z-10 flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-ibiza-gold/80">
              Boating Ibiza
            </p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-white md:text-3xl">
              Hola, {primerNombre} 👋
            </h1>
            <p className="mt-2 max-w-xl text-sm text-slate-300">
              Este es el resumen de <span className="font-semibold text-white">{empresaNombre}</span>{" "}
              hoy.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-ibiza-turquoise/30 bg-ibiza-turquoise/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ibiza-aqua">
                <Anchor size={11} /> {tipoEtiqueta}
              </span>
              {puesto && (
                <span className="inline-flex items-center rounded-full border border-ibiza-gold/30 bg-ibiza-gold/10 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-ibiza-gold">
                  {puesto}
                </span>
              )}
            </div>
          </div>

          <Link
            href={accion.href}
            className="group inline-flex items-center gap-2 self-start rounded-xl bg-gradient-to-r from-ibiza-sea to-ibiza-turquoise px-4 py-2.5 text-sm font-semibold text-white transition-all hover:-translate-y-0.5 hover:shadow-[0_18px_35px_-18px_rgba(14,165,233,0.9)] md:self-auto"
          >
            {accion.label}
            <ArrowUpRight size={16} className="transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </motion.section>

      {/* KPI */}
      <section className="stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((kpi) => {
          const Icono = ICONOS[kpi.clave] ?? TrendingUp;
          return (
            <article key={kpi.clave} className="surface surface-hover relative overflow-hidden p-5">
              <div className="pointer-events-none absolute -right-6 -top-6 text-ibiza-turquoise/10">
                <Icono size={92} />
              </div>
              <div className="relative z-10">
                <div className="mb-3 flex items-center gap-2">
                  <span className="rounded-lg bg-ibiza-turquoise/15 p-2 text-ibiza-aqua">
                    <Icono size={17} />
                  </span>
                  <p className="text-xs font-medium text-slate-300">{kpi.titulo}</p>
                </div>
                <p className="text-2xl font-bold tracking-tight text-white md:text-3xl">{kpi.valor}</p>
                <p className="mt-1 text-[11px] text-slate-400">{kpi.detalle}</p>
              </div>
            </article>
          );
        })}
      </section>

      {/* PRÓXIMAS SALIDAS */}
      <motion.section
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.35 }}
        className="surface overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 p-5">
          <div>
            <h2 className="text-lg font-semibold tracking-tight text-white">Próximas salidas</h2>
            <p className="mt-1 text-xs text-slate-400">
              {salidas.length === 0
                ? "Sin salidas programadas por ahora."
                : `${salidas.length} salida(s) en el calendario.`}
            </p>
          </div>
          <Link
            href="/dashboard/reservations"
            className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-ibiza-turquoise/40 hover:text-white"
          >
            Ver todas
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse whitespace-nowrap text-left">
            <thead>
              <tr className="bg-white/5 text-[11px] uppercase tracking-wider text-slate-400">
                <th className="px-5 py-3 font-semibold">Fecha</th>
                {mostrarTitular && <th className="px-5 py-3 font-semibold">Titular</th>}
                <th className="px-5 py-3 font-semibold">Barco</th>
                <th className="px-5 py-3 font-semibold">Franja</th>
                <th className="px-5 py-3 text-right font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {salidas.length === 0 ? (
                <tr>
                  <td
                    colSpan={mostrarTitular ? 5 : 4}
                    className="px-6 py-10 text-center text-sm text-slate-400"
                  >
                    No hay salidas próximas.
                  </td>
                </tr>
              ) : (
                salidas.map((salida) => (
                  <tr key={salida.id} className="transition-colors hover:bg-white/5">
                    <td className="px-5 py-3.5 text-sm font-semibold text-white">{salida.fecha}</td>
                    {mostrarTitular && (
                      <td className="px-5 py-3.5 text-sm text-slate-200">
                        {salida.titular ?? "—"}
                      </td>
                    )}
                    <td className="px-5 py-3.5 text-sm text-slate-300">
                      <span className="inline-flex items-center gap-1.5">
                        <Anchor size={13} className="text-ibiza-aqua" />
                        {salida.barco ?? "Barco"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-xs text-slate-400">{salida.claveFranja}</td>
                    <td className="px-5 py-3.5 text-right">
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${colorEstado(salida.estado)}`}
                      >
                        {salida.estado.replace("_", " ")}
                      </span>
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
