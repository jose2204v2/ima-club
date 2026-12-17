"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, ClipboardList, LoaderCircle, PackageCheck, Send } from "lucide-react";
import { createClient } from "@/utils/client";
import { cerrarInventarioBarco, solicitarReposicionStock } from "@/app/actions/brief-v1";
import {
  calcularCierreInventario,
  parseLineasInventario,
  resumenInventario,
  type ModoCalculoStock,
  type StockItemBase,
} from "@/utils/brief-v1";

/**
 * Brief Técnico v1.0 (0044) · Cierre de inventario del capitán.
 *
 * Checklist de carga del paquete base antes de la salida:
 *   necesario − sobrante declarado = a cargar
 * El cierre solo va «completo» cuando todo lo que hay que cargar está marcado;
 * si baja del 100 % se avisa y el capitán puede pedir reposición a Runner.
 */
export type SalidaInventario = {
  reservaId: string;
  etiqueta: string;
  barcoNombre: string | null;
  pasajeros: number;
};

type StockFila = StockItemBase & { empresa_id: string };

const INPUT =
  "w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white outline-none focus:border-blue-500";
const LABEL = "mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400";

export default function CierreInventarioCapitan({ salidas }: { salidas: SalidaInventario[] }) {
  const supabase = useMemo(() => createClient(), []);
  const [stock, setStock] = useState<StockFila[]>([]);
  const [barcos, setBarcos] = useState<
    { id: string; nombre: string; empresa_id: string | null }[]
  >([]);
  const [reservaId, setReservaId] = useState(salidas[0]?.reservaId ?? "");
  const [pasajeros, setPasajeros] = useState(String(salidas[0]?.pasajeros ?? 0));
  const [sobrantes, setSobrantes] = useState<Record<string, string>>({});
  const [cargados, setCargados] = useState<Record<string, boolean>>({});
  const [sustitutos, setSustitutos] = useState<Record<string, string>>({});
  const [notas, setNotas] = useState("");
  const [notasEspeciales, setNotasEspeciales] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [cierre, setCierre] = useState<{
    id: string;
    porcentaje: number;
    pendientes: string[];
  } | null>(null);
  const [notasReposicion, setNotasReposicion] = useState("");
  const [solicitandoReposicion, setSolicitandoReposicion] = useState(false);
  const [reposicionEnviada, setReposicionEnviada] = useState(false);

  useEffect(() => {
    let activo = true;
    const cargar = async () => {
      const [stockRes, barcosRes] = await Promise.all([
        supabase
          .from("stock_paquete_base")
          .select(
            "id, empresa_id, nombre, unidad, modo_calculo, cantidad_por_pasajero, cantidad_fija, orden"
          )
          .eq("activo", true)
          .order("orden", { ascending: true }),
        supabase.from("barcos").select("id, nombre, empresa_id"),
      ]);
      if (!activo) return;
      setStock(
        (stockRes.data ?? []).map((fila) => ({
          id: fila.id,
          empresa_id: fila.empresa_id,
          nombre: fila.nombre,
          unidad: fila.unidad,
          modo_calculo: (fila.modo_calculo === "fijo_barco"
            ? "fijo_barco"
            : "por_pasajero") as ModoCalculoStock,
          cantidad_por_pasajero:
            fila.cantidad_por_pasajero === null ? null : Number(fila.cantidad_por_pasajero),
          cantidad_fija: fila.cantidad_fija === null ? null : Number(fila.cantidad_fija),
        }))
      );
      setBarcos(
        (barcosRes.data ?? []).map((fila) => ({
          id: fila.id,
          nombre: fila.nombre,
          empresa_id: fila.empresa_id,
        }))
      );
    };
    void cargar();
    return () => {
      activo = false;
    };
  }, [supabase]);

  const salidaSel = salidas.find((salida) => salida.reservaId === reservaId) ?? null;
  const barco = useMemo(
    () =>
      salidaSel?.barcoNombre
        ? barcos.find((b) => b.nombre === salidaSel.barcoNombre) ?? null
        : null,
    [barcos, salidaSel]
  );

  // Prefill del sobrante con el último cierre del barco (a_cargar = necesario − sobrante).
  useEffect(() => {
    if (!barco) return;
    let activo = true;
    const cargarUltimo = async () => {
      const { data } = await supabase
        .from("barco_inventario_cierre")
        .select("items")
        .eq("barco_id", barco.id)
        .order("fecha", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!activo) return;
      const previo: Record<string, string> = {};
      for (const linea of parseLineasInventario(data?.items ?? [])) {
        if (linea.sobrante > 0) previo[linea.stock_id] = String(linea.sobrante);
      }
      setSobrantes(previo);
      setCargados({});
      setSustitutos({});
    };
    void cargarUltimo();
    return () => {
      activo = false;
    };
  }, [barco, supabase]);

  const pasajerosNum = Math.max(0, Math.trunc(Number(pasajeros) || 0));

  const sobrantesNum = useMemo(() => {
    const salida: Record<string, number> = {};
    for (const [stockId, valor] of Object.entries(sobrantes)) {
      const numero = Number(String(valor).replace(",", "."));
      if (Number.isFinite(numero) && numero > 0) salida[stockId] = numero;
    }
    return salida;
  }, [sobrantes]);

  const stockBarco = useMemo(
    () => (barco ? stock.filter((item) => item.empresa_id === barco.empresa_id) : stock),
    [barco, stock]
  );

  const lineas = useMemo(
    () =>
      calcularCierreInventario(stockBarco, pasajerosNum, sobrantesNum).map((linea) => ({
        ...linea,
        cargado: Boolean(cargados[linea.stock_id]),
      })),
    [stockBarco, pasajerosNum, sobrantesNum, cargados]
  );

  const resumen = useMemo(() => resumenInventario(lineas), [lineas]);

  const cerrar = async () => {
    if (!barco) {
      toast.error("No se ha podido identificar el barco de la salida.");
      return;
    }
    setEnviando(true);
    const resultado = await cerrarInventarioBarco({
      barcoId: barco.id,
      reservaId: salidaSel?.reservaId ?? null,
      pasajeros: pasajerosNum,
      sobrantes: sobrantesNum,
      cargados,
      sustitutos,
      notas: notas.trim() || undefined,
      notasEspeciales: notasEspeciales.trim() || undefined,
    });
    setEnviando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    setCierre({
      id: resultado.data.cierreId,
      porcentaje: resultado.data.porcentaje,
      pendientes: resultado.data.pendientes,
    });
    setReposicionEnviada(false);
    toast.success(
      resultado.data.completo
        ? "Inventario cerrado al 100 % · listo para salir"
        : `Inventario cerrado al ${resultado.data.porcentaje} % · faltan ${resultado.data.pendientes.length} línea(s)`
    );
  };

  const pedirReposicion = async () => {
    if (!cierre) return;
    if (notasReposicion.trim().length < 3) {
      toast.error("Explica qué necesitas reponer (mínimo 3 caracteres).");
      return;
    }
    setSolicitandoReposicion(true);
    const resultado = await solicitarReposicionStock({
      cierreId: cierre.id,
      notas: notasReposicion.trim(),
    });
    setSolicitandoReposicion(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    setReposicionEnviada(true);
    toast.success("Reposición solicitada a Runner");
  };

  if (salidas.length === 0) return null;

  return (
    <section data-seccion-tour="cierre-inventario" className="surface rounded-2xl p-4 space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-white">
            <ClipboardList size={18} className="text-blue-300" /> Cierre de inventario
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Necesario − sobrante = a cargar. Marca lo que llevas cargado antes de salir.
          </p>
        </div>
        <span className="lux-pill border border-white/10 bg-white/5 text-slate-300">
          {resumen.porcentaje} %
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="inventario-salida">
            Salida
          </label>
          <select
            id="inventario-salida"
            value={reservaId}
            onChange={(evento) => {
              const siguiente = salidas.find((s) => s.reservaId === evento.target.value) ?? null;
              setReservaId(evento.target.value);
              setPasajeros(String(siguiente?.pasajeros ?? 0));
              setCargados({});
              setSustitutos({});
              setCierre(null);
            }}
            className={INPUT}
          >
            {salidas.map((salida) => (
              <option key={salida.reservaId} value={salida.reservaId}>
                {salida.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="inventario-pasajeros">
            Pasajeros
          </label>
          <input
            id="inventario-pasajeros"
            value={pasajeros}
            onChange={(evento) => setPasajeros(evento.target.value)}
            inputMode="numeric"
            className={INPUT}
          />
        </div>
      </div>

      {!barco ? (
        <p className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
          No se ha podido identificar el barco de esta salida; no se puede cerrar el inventario.
        </p>
      ) : stockBarco.length === 0 ? (
        <p className="rounded-xl border border-white/10 bg-white/5 p-3 text-xs text-slate-300">
          El paquete base de {barco.nombre} aún no tiene artículos configurados.
        </p>
      ) : (
        <ul className="space-y-2">
          {lineas.map((linea) => (
            <li
              key={linea.stock_id}
              className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <label className="flex items-center gap-2 text-sm text-white">
                  <input
                    type="checkbox"
                    checked={linea.cargado}
                    disabled={linea.a_cargar === 0}
                    onChange={(evento) =>
                      setCargados((previo) => ({
                        ...previo,
                        [linea.stock_id]: evento.target.checked,
                      }))
                    }
                    className="h-4 w-4 accent-blue-500"
                  />
                  <span className="font-medium">{linea.nombre}</span>
                </label>
                <span className="shrink-0 text-xs text-slate-400">
                  necesario {linea.necesario} {linea.unidad} · a cargar{" "}
                  <strong className="text-white">{linea.a_cargar}</strong>
                </span>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label className={LABEL} htmlFor={`sobrante-${linea.stock_id}`}>
                    Sobrante en barco
                  </label>
                  <input
                    id={`sobrante-${linea.stock_id}`}
                    value={sobrantes[linea.stock_id] ?? ""}
                    onChange={(evento) =>
                      setSobrantes((previo) => ({
                        ...previo,
                        [linea.stock_id]: evento.target.value,
                      }))
                    }
                    inputMode="numeric"
                    placeholder="0"
                    className={INPUT}
                  />
                </div>
                <div>
                  <label className={LABEL} htmlFor={`sustituto-${linea.stock_id}`}>
                    Sustituto (opcional)
                  </label>
                  <input
                    id={`sustituto-${linea.stock_id}`}
                    value={sustitutos[linea.stock_id] ?? ""}
                    onChange={(evento) =>
                      setSustitutos((previo) => ({
                        ...previo,
                        [linea.stock_id]: evento.target.value,
                      }))
                    }
                    placeholder="Ej. Coca-Cola Zero"
                    className={INPUT}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {barco && stockBarco.length > 0 && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="inventario-notas">
                Notas
              </label>
              <input
                id="inventario-notas"
                value={notas}
                onChange={(evento) => setNotas(evento.target.value)}
                placeholder="Observaciones del cierre"
                className={INPUT}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="inventario-notas-especiales">
                Notas especiales del cliente
              </label>
              <input
                id="inventario-notas-especiales"
                value={notasEspeciales}
                onChange={(evento) => setNotasEspeciales(evento.target.value)}
                placeholder="Alergias, preferencias…"
                className={INPUT}
              />
            </div>
          </div>

          {!resumen.completo && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              <span>
                Carga por debajo del 100 %. Queda pendiente: {resumen.pendientes.join(", ")}.
                {cierre ? " Se ha avisado a administración." : " Al cerrar se avisará a administración."}
              </span>
            </div>
          )}

          {cierre && (
            <div className="rounded-xl border border-white/10 bg-white/5 p-3 flex items-center gap-2 text-sm text-slate-200">
              <PackageCheck size={16} className="text-emerald-400" />
              Cierre registrado · {cierre.porcentaje} % cargado de {resumen.total_a_cargar} u. necesarias.
            </div>
          )}

          <button
            type="button"
            data-seccion-tour="cierre-inventario-cerrar"
            onClick={() => void cerrar()}
            disabled={enviando}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:opacity-60"
          >
            {enviando ? <LoaderCircle size={16} className="animate-spin" /> : <PackageCheck size={16} />}
            {cierre ? "Actualizar cierre de inventario" : "Cerrar inventario de carga"}
          </button>
        </>
      )}

      {cierre && !resumen.completo && (
        <div
          data-seccion-tour="cierre-inventario-reposicion"
          className="rounded-xl border border-white/10 bg-white/5 p-3 space-y-2"
        >
          <p className="flex items-center gap-2 text-sm text-white">
            <Send size={15} className="text-blue-300" /> Pedir reposición a Runner
          </p>
          {reposicionEnviada ? (
            <p className="text-xs text-emerald-300">
              Reposición solicitada. Runner la preparará para la próxima carga.
            </p>
          ) : (
            <>
              <label className={LABEL} htmlFor="inventario-reposicion">
                Qué falta y cuándo
              </label>
              <textarea
                id="inventario-reposicion"
                value={notasReposicion}
                onChange={(evento) => setNotasReposicion(evento.target.value)}
                rows={2}
                placeholder="Ej. Faltan 12 cervezas y 4 aguas para la salida de mañana"
                className={INPUT}
              />
              <button
                type="button"
                onClick={() => void pedirReposicion()}
                disabled={solicitandoReposicion}
                className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-blue-500/30 bg-blue-600/20 px-4 py-2 text-sm font-semibold text-blue-200 transition hover:bg-blue-600/30 disabled:opacity-60"
              >
                {solicitandoReposicion ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : (
                  <Send size={16} />
                )}
                Solicitar reposición
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
