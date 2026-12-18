"use client";

import { useEffect, useState, useMemo } from "react";
import { createClient } from "@/utils/client";
import { motion } from "framer-motion";
import {
  Anchor,
  Compass,
  Handshake,
  PiggyBank,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { formatearNumero } from "../components/MotionPrimitives";
import { SIN_PROVENIENCIA, normalizarProveniencia } from "@/utils/proveniencia";

/**
 * Cuadro de mando comercial de la Fase 7 (Bloque 3).
 *
 * Además de la rentabilidad por barco, responde a tres preguntas de negocio:
 *   1. **¿De dónde vienen los clientes?** volumen por canal, leads que acaban en
 *      reserva y tasa de conversión, con el desglose de los motivos de «Otro».
 *   2. **¿Quién nos los trae?** ranking de `referido_por` con clientes, reservas
 *      e ingresos.
 *   3. **¿Qué barcos generan el ingreso?** ranking de flota por facturación.
 */

type BoatStat = { name: string; revenue: number };

type CanalStat = {
  canal: string;
  clientes: number;
  leads: number;
  leadsConvertidos: number;
  reservas: number;
  ingresos: number;
  volumen: number;
  conversion: number;
};

type MotivoStat = { motivo: string; total: number };

type ReferidoStat = {
  nombre: string;
  clientes: number;
  leads: number;
  reservas: number;
  ingresos: number;
};

type ClienteCrm = {
  id: string;
  proveniencia: string | null;
  proveniencia_detalle: string | null;
  referido_por: string | null;
};

type LeadCrm = {
  id: string;
  client_id: string | null;
  source: string | null;
  status: string | null;
  proveniencia: string | null;
  proveniencia_detalle: string | null;
  referido_por: string | null;
};

type ReservaCrm = {
  id: string;
  cliente_id: string | null;
  status: string | null;
  total_price: number;
  barco_id: string | null;
  barcos: { nombre: string } | null;
};

/** Importe en euros (formato español estable, sin depender de la zona horaria). */
const euros = (valor: number) => formatearNumero(valor, "euros");

// VARIANTES PARA LA ANIMACIÓN EN CASCADA
const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.1 } }
};

const item = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0 }
};

