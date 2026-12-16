"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import {
  AlertTriangle,
  Anchor,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  CircleDollarSign,
  Clock,
  HandCoins,
  LoaderCircle,
  Percent,
  Receipt,
  Users,
  X,
} from "lucide-react";
import {
  confirmarAbonoComision,
  confirmarComisionesRecibidas,
  declararCobroArmadorAgencia,
  marcarComisionesPagadasArmador,
  rechazarAbonoComision,
  registrarAbonoComision,
  subirComprobanteComision,
} from "@/app/actions/comisiones";
import HistorialMovimientos from "../components/HistorialMovimientos";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { fechaHoyISO, formatearEuros } from "@/utils/operacion";
import type { ContextoSesion } from "@/utils/sesion";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { useIdioma } from "../components/IdiomaProvider";
import { StaggerGrid, StaggerItem, InteractiveCard } from "../components/MotionPrimitives";

/**
 * Comisiones mensuales por armador (Bloque 2, v3 §7).
 *
 * - Cada **armador** es un bloque independiente («Cuenta con Marc»): las cuentas
 *   de armadores distintos nunca se mezclan, ni siquiera para un usuario con
 *   varias membresías (se filtra por la empresa activa).
 * - Dentro de cada armador, las comisiones se agrupan por **mes** (`YYYY-MM`) con
 *   su total, su estado mensual y el historial línea por línea.
 * - El **armador** liquida el mes (fecha + referencia) y la **agencia** declara el
 *   cobro o confirma la recepción cuando el armador le pagó lo debido.
 */

type LedgerRow = Database["public"]["Functions"]["comisiones_ledger"]["Returns"][number];

type EstadoMes = "pendiente" | "pagada_armador" | "pagada" | "anulada";

type MesBloque = {
  clave: string;
  etiqueta: string;
  filas: LedgerRow[];
  total: number;
  totalPendiente: number;
  estado: EstadoMes;
  idsPendientes: string[];
  idsDeclaradas: string[];
};

/** Fila de `comision_abonos` tal y como la pinta el historial (con verificación 0031). */
type AbonoFila = {
  id: string;
  monto: number;
  rol_actor: string;
  referencia: string | null;
  created_at: string;
  comprobante_url: string | null;
  metodo_pago: string | null;
  estado_verificacion: string;
  motivo_rechazo: string | null;
};

type BloqueArmador = {
  ownerId: string;
  nombre: string;
  meses: MesBloque[];
  totalPendiente: number;
  totalLiquidado: number;
};

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

function etiquetaMes(clave: string, tTextoLocal?: (textoEs: string) => string): string {
  const [anio, mes] = clave.split("-");
  const indice = Number(mes) - 1;
  if (!anio || indice < 0 || indice > 11) return clave;
  const nombreMesEs = MESES[indice];
  return `${tTextoLocal ? tTextoLocal(nombreMesEs) : nombreMesEs} ${anio}`;
}

function claveMes(fecha: string | null): string {
  if (!fecha) return "sin-fecha";
  return fecha.slice(0, 7);
}

function fechaLegible(fecha: string | null): string {
  if (!fecha) return "—";
  const [anio, mes, dia] = fecha.split("-");
  if (!anio || !mes || !dia) return fecha;
  return `${dia}/${mes}/${anio}`;
}

function fechaHoraLegible(iso: string | null): string {
  if (!iso) return "—";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  return `${dia}/${mes}/${fecha.getUTCFullYear()}`;
}

function colorEstado(estado: string): string {
  switch (estado) {
    case "pendiente":
      return "border-amber-500/30 bg-amber-500/10 text-amber-700";
    case "pagada_armador":
      return "border-blue-500/30 bg-blue-500/10 text-blue-700";
    case "pagada":
    case "confirmada":
      return "border-emerald-500/30 bg-emerald-500/10 text-emerald-700";
    default:
      return "border-slate-400/30 bg-slate-500/10 text-slate-600";
  }
}

/** Importe de la comisión ignorando las anuladas. */
const importeDe = (fila: LedgerRow): number =>
  fila.estado === "anulada" ? 0 : Number(fila.commission_amount ?? 0);

/** Estado agregado del mes: si hay pendientes manda `pendiente`. */
function estadoDelMes(filas: LedgerRow[]): EstadoMes {
  if (filas.length === 0) return "pendiente";
  if (filas.every((fila) => fila.estado === "anulada")) return "anulada";
  const todasCerradas = filas.every(
    (fila) => fila.estado === "pagada" || fila.estado === "confirmada" || fila.estado === "anulada"
  );

  if (todasCerradas) return "pagada";
  if (filas.some((fila) => fila.estado === "pendiente")) return "pendiente";
  return "pagada_armador";
}

