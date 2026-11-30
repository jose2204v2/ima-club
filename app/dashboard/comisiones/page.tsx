"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import {
  Anchor,
  Check,
  CircleDollarSign,
  Clock,
  LoaderCircle,
  Percent,
  Receipt,
} from "lucide-react";
import { confirmarComisionRecibida, marcarComisionPagadaArmador } from "@/app/actions/comisiones";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { fechaHoyISO, formatearEuros } from "@/utils/operacion";
import type { ContextoSesion } from "@/utils/sesion";

/**
 * Panel de comisiones (v3 §3.3 y §7).
 * - El armador ve lo que **debe pagar** y la marca como pagada (fecha + referencia).
 * - La agencia ve lo que **debe cobrar** y confirma la recepción.
 * - Se muestra la antigüedad de cada comisión pendiente.
 */

type Comision = Database["public"]["Tables"]["comisiones"]["Row"];
type Reserva = Pick<
  Database["public"]["Tables"]["reservas"]["Row"],
  "id" | "fecha" | "clave_franja" | "barco_id"
>;
type Barco = Pick<Database["public"]["Tables"]["barcos"]["Row"], "id" | "nombre">;

type Pestana = "pendientes" | "pagadas";

function colorEstado(estado: string): string {
  switch (estado) {
    case "pendiente":
      return "bg-amber-500/10 text-amber-400 border-amber-500/20";
    case "pagada_armador":
      return "bg-blue-500/10 text-blue-400 border-blue-500/20";
    case "pagada":
    case "confirmada":
      return "bg-emerald-500/10 text-emerald-400 border-emerald-500/20";
    default:
      return "bg-slate-500/10 text-slate-300 border-slate-500/20";
  }
}

function etiquetaEstado(estado: string): string {
  if (estado === "pagada_armador") return "pagada por el armador";
  if (estado === "pagada") return "recibida";
  return estado;
}

function diasDesde(fechaIso: string | null): number {
  if (!fechaIso) return 0;
  const dias = Math.floor((Date.now() - new Date(fechaIso).getTime()) / 86_400_000);
  return Number.isFinite(dias) && dias > 0 ? dias : 0;
}

