"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { LoaderCircle, Plus, Save, Trash2, XCircle } from "lucide-react";
import { guardarPoliticaCancelacion } from "@/app/actions/empresa";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import type { ContextoSesion } from "@/utils/sesion";

/**
 * Política de cancelación de la empresa activa (v3 §8): tramos
 * días antes → % de reembolso, causas de fuerza mayor y texto legal.
 * La usa `previsualizarCancelacion` al cancelar una reserva.
 */

type TramoForm = { diasAntes: string; porcentaje: string };

const TRAMO_INICIAL: TramoForm = { diasAntes: "30", porcentaje: "100" };

export default function PoliticaCancelacion() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [tramos, setTramos] = useState<TramoForm[]>([TRAMO_INICIAL]);
  const [causas, setCausas] = useState("");
  const [texto, setTexto] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const contextoActual = await obtenerContextoSesion();
    setContexto(contextoActual);

    const empresaId = contextoActual?.empresaActivaId ?? null;
    if (!empresaId) {
      setCargando(false);
      return;
    }

    const { data } = await supabase
      .from("politicas_cancelacion")
      .select("tramos, causas_fuerza_mayor, texto_cliente")
      .eq("empresa_id", empresaId)
      .maybeSingle();

    const tramosJson = Array.isArray(data?.tramos) ? data.tramos : [];
    const filas = tramosJson
      .map((tramo) => {
        if (!tramo || typeof tramo !== "object") return null;
        const obj = tramo as Record<string, unknown>;
        const dias = Number(obj.dias_antes ?? obj.dias ?? Number.NaN);
        const pct = Number(obj.pct_reembolso ?? obj.pct ?? Number.NaN);
        if (!Number.isFinite(dias) || !Number.isFinite(pct)) return null;
        return { diasAntes: String(dias), porcentaje: String(pct) };
      })
      .filter((fila): fila is TramoForm => fila !== null);

    setTramos(filas.length > 0 ? filas : [TRAMO_INICIAL]);
    setCausas((data?.causas_fuerza_mayor ?? []).join(", "));
    setTexto(data?.texto_cliente ?? "");
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const actualizarTramo = (indice: number, campo: keyof TramoForm, valor: string) => {
    setTramos((prev) =>
      prev.map((tramo, i) => (i === indice ? { ...tramo, [campo]: valor } : tramo))
    );
  };

  const handleGuardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await guardarPoliticaCancelacion({
      tramos: tramos.map((tramo) => ({
        diasAntes: Number(tramo.diasAntes.replace(",", ".")),
        porcentaje: Number(tramo.porcentaje.replace(",", ".")),
      })),
      causas: causas
        .split(",")
        .map((causa) => causa.trim())
        .filter((causa) => causa.length > 0),
      textoCliente: texto,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Política de cancelación guardada.");
    await cargar();
  };

  if (cargando) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-900/8 p-6 text-sm text-slate-400">
        <LoaderCircle className="animate-spin inline" size={16} /> Cargando política de cancelación...
      </div>
    );
  }

  return (
    <div className="bg-slate-800 rounded-xl border border-slate-900/8 overflow-hidden">
      <div className="p-5 md:p-6 border-b border-slate-900/8">
        <h2 className="text-lg md:text-xl font-bold text-white">Política de cancelación</h2>
        <p className="text-xs md:text-sm text-slate-400 mt-1">
          {contexto?.empresaActiva?.empresaNombre ?? "Tu empresa"} · define con cuántos días de antelación
          cada porcentaje de reembolso aplica. Si cancela el armador, el reembolso es siempre íntegro.
        </p>
      </div>

      <form onSubmit={handleGuardar} className="p-5 md:p-6 space-y-4">
        <div className="space-y-2">
          {tramos.map((tramo, indice) => (
            <div key={indice} className="flex flex-wrap items-center gap-2">
              <input
                type="number"
                min="0"
                max="365"
                required
                value={tramo.diasAntes}
                onChange={(e) => actualizarTramo(indice, "diasAntes", e.target.value)}
                className="w-24 bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                aria-label="Días antes"
              />
              <span className="text-xs text-slate-400 whitespace-nowrap">días antes →</span>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                required
                value={tramo.porcentaje}
                onChange={(e) => actualizarTramo(indice, "porcentaje", e.target.value)}
                className="w-24 bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                aria-label="Porcentaje de reembolso"
              />
              <span className="text-xs text-slate-400">% reembolso</span>
              <button
                type="button"
                onClick={() => setTramos((prev) => prev.filter((_, i) => i !== indice))}
                disabled={tramos.length === 1}
                className="ml-auto text-red-400 hover:text-red-300 disabled:opacity-30"
                aria-label="Quitar tramo"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}

          <button
            type="button"
            onClick={() => setTramos((prev) => [...prev, { diasAntes: "0", porcentaje: "0" }])}
            disabled={tramos.length >= 8}
            className="text-xs font-semibold px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-200 border border-slate-900/8 flex items-center gap-1 disabled:opacity-40"
          >
            <Plus size={13} /> Añadir tramo
          </button>
        </div>

        <div>
          <label className="block text-xs md:text-sm text-slate-300 mb-1">
            Causas de fuerza mayor (separadas por comas)
          </label>
          <input
            type="text"
            value={causas}
            onChange={(e) => setCausas(e.target.value)}
            placeholder="fuerza_mayor, meteorologia"
            className="w-full bg-slate-900 text-white px-4 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            Si la causa está en esta lista, la cancelación se reembolsa al 100 % aunque el tramo no lo
            contemple.
          </p>
        </div>

        <div>
          <label className="block text-xs md:text-sm text-slate-300 mb-1">
            Texto legal para el cliente
          </label>
          <textarea
            rows={3}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            className="w-full bg-slate-900 text-white px-4 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
            placeholder="Se muestra al cliente al pagar y al cancelar."
          />
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={guardando}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium py-2.5 px-6 rounded transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {guardando ? <LoaderCircle size={15} className="animate-spin" /> : <Save size={15} />}
            Guardar política
          </button>
          <span className="text-[11px] text-slate-500 flex items-center gap-1">
            <XCircle size={12} /> Si no aplica ningún tramo, el reembolso será del 0 %.
          </span>
        </div>
      </form>
    </div>
  );
}