export default function ReportsPage() {
  const [loading, setLoading] = useState(true);
  const [totalRevenue, setTotalRevenue] = useState(0);
  const [totalCost, setTotalCost] = useState(0);
  const [boatStats, setBoatStats] = useState<BoatStat[]>([]);
  const [canales, setCanales] = useState<CanalStat[]>([]);
  const [motivosOtro, setMotivosOtro] = useState<MotivoStat[]>([]);
  const [referidos, setReferidos] = useState<ReferidoStat[]>([]);
  const [totalClientes, setTotalClientes] = useState(0);
  const [totalLeads, setTotalLeads] = useState(0);

  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let active = true;
    const loadReports = async () => {
      const [pagosRes, reservasRes, clientesRes, leadsRes] = await Promise.all([
        supabase.from("pagos").select("amount").eq("status", "completado"),
        supabase
          .from("reservas")
          .select("id, cliente_id, status, total_price, barco_id, barcos (nombre)")
          // 0051: informes de negocio sobre reservas vivas (las históricas del PDF no inflan ingresos).
          .eq("es_historica", false),
        supabase.from("clientes").select("id, proveniencia, proveniencia_detalle, referido_por"),
        supabase
          .from("leads")
          .select("id, client_id, source, status, proveniencia, proveniencia_detalle, referido_por"),
      ]);

      if (!active) return;

      const pagos = pagosRes.data ?? [];
      const reservas = (reservasRes.data ?? []) as unknown as ReservaCrm[];
      const clientes = (clientesRes.data ?? []) as ClienteCrm[];
      const leads = (leadsRes.data ?? []) as LeadCrm[];

      {
        // 1. Ingresos brutos y coste estimado (mismo criterio que el panel previo).
        const revenue = pagos.reduce((acc, curr) => acc + Number(curr.amount ?? 0), 0);
        setTotalRevenue(revenue);
        setTotalCost(revenue * 0.6);

        // 2. Ranking de barcos por ingresos.
        const boatsMap: Record<string, BoatStat> = {};
        reservas.forEach((reserva) => {
          const boatName = reserva.barcos?.nombre;
          const boatId = reserva.barco_id;
          if (boatName && boatId) {
            if (!boatsMap[boatId]) boatsMap[boatId] = { name: boatName, revenue: 0 };
            boatsMap[boatId].revenue += Number(reserva.total_price ?? 0);
          }
        });

        const sortedBoats = Object.values(boatsMap).sort((a, b) => b.revenue - a.revenue);
        setBoatStats(sortedBoats);

        // 3. Reservas (no canceladas) por cliente: base de la conversión por canal.
        const reservasPorCliente = new Map<string, { total: number; ingresos: number }>();
        reservas.forEach((reserva) => {
          if (!reserva.cliente_id || reserva.status === "cancelada") return;
          const actual = reservasPorCliente.get(reserva.cliente_id) ?? { total: 0, ingresos: 0 };
          actual.total += 1;
          actual.ingresos += Number(reserva.total_price ?? 0);
          reservasPorCliente.set(reserva.cliente_id, actual);
        });

        // 4. Canal de cada cliente (se hereda del lead al convertir la propuesta).
        const canalDeCliente = new Map<string, string>();
        clientes.forEach((cliente) => {
          canalDeCliente.set(
            cliente.id,
            normalizarProveniencia(cliente.proveniencia) ?? SIN_PROVENIENCIA
          );
        });

        const canalesMap = new Map<string, CanalStat>();
        const obtenerCanal = (canal: string): CanalStat => {
          const existente = canalesMap.get(canal);
          if (existente) return existente;

          const nuevo: CanalStat = {
            canal,
            clientes: 0,
            leads: 0,
            leadsConvertidos: 0,
            reservas: 0,
            ingresos: 0,
            volumen: 0,
            conversion: 0,
          };
          canalesMap.set(canal, nuevo);
          return nuevo;
        };

        clientes.forEach((cliente) => {
          const canal = obtenerCanal(canalDeCliente.get(cliente.id) ?? SIN_PROVENIENCIA);
          canal.clientes += 1;

          const reservasCliente = reservasPorCliente.get(cliente.id);
          if (reservasCliente) {
            canal.reservas += reservasCliente.total;
            canal.ingresos += reservasCliente.ingresos;
          }
        });

        leads.forEach((lead) => {
          const canalNombre =
            normalizarProveniencia(lead.proveniencia) ??
            normalizarProveniencia(lead.source) ??
            SIN_PROVENIENCIA;
          const canal = obtenerCanal(canalNombre);
          canal.leads += 1;

          // Lead convertido en reserva: tiene cliente y ese cliente ya reservó.
          if (lead.client_id && reservasPorCliente.has(lead.client_id)) {
            canal.leadsConvertidos += 1;
          }
        });

        setCanales(
          Array.from(canalesMap.values())
            .map((canal) => ({
              ...canal,
              volumen: canal.clientes + canal.leads,
              conversion: canal.leads > 0 ? (canal.leadsConvertidos / canal.leads) * 100 : 0,
            }))
            .sort((a, b) => b.volumen - a.volumen || b.ingresos - a.ingresos)
        );
        setTotalClientes(clientes.length);
        setTotalLeads(leads.length);

        // 5. Desglose de los motivos del canal «Otro» (clientes y leads).
        const motivosMap = new Map<string, number>();
        const sumarMotivo = (
          proveniencia: string | null,
          detalle: string | null,
          source?: string | null
        ) => {
          const canal = normalizarProveniencia(proveniencia) ?? normalizarProveniencia(source);
          if (canal !== "Otro") return;

          const motivo = (detalle ?? "").trim() || "Sin especificar";
          motivosMap.set(motivo, (motivosMap.get(motivo) ?? 0) + 1);
        };

        clientes.forEach((cliente) => sumarMotivo(cliente.proveniencia, cliente.proveniencia_detalle));
        leads.forEach((lead) => sumarMotivo(lead.proveniencia, lead.proveniencia_detalle, lead.source));

        setMotivosOtro(
          Array.from(motivosMap.entries())
            .map(([motivo, total]) => ({ motivo, total }))
            .sort((a, b) => b.total - a.total)
        );

        // 6. Ranking de referidos: clientes, leads, reservas e ingresos por persona.
        const referidosMap = new Map<string, ReferidoStat>();
        const registrarReferido = (nombre: string, tipo: "clientes" | "leads") => {
          const limpio = nombre.trim().replace(/\s+/g, " ");
          if (!limpio) return null;

          const clave = limpio.toLowerCase();
          if (!referidosMap.has(clave)) {
            referidosMap.set(clave, {
              nombre: limpio,
              clientes: 0,
              leads: 0,
              reservas: 0,
              ingresos: 0,
            });
          }

          const entrada = referidosMap.get(clave) as ReferidoStat;
          entrada[tipo] += 1;
          return entrada;
        };

        clientes.forEach((cliente) => {
          const entrada = registrarReferido(cliente.referido_por ?? "", "clientes");
          if (!entrada) return;

          const reservasCliente = reservasPorCliente.get(cliente.id);
          if (reservasCliente) {
            entrada.reservas += reservasCliente.total;
            entrada.ingresos += reservasCliente.ingresos;
          }
        });

        leads.forEach((lead) => {
          registrarReferido(lead.referido_por ?? "", "leads");
        });

        setReferidos(
          Array.from(referidosMap.values()).sort(
            (a, b) => b.clientes - a.clientes || b.reservas - a.reservas || b.ingresos - a.ingresos
          )
        );

        setLoading(false);
      }
    };

    loadReports();
    return () => { active = false; };
  }, [supabase]);

  const margin = totalRevenue - totalCost;
  const marginPercent = totalRevenue > 0 ? (margin / totalRevenue) * 100 : 0;
  const volumenTotalCanales = canales.reduce((total, canal) => total + canal.volumen, 0);
  const maxVolumenCanal = canales[0]?.volumen ?? 0;
  const maxIngresoBarco = boatStats[0]?.revenue ?? 0;

  if (loading) {
    return <div className="p-8 text-sm font-medium text-slate-500">Calculando métricas…</div>;
  }

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Analítica comercial"
        titulo="Proveniencia, referidos y rentabilidad"
        subtitulo="De dónde vienen tus clientes, quién te los recomienda y qué canal convierte de verdad en reservas."
        icono={Compass}
        pills={[
          { texto: `${totalClientes} clientes`, tono: "turquesa" },
          { texto: `${totalLeads} leads`, tono: "oro" },
          { texto: `${volumenTotalCanales} contactos atribuidos`, tono: "cristal" },
        ]}
      />

      {/* TARJETAS KPI ANIMADAS */}
      <motion.div
        variants={container}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-6"
      >
        <motion.div variants={item} className="card-luxury-hover rounded-2xl border-l-2 border-emerald-500/70 p-5 md:p-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100"><TrendingUp size={18} /></div>
            <p className="text-xs md:text-sm font-medium text-slate-600">Ingresos Brutos</p>
          </div>
          <p className="font-display text-2xl md:text-4xl font-semibold text-lux-ink">
            {euros(totalRevenue)}
          </p>
        </motion.div>

        <motion.div variants={item} className="card-luxury-hover rounded-2xl border-l-2 border-rose-400/70 p-5 md:p-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="p-2 rounded-xl bg-rose-50 text-rose-600 ring-1 ring-rose-100"><TrendingDown size={18} /></div>
            <p className="text-xs md:text-sm font-medium text-slate-600">Costes Estimados (60%)</p>
          </div>
          <p className="font-display text-2xl md:text-4xl font-semibold text-lux-ink">
            {euros(totalCost)}
          </p>
        </motion.div>

        <motion.div variants={item} className="card-luxury-hover rounded-2xl border-l-2 border-lux-champagne/80 p-5 md:p-6">
          <div className="flex items-center gap-2 mb-3">
            <div className="p-2 rounded-xl bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20"><PiggyBank size={18} /></div>
            <p className="text-xs md:text-sm font-medium text-slate-600">Margen Neto</p>
          </div>
          <p className="font-display text-2xl md:text-4xl font-semibold text-lux-ink">
            {euros(margin)}
          </p>
          <p className="mt-2 text-xs md:text-sm font-semibold text-lux-champagne">
            Rentabilidad del {marginPercent.toFixed(1)}%
          </p>
        </motion.div>
      </motion.div>

      {/* PROVENIENCIA DE CLIENTES Y LEADS (Bloque 3) */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.2 }}
        className="card-luxury w-full p-5 md:p-6"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="lux-eyebrow text-lux-champagne">Adquisición</p>
            <h3 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
              <Sparkles size={18} className="text-lux-sea" /> Proveniencia de clientes y leads
            </h3>
            <p className="mt-1 text-xs text-slate-500 md:text-sm">
              Volumen por canal, leads que acaban en reserva y tasa de conversión real.
            </p>
          </div>
          <span className="badge-lux border-slate-900/10 bg-slate-50 text-slate-600">
            {volumenTotalCanales} contactos atribuidos
          </span>
        </header>

        {canales.length === 0 ? (
          <p className="mt-6 text-sm text-slate-500">
            Aún no hay leads ni clientes con proveniencia registrada. Se rellena sola con el
            formulario público y con el CRM.
          </p>
        ) : (
          <div className="mt-6 space-y-5">
            {canales.map((canal, index) => {
              const ancho = maxVolumenCanal > 0 ? (canal.volumen / maxVolumenCanal) * 100 : 0;

              return (
                <div key={canal.canal}>
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-lux-ink md:text-sm">
                      {canal.canal}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        {canal.clientes} clientes
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
                        {canal.leads} leads
                      </span>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-700">
                        {canal.leadsConvertidos} a reserva
                      </span>
                      <span className="rounded-full bg-lux-champagne/15 px-2 py-0.5 font-semibold text-lux-champagne">
                        {euros(canal.ingresos)}
                      </span>
                    </span>
                  </div>

                  <div className="mt-1.5 h-3 w-full overflow-hidden rounded-full bg-slate-100">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${ancho}%` }}
                      transition={{ duration: 0.9, delay: 0.15 + index * 0.08, ease: "easeOut" }}
                      className="h-full rounded-full bg-gradient-to-r from-lux-sea via-lux-turquoise to-lux-champagne"
                    />
                  </div>

                  <p className="mt-1 text-[11px] text-slate-500">
                    {canal.reservas} reservas · tasa de conversión {canal.conversion.toFixed(1)}%
                  </p>
                </div>
              );
            })}
          </div>
        )}

        {motivosOtro.length > 0 ? (
          <div className="mt-6 rounded-xl border border-slate-900/8 bg-lux-ivory/70 p-4">
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              Motivos del canal «Otro»
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {motivosOtro.map((motivo) => (
                <span
                  key={motivo.motivo}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600"
                >
                  {motivo.motivo}
                  <span className="rounded-full bg-lux-turquoise/15 px-1.5 text-[10px] font-bold text-lux-sea">
                    {motivo.total}
                  </span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </motion.section>

      {/* RANKING DE REFERIDOS (Bloque 3) */}
      <motion.section
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3 }}
        className="card-luxury w-full p-5 md:p-6"
      >
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="lux-eyebrow text-lux-champagne">Boca a boca</p>
            <h3 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
              <Handshake size={18} className="text-lux-champagne" /> Ranking de referidos
            </h3>
            <p className="mt-1 text-xs text-slate-500 md:text-sm">
              Quién trae más clientes y reservas a la agencia (amigos, concierges y colaboradores).
            </p>
          </div>
          <span className="badge-lux border-lux-champagne/40 bg-lux-champagne/10 text-lux-champagne">
            {referidos.length} referidores
          </span>
        </header>

        {referidos.length === 0 ? (
          <p className="mt-6 text-sm text-slate-500">
            Todavía no hay clientes ni leads con «referido por». Se rellena desde el formulario
            público y desde el CRM.
          </p>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full border-collapse text-left align-middle">
              <thead>
                <tr className="border-b border-slate-900/8 bg-slate-50 text-sm text-slate-500">
                  <th className="px-3 py-3 font-medium">#</th>
                  <th className="px-3 py-3 font-medium">Referido por</th>
                  <th className="px-3 py-3 font-medium">Clientes</th>
                  <th className="px-3 py-3 font-medium">Leads</th>
                  <th className="px-3 py-3 font-medium">Reservas</th>
                  <th className="px-3 py-3 text-right font-medium">Ingresos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/5">
                {referidos.map((referido, index) => (
                  <tr key={referido.nombre} className="transition-colors hover:bg-lux-turquoise/[0.055]">
                    <td data-label="#" className="px-3 py-3 text-sm font-semibold text-slate-400">
                      {index + 1}
                    </td>
                    <td data-label="Referido por" className="px-3 py-3 text-sm font-semibold text-lux-ink">
                      {referido.nombre}
                    </td>
                    <td data-label="Clientes" className="px-3 py-3 text-sm text-slate-600">
                      {referido.clientes}
                    </td>
                    <td data-label="Leads" className="px-3 py-3 text-sm text-slate-600">
                      {referido.leads}
                    </td>
                    <td data-label="Reservas" className="px-3 py-3 text-sm text-slate-600">
                      {referido.reservas}
                    </td>
                    <td
                      data-label="Ingresos"
                      className="px-3 py-3 text-right text-sm font-semibold text-lux-champagne"
                    >
                      {euros(referido.ingresos)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </motion.section>

      {/* RANKING DE FLOTA POR INGRESOS */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.4 }}
        className="card-luxury w-full max-w-4xl p-5 md:p-6"
      >
        <h3 className="mb-6 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
          <Anchor size={18} className="text-lux-sea" /> Top barcos por ingresos
        </h3>

        {boatStats.length === 0 ? (
          <p className="text-sm text-slate-500">Aún no hay reservas para calcular el ranking.</p>
        ) : (
          <div className="space-y-5">
            {boatStats.map((boat, index) => {
              const width = maxIngresoBarco > 0 ? (boat.revenue / maxIngresoBarco) * 100 : 0;

              return (
                <div key={boat.name}>
                  <div className="mb-1.5 flex justify-between text-xs md:text-sm">
                    <span className="font-medium text-lux-ink">{boat.name}</span>
                    <span className="font-mono text-slate-500">{euros(boat.revenue)}</span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 md:h-3">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${width}%` }}
                      transition={{ duration: 1, delay: 0.4 + index * 0.1, ease: "easeOut" }}
                      className="h-2.5 rounded-full bg-gradient-to-r from-lux-navy via-lux-sea to-lux-turquoise md:h-3"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </motion.div>
    </div>
  );
}