export default function ComisionesPage() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [comisiones, setComisiones] = useState<Comision[]>([]);
  const [reservas, setReservas] = useState<Reserva[]>([]);
  const [barcos, setBarcos] = useState<Barco[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pestana, setPestana] = useState<Pestana>("pendientes");
  const [procesando, setProcesando] = useState<string | null>(null);

  const [pagoAbierto, setPagoAbierto] = useState<string | null>(null);
  const [fechaPago, setFechaPago] = useState(() => fechaHoyISO());
  const [referencia, setReferencia] = useState("");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    const [contextoActual, comisionesRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.from("comisiones").select("*").order("created_at", { ascending: true }),
    ]);

    setContexto(contextoActual);

    if (comisionesRes.error) {
      setError(comisionesRes.error.message);
      setCargando(false);
      return;
    }

    const filas = comisionesRes.data ?? [];
    setComisiones(filas);

    const reservaIds = Array.from(
      new Set(filas.map((c) => c.reserva_id).filter((id): id is string => Boolean(id)))
    );

    if (reservaIds.length === 0) {
      setReservas([]);
      setBarcos([]);
      setCargando(false);
      return;
    }

    const { data: reservasData } = await supabase
      .from("reservas")
      .select("id, fecha, clave_franja, barco_id")
      .in("id", reservaIds);

    setReservas(reservasData ?? []);

    const barcoIds = Array.from(
      new Set((reservasData ?? []).map((r) => r.barco_id).filter((id): id is string => Boolean(id)))
    );

    if (barcoIds.length > 0) {
      const { data: barcosData } = await supabase
        .from("barcos")
        .select("id, nombre")
        .in("id", barcoIds);
      setBarcos(barcosData ?? []);
    } else {
      setBarcos([]);
    }

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const empresaActivaId = contexto?.empresaActivaId ?? null;

  const esArmador = useMemo(
    () => comisiones.some((c) => c.owner_id === empresaActivaId),
    [comisiones, empresaActivaId]
  );
  const esAgencia = useMemo(
    () => comisiones.some((c) => c.agency_id === empresaActivaId),
    [comisiones, empresaActivaId]
  );

  const visibles = useMemo(() => {
    if (!empresaActivaId) return [];
    return comisiones.filter(
      (c) => c.owner_id === empresaActivaId || c.agency_id === empresaActivaId
    );
  }, [comisiones, empresaActivaId]);

  const pendientes = visibles.filter(
    (c) => c.estado === "pendiente" || c.estado === "pagada_armador"
  );
  const pagadas = visibles.filter((c) => c.estado === "pagada" || c.estado === "confirmada");
  const listado = pestana === "pendientes" ? pendientes : pagadas;

  const totalPendiente = pendientes
    .filter((c) => c.estado === "pendiente")
    .reduce((total, c) => total + Number(c.commission_amount ?? 0), 0);

  const totalCobrado = pagadas.reduce(
    (total, c) => total + Number(c.commission_amount ?? 0),
    0
  );

  const handleMarcarPagada = async (comisionId: string) => {
    setProcesando(comisionId);
    const resultado = await marcarComisionPagadaArmador({
      comisionId,
      fecha: fechaPago,
      referencia,
    });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Comisión marcada como pagada. La agencia debe confirmar la recepción.");
    setPagoAbierto(null);
    setReferencia("");
    await cargar();
  };

  const handleConfirmar = async (comisionId: string) => {
    setProcesando(comisionId);
    const resultado = await confirmarComisionRecibida({ comisionId });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Comisión confirmada como recibida.");
    await cargar();
  };

  const nombreBarco = (reservaId: string | null): string => {
    const reserva = reservas.find((r) => r.id === reservaId);
    if (!reserva) return "Reserva";
    return barcos.find((b) => b.id === reserva.barco_id)?.nombre ?? "Barco";
  };

  const fechaReserva = (reservaId: string | null): string | null => {
    const reserva = reservas.find((r) => r.id === reservaId);
    return reserva?.fecha ?? null;
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-2">
          <CircleDollarSign className="text-emerald-400" size={28} /> Comisiones
        </h1>
        <p className="text-slate-400 mt-1">
          Liquidación manual en dos pasos (v3 §7): el armador marca el pago y la agencia confirma la
          recepción.
        </p>
        <div className="flex flex-wrap gap-2 mt-3">
          {esArmador && (
            <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-full border border-rose-500/30 bg-rose-500/10 text-rose-300">
              Armador · pagas
            </span>
          )}
          {esAgencia && (
            <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-300">
              Agencia · cobras
            </span>
          )}
          {contexto?.empresaActiva && (
            <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-full border border-white/10 bg-white/5 text-slate-300">
              {contexto.empresaActiva.empresaNombre}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
          <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
            {esAgencia && !esArmador ? "Pendiente de cobrar" : "Pendiente de pagar"}
          </p>
          <p className="text-2xl font-bold text-amber-400 mt-1">{formatearEuros(totalPendiente)}</p>
          <p className="text-xs text-slate-500 mt-1">{pendientes.length} comisión(es)</p>
        </div>
        <div className="bg-white/5 border border-white/10 rounded-2xl p-5">
          <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">Liquidadas</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{formatearEuros(totalCobrado)}</p>
          <p className="text-xs text-slate-500 mt-1">{pagadas.length} comisión(es)</p>
        </div>
      </div>

      <div className="flex gap-2 border-b border-white/10 pb-2">
        {(["pendientes", "pagadas"] as Pestana[]).map((valor) => (
          <button
            key={valor}
            type="button"
            onClick={() => setPestana(valor)}
            className={`px-3 py-2 text-sm font-medium rounded-t-lg transition-colors ${
              pestana === valor
                ? "text-emerald-400 border-b-2 border-emerald-400 bg-white/5"
                : "text-slate-400 hover:text-white hover:bg-white/5"
            }`}
          >
            {valor === "pendientes" ? "Pendientes" : "Pagadas"}
          </button>
        ))}
      </div>

      {cargando ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
          <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> Cargando comisiones...
        </div>
      ) : listado.length === 0 ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
          No hay comisiones {pestana === "pendientes" ? "pendientes" : "liquidadas"} en esta empresa.
        </div>
      ) : (
        <div className="space-y-3">
          {listado.map((comision) => {
            const esMiaComoArmador = comision.owner_id === empresaActivaId;
            const abierto = pagoAbierto === comision.id;

            return (
              <article
                key={comision.id}
                className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-white font-semibold flex items-center gap-2">
                      <Anchor size={15} className="text-blue-400" />
                      {nombreBarco(comision.reserva_id)}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Salida {fechaReserva(comision.reserva_id) ?? "sin fecha"} ·{" "}
                      {esMiaComoArmador ? "pagas a la agencia" : "cobras del armador"}
                    </p>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${colorEstado(comision.estado)}`}
                  >
                    {etiquetaEstado(comision.estado)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                  <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                    <p className="text-slate-500 text-[9px] uppercase font-bold">Base</p>
                    <p className="text-white mt-0.5">{formatearEuros(comision.base_amount)}</p>
                  </div>
                  <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                    <p className="text-slate-500 text-[9px] uppercase font-bold flex items-center gap-1">
                      <Percent size={10} /> Comisión
                    </p>
                    <p className="text-white mt-0.5">
                      {Number(comision.porcentaje ?? 0).toFixed(2)} %
                    </p>
                  </div>
                  <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                    <p className="text-slate-500 text-[9px] uppercase font-bold">Importe</p>
                    <p className="text-emerald-400 font-bold mt-0.5">
                      {formatearEuros(comision.commission_amount)}
                    </p>
                  </div>
                  <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                    <p className="text-slate-500 text-[9px] uppercase font-bold flex items-center gap-1">
                      <Clock size={10} /> Antigüedad
                    </p>
                    <p className="text-white mt-0.5">{diasDesde(comision.created_at)} días</p>
                  </div>
                </div>

                {comision.referencia && (
                  <p className="text-xs text-slate-400 flex items-center gap-1">
                    <Receipt size={12} /> Ref. {comision.referencia}
                    {comision.pagada_el &&
                      ` · ${new Date(comision.pagada_el).toLocaleDateString()}`}
                  </p>
                )}

                {esMiaComoArmador && comision.estado === "pendiente" && (
                  <div>
                    {!abierto ? (
                      <button
                        type="button"
                        onClick={() => setPagoAbierto(comision.id)}
                        className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors flex items-center justify-center gap-1"
                      >
                        <Check size={15} /> Marcar como pagada
                      </button>
                    ) : (
                      <div className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-2">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="date"
                            value={fechaPago}
                            onChange={(e) => setFechaPago(e.target.value)}
                            className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-emerald-400"
                          />
                          <input
                            type="text"
                            placeholder="Referencia (transferencia, Bizum…)"
                            value={referencia}
                            onChange={(e) => setReferencia(e.target.value)}
                            className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-emerald-400"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleMarcarPagada(comision.id)}
                            disabled={procesando === comision.id}
                            className="flex-1 bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold py-2 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1"
                          >
                            {procesando === comision.id ? (
                              <LoaderCircle size={14} className="animate-spin" />
                            ) : (
                              <Check size={14} />
                            )}
                            Confirmar pago
                          </button>
                          <button
                            type="button"
                            onClick={() => setPagoAbierto(null)}
                            className="px-3 py-2 text-sm text-slate-300 bg-white/5 border border-white/10 rounded-lg"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!esMiaComoArmador && comision.estado === "pagada_armador" && (
                  <button
                    type="button"
                    onClick={() => void handleConfirmar(comision.id)}
                    disabled={procesando === comision.id}
                    className="w-full sm:w-auto bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                  >
                    {procesando === comision.id ? (
                      <LoaderCircle size={15} className="animate-spin" />
                    ) : (
                      <Check size={15} />
                    )}
                    Confirmar recepción
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}