export default function ComisionesPage() {
  const { t, tTexto } = useIdioma();
  const etiquetaEstadoComision = (estado: string): string => {
    switch (estado) {
      case "pagada_armador": return t("estado.pagada-armador");
      case "pagada":
      case "confirmada": return t("estado.recibida");
      case "anulada": return t("estado.anulada");
      case "pendiente": return t("estado.pendiente");
      default: return estado;
    }
  };
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [filas, setFilas] = useState<LedgerRow[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Record<string, boolean>>({});
  const [formAbierto, setFormAbierto] = useState<string | null>(null);
  const [idsAccion, setIdsAccion] = useState<string[]>([]);
  const [fechaPago, setFechaPago] = useState(() => fechaHoyISO());
  const [referencia, setReferencia] = useState("");
  const [abonoPara, setAbonoPara] = useState<string | null>(null);
  const [importeAbono, setImporteAbono] = useState("");
  const [refAbono, setRefAbono] = useState("");
  const [metodoAbono, setMetodoAbono] = useState("");
  const [archivoAbono, setArchivoAbono] = useState<File | null>(null);
  const [rechazandoId, setRechazandoId] = useState<string | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [abonosPorComision, setAbonosPorComision] = useState<
    Record<string, AbonoFila[]>
  >({});
  const [historialAbierto, setHistorialAbierto] = useState<Record<string, boolean>>({});

  // Sin `setCargando(true)` al inicio (ver nota en acuerdos): la carga inicial
  // nace en `true` y así no hay setState síncrono en el efecto de carga.
  const cargar = useCallback(async () => {
    setError(null);

    const [contextoActual, ledger, abonosRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.rpc("comisiones_ledger"),
      supabase.from("comision_abonos").select("id, comision_id, monto, rol_actor, referencia, created_at, comprobante_url, metodo_pago, estado_verificacion, motivo_rechazo").order("created_at", { ascending: false }),
    ]);

    setContexto(contextoActual);

    if (!abonosRes.error && abonosRes.data) {
      const porComision: Record<string, AbonoFila[]> = {};
      for (const abono of abonosRes.data as { id: string; comision_id: string | null; monto: number; rol_actor: string; referencia: string | null; created_at: string; comprobante_url: string | null; metodo_pago: string | null; estado_verificacion: string | null; motivo_rechazo: string | null }[]) {
        if (!abono.comision_id) continue;
        const lista = porComision[abono.comision_id] ?? [];
        lista.push({
          id: abono.id,
          monto: Number(abono.monto),
          rol_actor: abono.rol_actor,
          referencia: abono.referencia,
          created_at: abono.created_at,
          comprobante_url: abono.comprobante_url,
          metodo_pago: abono.metodo_pago,
          estado_verificacion: abono.estado_verificacion ?? "pendiente_confirmacion",
          motivo_rechazo: abono.motivo_rechazo,
        });
        porComision[abono.comision_id] = lista;
      }
      setAbonosPorComision(porComision);
    }

    if (ledger.error) {
      setError(ledger.error.message);
      setFilas([]);
    } else {
      setFilas((ledger.data ?? []) as LedgerRow[]);
    }

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const empresaActivaId = contexto?.empresaActivaId ?? null;
  const empresaActiva = contexto?.empresaActiva ?? null;

  const esArmador = useMemo(
    () => filas.some((fila) => fila.owner_id === empresaActivaId),
    [filas, empresaActivaId]
  );
  const esAgencia = useMemo(
    () => filas.some((fila) => fila.agency_id === empresaActivaId),
    [filas, empresaActivaId]
  );

  // El toast del abono del armador va a «pendiente de verificación»: en su vista
  // el abono declarado aún no suma a `monto_pagado` (0031).
  const armadorVista = esArmador;

  // Solo las comisiones de la empresa activa: ninguna cuenta se mezcla.
  const visibles = useMemo(() => {
    if (!empresaActivaId) return [];
    return filas.filter(
      (fila) => fila.owner_id === empresaActivaId || fila.agency_id === empresaActivaId
    );
  }, [filas, empresaActivaId]);

  const bloques = useMemo<BloqueArmador[]>(() => {
    const porArmador = new Map<string, LedgerRow[]>();

    visibles.forEach((fila) => {
      const clave = fila.owner_id ?? "sin-armador";
      const actuales = porArmador.get(clave) ?? [];
      actuales.push(fila);
      porArmador.set(clave, actuales);
    });

    return [...porArmador.entries()]
      .map(([ownerId, filasArmador]) => {
        const porMes = new Map<string, LedgerRow[]>();

        filasArmador.forEach((fila) => {
          const clave = claveMes(fila.fecha_charter);
          const actuales = porMes.get(clave) ?? [];
          actuales.push(fila);
          porMes.set(clave, actuales);
        });

        const meses: MesBloque[] = [...porMes.entries()]
          .sort((a, b) => b[0].localeCompare(a[0]))
          .map(([clave, filasMes]) => ({
            clave,
            etiqueta: clave === "sin-fecha" ? t("comisiones.sin-fecha-charter") : etiquetaMes(clave, tTexto),
            filas: filasMes,
            total: filasMes.reduce((total, fila) => total + importeDe(fila), 0),
            totalPendiente: filasMes
              .filter((fila) => fila.estado === "pendiente" || fila.estado === "pagada_armador")
              .reduce((total, fila) => total + Number(fila.commission_amount ?? 0), 0),
            estado: estadoDelMes(filasMes),
            idsPendientes: filasMes
              .filter((fila) => fila.estado === "pendiente")
              .map((fila) => fila.comision_id),
            idsDeclaradas: filasMes
              .filter((fila) => fila.estado === "pagada_armador")
              .map((fila) => fila.comision_id),
          }));

        return {
          ownerId,
          nombre: filasArmador[0]?.owner_nombre ?? "Armador",
          meses,
          totalPendiente: filasArmador
            .filter((fila) => fila.estado === "pendiente" || fila.estado === "pagada_armador")
            .reduce((total, fila) => total + Number(fila.commission_amount ?? 0), 0),
          totalLiquidado: filasArmador
            .filter((fila) => fila.estado === "pagada" || fila.estado === "confirmada")
            .reduce((total, fila) => total + Number(fila.commission_amount ?? 0), 0),
        };
      })
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [visibles, t, tTexto]);

  const totalPendiente = bloques.reduce((total, bloque) => total + bloque.totalPendiente, 0);
  const totalLiquidado = bloques.reduce((total, bloque) => total + bloque.totalLiquidado, 0);
  const lineasPendientes = visibles.filter(
    (fila) => fila.estado === "pendiente" || fila.estado === "pagada_armador"
  ).length;

  const alternarMes = (clave: string) => {
    setAbiertos((previos) => ({ ...previos, [clave]: !previos[clave] }));
  };

  const cerrarFormulario = () => {
    setFormAbierto(null);
    setIdsAccion([]);
    setReferencia("");
  };

  const abrirFormulario = (clave: string, ids: string[]) => {
    setFormAbierto(clave);
    setIdsAccion(ids);
    setReferencia("");
    setFechaPago(fechaHoyISO());
  };

  const liquidarMes = async (clave: string, ids: string[]) => {
    if (ids.length === 0) return;
    setProcesando(clave);
    const resultado = await marcarComisionesPagadasArmador({
      comisionesIds: ids,
      fecha: fechaPago,
      referencia,
    });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(
      `${t("comisiones.toast-liquidada")} ${resultado.data.actualizadas} ${t("comisiones.toast-liquidada-sufijo")}`
    );
    cerrarFormulario();
    await cargar();
  };

  const declararCobro = async (clave: string, ids: string[]) => {
    if (ids.length === 0) return;
    setProcesando(clave);
    const resultado = await declararCobroArmadorAgencia({
      comisionesIds: ids,
      fecha: fechaPago,
      referencia,
    });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(`${t("comisiones.toast-cobro")} ${resultado.data.actualizadas} ${t("comisiones.toast-cobro-sufijo")}`);
    cerrarFormulario();
    await cargar();
  };

  const confirmarRecepcion = async (clave: string, ids: string[]) => {
    if (ids.length === 0) return;
    setProcesando(clave);
    const resultado = await confirmarComisionesRecibidas({ comisionesIds: ids });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(`${t("comisiones.toast-recepcion")} ${resultado.data.actualizadas} ${t("comisiones.comision-es")}.`);
    await cargar();
  };

  const guardarAbono = async (comisionId: string, usarTotal: boolean, totalPendiente: number) => {
    const monto = usarTotal ? totalPendiente : Number(importeAbono.replace(",", "."));
    if (!Number.isFinite(monto) || monto <= 0) {
      toast.error(t("comisiones.toast-importe-cero"));
      return;
    }
    setProcesando(comisionId);
    // Comprobante opcional: se sube primero (Magic Bytes en servidor) y la URL
    // viaja con el abono; el armador puede retirarla después si se la rechazan.
    let comprobanteUrl: string | undefined;
    if (archivoAbono) {
      const formData = new FormData();
      formData.set("comisionId", comisionId);
      formData.set("archivo", archivoAbono);
      const subida = await subirComprobanteComision(formData);
      if (!subida.ok) {
        setProcesando(null);
        toast.error(subida.error);
        return;
      }
      comprobanteUrl = subida.data.url;
    }
    const resultado = await registrarAbonoComision({
      comisionId, monto,
      referencia: refAbono.trim() ? refAbono.trim() : undefined,
      metodoPago: metodoAbono.trim() ? metodoAbono.trim() : undefined,
      comprobanteUrl,
    });
    setProcesando(null);
    if (!resultado.ok) { toast.error(resultado.error); return; }
    if (armadorVista) {
      toast.success(t("comisiones.toast-abono-pendiente"));
    } else {
      toast.success(
        `${t("comisiones.toast-abono")} ${formatearEuros(resultado.data.montoPagado)} ${t("comisiones.pagado")} · ${formatearEuros(resultado.data.pendiente)} ${t("comisiones.pendiente")}.`
      );
    }
    setAbonoPara(null); setImporteAbono(""); setRefAbono(""); setMetodoAbono(""); setArchivoAbono(null);
    await cargar();
  };

  /** La agencia confirma un abono (también retracta un rechazo previo). */
  const confirmarAbono = async (abonoId: string) => {
    setProcesando(abonoId);
    const resultado = await confirmarAbonoComision({ abonoId });
    setProcesando(null);
    if (!resultado.ok) { toast.error(resultado.error); return; }
    toast.success(t("comisiones.toast-confirmado"));
    await cargar();
  };

  /** La agencia rechaza un abono pendiente con motivo (avisa al armador). */
  const rechazarAbono = async (abonoId: string) => {
    const motivo = motivoRechazo.trim();
    if (motivo.length < 3) {
      toast.error(t("comisiones.motivo-rechazo-placeholder"));
      return;
    }
    setProcesando(abonoId);
    const resultado = await rechazarAbonoComision({ abonoId, motivo });
    setProcesando(null);
    if (!resultado.ok) { toast.error(resultado.error); return; }
    toast.success(t("comisiones.toast-rechazado"));
    setRechazandoId(null); setMotivoRechazo("");
    await cargar();
  };

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Finanzas"
        titulo="Comisiones mensuales"
        subtitulo="Cada armador tiene su propia cuenta: liquida el mes, declara el cobro y confirma la recepción."
        icono={CircleDollarSign}
        pills={[
          ...(esArmador ? [{ texto: "Armador · pagas", tono: "oro" as const }] : []),
          ...(esAgencia ? [{ texto: "Agencia · cobras", tono: "turquesa" as const }] : []),
          ...(empresaActiva
            ? [{ texto: empresaActiva.empresaNombre, tono: "cristal" as const }]
            : []),
        ]}
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-700">
          Error: {error}
        </div>
      )}

      <StaggerGrid className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <StaggerItem className="h-full">
          <InteractiveCard className="card-luxury flex h-full flex-col rounded-2xl p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {esAgencia && !esArmador ? t("comisiones.pendiente-cobrar") : t("comisiones.pendiente-pagar")}
            </p>
            <p className="mt-1 text-2xl font-bold text-amber-600">
              {formatearEuros(totalPendiente)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{lineasPendientes} {t("comisiones.comision-es")}</p>
          </InteractiveCard>
        </StaggerItem>
        <StaggerItem className="h-full">
          <InteractiveCard className="card-luxury flex h-full flex-col rounded-2xl p-5">
            <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
              {t("comisiones.liquidadas")}
            </p>
            <p className="mt-1 text-2xl font-bold text-emerald-600">
              {formatearEuros(totalLiquidado)}
            </p>
            <p className="mt-1 text-xs text-slate-500">{t("comisiones.historico")}</p>
          </InteractiveCard>
        </StaggerItem>
      </StaggerGrid>

      {cargando ? (
        <div className="surface rounded-2xl p-8 text-center text-slate-500">
          <LoaderCircle className="mx-auto mb-2 animate-spin" size={22} /> {t("comisiones.cargando")}
        </div>
      ) : bloques.length === 0 ? (
        <div className="surface rounded-2xl p-8 text-center text-slate-500">
          {t("comisiones.sin-comisiones")}
        </div>
      ) : (
        <div className="space-y-6">

          {bloques.map((bloque) => {
            const armadorActivo = bloque.ownerId === empresaActivaId;

            return (
              <section key={bloque.ownerId} data-seccion-tour="cuentas-comisiones" className="card-luxury min-w-0 overflow-x-clip rounded-2xl">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 bg-lux-ivory/70 px-4 py-4 md:px-5">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-lux-navy to-lux-sea font-display text-lg font-semibold text-white">
                      {bloque.nombre.trim().charAt(0).toUpperCase() || "A"}
                    </span>
                    <div>
                      <p className="lux-eyebrow text-lux-champagne">{t("comisiones.cuenta-independiente")}</p>
                      <h2 className="font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
                        {t("comisiones.cuenta-con")} {bloque.nombre}
                      </h2>
                      <p className="text-[11px] text-slate-500">
                        {bloque.meses.length} {t("comisiones.meses")} ·{" "}
                        {bloque.meses.reduce((total, mes) => total + mes.filas.length, 0)}{" "}
                        {t("comisiones.comision-es")}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700">
                      {t("comisiones.pendiente")} {formatearEuros(bloque.totalPendiente)}
                    </span>
                    <span className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                      {t("comisiones.liquidado")} {formatearEuros(bloque.totalLiquidado)}
                    </span>
                  </div>
                </header>

                <div className="space-y-3 p-4 md:p-5">
                  {bloque.meses.map((mes) => {
                    const clave = `${bloque.ownerId}|${mes.clave}`;
                    const abierto = abiertos[clave] ?? true;
                    const trabajando = procesando === clave;
                    const formularioAbierto =
                      formAbierto !== null && formAbierto.startsWith(`${clave}|`);

                    return (
                      <article
                        key={clave}
                        className="rounded-2xl border border-slate-900/8 bg-white shadow-[var(--shadow-card)]"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                          <button
                            type="button"
                            data-tour-tab="mes-comisiones"
                            onClick={() => alternarMes(clave)}
                            className="flex items-center gap-2 text-left"
                            aria-expanded={abierto}
                          >
                            {abierto ? (
                              <ChevronDown size={16} className="text-slate-400" />
                            ) : (
                              <ChevronRight size={16} className="text-slate-400" />
                            )}
                            <span>
                              <span className="block font-display text-base font-semibold capitalize tracking-tight text-lux-ink">
                                {mes.etiqueta}
                              </span>
                              <span className="block text-[11px] text-slate-500">
                                {mes.filas.length} {t("comisiones.comision-es")} · {formatearEuros(mes.total)}
                              </span>
                            </span>
                          </button>

                          <span className={`badge-lux ${colorEstado(mes.estado)}`}>
                            {etiquetaEstadoComision(mes.estado)}
                          </span>
                        </div>

                        {abierto ? (
                          <div className="space-y-3 border-t border-slate-900/8 p-4">
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              {armadorActivo && mes.idsPendientes.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    abrirFormulario(`${clave}|liquidar`, mes.idsPendientes)
                                  }
                                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-500"
                                >
                                  <Check size={14} /> {t("comisiones.liquidar-mes")} (
                                  {formatearEuros(mes.totalPendiente)})
                                </button>
                              ) : null}

                              {!armadorActivo && mes.idsPendientes.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    abrirFormulario(`${clave}|declarar`, mes.idsPendientes)
                                  }
                                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-700 transition-colors hover:bg-amber-500/20"
                                >
                                  <HandCoins size={14} /> {t("comisiones.declarar-cobro")}
                                </button>
                              ) : null}

                              {!armadorActivo && mes.idsDeclaradas.length > 0 ? (
                                <button
                                  type="button"
                                  onClick={() => void confirmarRecepcion(clave, mes.idsDeclaradas)}
                                  disabled={trabajando}
                                  className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-50"
                                >
                                  {trabajando ? (
                                    <LoaderCircle size={14} className="animate-spin" />
                                  ) : (
                                    <Check size={14} />
                                  )}
                                  {t("comisiones.confirmar-recepcion")} ({mes.idsDeclaradas.length})
                                </button>
                              ) : null}
                            </div>


                            {formularioAbierto ? (
                              <div className="rounded-xl border border-slate-900/10 bg-lux-ivory/70 p-3">
                                <p className="mb-2 text-[11px] font-semibold text-slate-600">
                                  {armadorActivo
                                    ? t("comisiones.registra-fecha-liquidar")
                                    : t("comisiones.declara-cuando")}
                                </p>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  <input
                                    type="date"
                                    value={fechaPago}
                                    onChange={(evento) => setFechaPago(evento.target.value)}
                                    className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea"
                                  />
                                  <input
                                    type="text"
                                    placeholder={t("comisiones.referencia-placeholder")}
                                    value={referencia}
                                    onChange={(evento) => setReferencia(evento.target.value)}
                                    className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea"
                                  />
                                </div>
                                <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                                  <button
                                    type="button"
                                    disabled={trabajando || referencia.trim().length < 3}
                                    onClick={() =>
                                      void (armadorActivo ? liquidarMes : declararCobro)(
                                        clave,
                                        idsAccion
                                      )
                                    }
                                    className="inline-flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-lux-sea to-lux-turquoise px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
                                  >
                                    {trabajando ? (
                                      <LoaderCircle size={14} className="animate-spin" />
                                    ) : (
                                      <Check size={14} />
                                    )}
                                    {armadorActivo
                                      ? `${t("comisiones.liquidar-estas")} ${idsAccion.length}`
                                      : `${t("comisiones.declarar-estas")} ${idsAccion.length}`}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={cerrarFormulario}
                                    className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-xs font-semibold text-slate-600"
                                  >
                                    {t("boton.cancelar")}
                                  </button>
                                </div>
                              </div>
                            ) : null}


                            <div className="space-y-2">
                              {mes.filas.map((fila) => (
                                <div
                                  key={fila.comision_id}
                                  className="rounded-xl border border-slate-900/8 bg-slate-50/70 p-3"
                                >
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0">
                                      <p className="flex items-center gap-1.5 text-sm font-semibold text-lux-ink">
                                        <Anchor size={13} className="text-lux-sea" />{" "}
                                        {fila.barco_nombre ?? t("comun.barco")}
                                      </p>
                                      <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                                        <span className="inline-flex items-center gap-1">
                                          <CalendarDays size={11} />{" "}
                                          {fechaLegible(fila.fecha_charter)}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                          <Clock size={11} /> {fila.clave_franja ?? "—"}
                                        </span>
                                        <span className="inline-flex items-center gap-1">
                                          <Users size={11} />{" "}
                                          {fila.cliente_nombre ?? t("comisiones.cliente-agencia")}
                                        </span>
                                      </p>
                                    </div>
                                    <span className={`badge-lux ${colorEstado(fila.estado)}`}>
                                      {etiquetaEstadoComision(fila.estado)}
                                    </span>
                                  </div>


                                  <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                                    <div className="rounded-lg border border-slate-900/8 bg-white px-2 py-1.5">
                                      <p className="text-[9px] font-bold uppercase text-slate-400">
                                        {t("comisiones.base")}
                                      </p>
                                      <p className="text-lux-ink">
                                        {formatearEuros(Number(fila.base_amount ?? 0))}
                                      </p>
                                    </div>
                                    <div className="rounded-lg border border-slate-900/8 bg-white px-2 py-1.5">
                                      <p className="flex items-center gap-1 text-[9px] font-bold uppercase text-slate-400">
                                        <Percent size={9} /> %
                                      </p>
                                      <p className="text-lux-ink">
                                        {Number(fila.porcentaje ?? 0).toFixed(2)} %
                                      </p>
                                    </div>
                                    <div className="rounded-lg border border-slate-900/8 bg-white px-2 py-1.5">
                                      <p className="text-[9px] font-bold uppercase text-slate-400">
                                        {t("comisiones.importe")}
                                      </p>
                                      <p className="font-semibold text-emerald-600">
                                        {formatearEuros(Number(fila.commission_amount ?? 0))}
                                      </p>
                                    </div>
                                    <div className="rounded-lg border border-slate-900/8 bg-white px-2 py-1.5">
                                      <p className="text-[9px] font-bold uppercase text-slate-400">
                                        {t("comisiones.pago")}
                                      </p>
                                      <p className="text-lux-ink">
                                        {fila.pagada_el ? fechaHoraLegible(fila.pagada_el) : "—"}
                                      </p>
                                    </div>
                                  </div>

                                  <p className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-slate-500">
                                    <Receipt size={11} />
                                    {fila.referencia
                                      ? `Ref. ${fila.referencia}`
                                      : t("comisiones.sin-referencia")}
                                    {fila.confirmada_el
                                      ? ` · ${t("comisiones.confirmada-el")} ${fechaHoraLegible(fila.confirmada_el)}`
                                      : ""}
                                    {fila.declarada_por_agencia
                                      ? ` · ${t("comisiones.declarada-agencia")}`
                                      : ""}
                                  </p>

                                  {armadorActivo && fila.estado === "pendiente" ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        abrirFormulario(`${clave}|liquidar`, [fila.comision_id])
                                      }
                                      className="mt-2 inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20"
                                    >
                                      <Check size={12} /> {t("comisiones.liquidar-esta")}
                                    </button>
                                  ) : null}

                                  {(() => {
                                    const totalFila = importeDe(fila);
                                    const pagadoFila = fila.estado === "anulada" ? 0
                                      : Number((fila as { monto_pagado?: number | null }).monto_pagado ?? 0);
                                    const pendienteFila = Math.max(0, Math.round((totalFila - pagadoFila) * 100) / 100);
                                    const pct = totalFila > 0 ? Math.min(100, Math.round((pagadoFila / totalFila) * 100)) : 0;
                                    const esParte = armadorActivo || empresaActivaId === fila.agency_id;
                                    return (
                                      <div className="mt-3 space-y-2">
                                        <div>
                                          <div className="flex flex-wrap justify-between gap-1 text-[11px] font-semibold">
                                            <span className="text-slate-600">{armadorActivo ? t("comisiones.pagado") : t("comisiones.recibido")}: {formatearEuros(pagadoFila)}</span>
                                            <span className="text-amber-700">{t("comisiones.pendiente")}: {formatearEuros(pendienteFila)}</span>
                                            <span className="text-slate-500">{t("comisiones.total")}: {formatearEuros(totalFila)}</span>
                                          </div>
                                          <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-200">
                                            <div className="h-full rounded-full bg-gradient-to-r from-lux-sea to-lux-turquoise transition-all duration-500" style={{ width: `${pct}%` }} />
                                          </div>
                                        </div>
                                        {esParte && pendienteFila > 0 && fila.estado !== "anulada" ? (
                                          abonoPara === fila.comision_id ? (
                                            <div className="rounded-lg border border-slate-900/10 bg-white p-3">
                                              <p className="mb-2 text-[11px] font-semibold text-slate-600">
                                                {armadorActivo ? t("comisiones.registra-parcial") : t("comisiones.declara-recibido")}
                                              </p>
                                              <div className="flex flex-wrap gap-1.5">
                                                <button type="button" onClick={() => void guardarAbono(fila.comision_id, true, pendienteFila)} disabled={procesando === fila.comision_id} className="inline-flex min-h-9 items-center rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-semibold text-white disabled:opacity-50">
                                                  {t("comisiones.total-pendiente")} · {formatearEuros(pendienteFila)}
                                                </button>
                                                <button type="button" onClick={() => setAbonoPara(null)} className="inline-flex min-h-9 items-center rounded-lg border border-slate-900/12 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600">{t("boton.cancelar")}</button>
                                              </div>
                                              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                <input type="number" min="0" step="0.01" placeholder={t("comisiones.importe-parcial")} value={importeAbono} onChange={(e) => setImporteAbono(e.target.value)} className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea" />
                                                <input type="text" placeholder={t("comisiones.referencia-corta")} value={refAbono} onChange={(e) => setRefAbono(e.target.value)} className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea" />
                                              </div>
                                              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                                                <input type="text" placeholder={t("comisiones.metodo-pago")} value={metodoAbono} onChange={(e) => setMetodoAbono(e.target.value)} className="min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea" />
                                                <label className="flex min-h-10 cursor-pointer items-center rounded-lg border border-dashed border-slate-900/15 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-lux-sea/50 hover:text-lux-ink">
                                                  <Receipt size={13} className="mr-1.5" />
                                                  {archivoAbono ? archivoAbono.name : t("comisiones.comprobante")}
                                                  <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => setArchivoAbono(e.target.files?.[0] ?? null)} />
                                                </label>
                                              </div>
                                              {armadorActivo ? (
                                                <p className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-500">
                                                  <Clock size={12} className="mt-0.5 shrink-0" /> {t("comisiones.pendiente-confirmacion-nota")}
                                                </p>
                                              ) : null}
                                              <button type="button" onClick={() => void guardarAbono(fila.comision_id, false, pendienteFila)} disabled={procesando === fila.comision_id} className="mt-2 inline-flex min-h-10 items-center rounded-lg bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
                                                {procesando === fila.comision_id ? t("comisiones.guardando") : t("comisiones.registrar-abono")}
                                              </button>
                                            </div>
                                          ) : (
                                            <button data-seccion-tour="abonos-comisiones" type="button" onClick={() => { setAbonoPara(fila.comision_id); setImporteAbono(""); setRefAbono(""); }} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20">
                                              <Check size={12} /> {t("comisiones.registrar-pago-abono")}
                                            </button>
                                          )
                                        ) : null}
                                        <button type="button" data-tour-tab="historial-abonos-comisiones" onClick={() => setHistorialAbierto((prev) => ({ ...prev, [fila.comision_id]: !historialAbierto[fila.comision_id] }))} aria-expanded={historialAbierto[fila.comision_id] ?? false} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-900/10 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 transition-colors hover:border-lux-sea/40 hover:text-lux-ink">
                                          {historialAbierto[fila.comision_id] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                                          {t("comisiones.historial-abonos")} ({(abonosPorComision[fila.comision_id] ?? []).length})
                                        </button>
                                        {historialAbierto[fila.comision_id] ? (
                                          <div className="space-y-1.5 rounded-lg border border-slate-900/8 bg-white p-2.5">
                                            {(abonosPorComision[fila.comision_id] ?? []).length === 0 ? (
                                              <p className="text-[11px] text-slate-500">{t("comisiones.sin-abonos")}</p>
                                            ) : (abonosPorComision[fila.comision_id] ?? []).map((abono) => (
                                              <div key={abono.id} className="space-y-1.5 rounded-lg border border-slate-900/8 bg-slate-50/70 p-2.5">
                                                <p className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                                                  <span><strong className="text-lux-ink">{formatearEuros(abono.monto)}</strong>{" · "}{abono.rol_actor === "armador" ? t("comisiones.armador") : t("comisiones.agencia")}{abono.referencia ? ` · ${abono.referencia}` : ""}{abono.metodo_pago ? ` · ${abono.metodo_pago}` : ""}</span>
                                                  <span className="text-slate-400">{fechaHoraLegible(abono.created_at)}</span>
                                                </p>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                  <span className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${abono.estado_verificacion === "confirmado" ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700" : abono.estado_verificacion === "rechazado" ? "border-red-500/30 bg-red-500/10 text-red-600" : "border-amber-500/30 bg-amber-500/10 text-amber-700"}`}>
                                                    {abono.estado_verificacion === "confirmado" ? t("comisiones.estado-confirmado") : abono.estado_verificacion === "rechazado" ? t("comisiones.estado-rechazado") : t("comisiones.estado-pendiente-verificacion")}
                                                  </span>
                                                  {abono.comprobante_url ? (
                                                    <a href={abono.comprobante_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-900/12 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 transition-colors hover:border-lux-sea/40 hover:text-lux-ink">
                                                      <Receipt size={11} /> {t("comisiones.ver-comprobante")}
                                                    </a>
                                                  ) : null}
                                                  {!armadorActivo && abono.estado_verificacion !== "confirmado" ? (
                                                    <>
                                                      <button data-seccion-tour="verificacion-abonos" type="button" onClick={() => void confirmarAbono(abono.id)} disabled={procesando === abono.id} className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2 py-1 text-[10px] font-semibold text-white disabled:opacity-50">
                                                        {procesando === abono.id ? <LoaderCircle size={11} className="animate-spin" /> : <Check size={11} />}
                                                        {t("comisiones.confirmar-abono")}
                                                      </button>
                                                      <button type="button" onClick={() => { setRechazandoId(abono.id); setMotivoRechazo(""); }} className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-500/10 px-2 py-1 text-[10px] font-semibold text-red-600 transition-colors hover:bg-red-500/20">
                                                        <X size={11} /> {t("comisiones.rechazar-abono")}
                                                      </button>
                                                    </>
                                                  ) : null}
                                                </div>
                                                {abono.estado_verificacion === "rechazado" && abono.motivo_rechazo ? (
                                                  <p className="text-[11px] text-red-600">{t("comisiones.rechazado-nota")} {abono.motivo_rechazo}</p>
                                                ) : null}
                                                {rechazandoId === abono.id ? (
                                                  <div className="flex flex-wrap items-center gap-1.5">
                                                    <input type="text" placeholder={t("comisiones.motivo-rechazo-placeholder")} value={motivoRechazo} onChange={(e) => setMotivoRechazo(e.target.value)} className="min-h-9 min-w-[220px] flex-1 rounded-lg border border-red-500/30 bg-white px-3 py-2 text-xs text-lux-ink outline-none focus:border-red-400" />
                                                    <button type="button" onClick={() => void rechazarAbono(abono.id)} disabled={procesando === abono.id} className="inline-flex min-h-9 items-center rounded-lg bg-red-600 px-3 py-2 text-[11px] font-semibold text-white disabled:opacity-50">
                                                      {t("comisiones.rechazar-abono")}
                                                    </button>
                                                    <button type="button" onClick={() => setRechazandoId(null)} className="min-h-9 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-[11px] font-semibold text-slate-600">
                                                      {t("boton.cancelar")}
                                                    </button>
                                                  </div>
                                                ) : null}
                                              </div>
                                            ))}
                                          </div>
                                        ) : null}
                                      </div>
                                    );
                                  })()}
                                </div>
                              ))}
                            </div>

                            {mes.estado === "pagada_armador" && !armadorActivo ? (
                              <p className="flex items-center gap-1.5 rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-blue-700">
                                <AlertTriangle size={12} /> {t("comisiones.armador-ya-declaro")}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <HistorialMovimientos limite={50} titulo={t("comisiones.historial-unificado")} />
    </div>
  );
}

