"use client";

import { useState } from "react";
import { AlertTriangle, LoaderCircle, Send, X } from "lucide-react";
import { abrirIncidencia } from "@/app/actions/incidencias";
import { TIPOS_INCIDENCIA, type TipoIncidencia } from "@/utils/incidencias";

/**
 * Formulario rápido de incidencia operativa (v3 §3.3 y §10).
 * Lo comparten la vista diaria de operación y la vista capitán: el capitán, el
 * armador o la agencia describen el problema y el motor ARM avisa a la agencia
 * y al armador automáticamente.
 */
export default function ReportarIncidenciaModal({
  reservaId,
  titulo,
  onClose,
  onDone,
}: {
  reservaId: string;
  titulo: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [tipo, setTipo] = useState<TipoIncidencia>("averia");
  const [descripcion, setDescripcion] = useState("");
  const [esFuerzaMayor, setEsFuerzaMayor] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setError(null);

    if (descripcion.trim().length < 5) {
      setError("Describe la incidencia con al menos 5 caracteres.");
      return;
    }

    setEnviando(true);
    const resultado = await abrirIncidencia({
      reservaId,
      tipo,
      descripcion,
      esFuerzaMayor,
    });
    setEnviando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }

    onDone();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full sm:max-w-lg bg-[#0f172a] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        <div className="flex items-start justify-between gap-3 p-5 border-b border-white/10 bg-white/5">
          <div>
            <h2 className="text-lg font-bold text-white tracking-tight flex items-center gap-2">
              <AlertTriangle size={18} className="text-amber-400" /> Reportar incidencia
            </h2>
            <p className="text-xs text-slate-400 mt-1">{titulo}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white transition-colors"
            aria-label="Cerrar"
          >
            <X size={22} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto custom-scrollbar">
          <div>
            <label
              htmlFor="incidencia-tipo"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400"
            >
              Tipo de incidencia
            </label>
            <select
              id="incidencia-tipo"
              value={tipo}
              onChange={(evento) => setTipo(evento.target.value as TipoIncidencia)}
              className="w-full bg-white/5 text-white px-3 py-2.5 rounded-xl text-sm border border-white/10 outline-none focus:border-blue-500"
            >
              {TIPOS_INCIDENCIA.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="incidencia-descripcion"
              className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400"
            >
              Descripción
            </label>
            <textarea
              id="incidencia-descripcion"
              value={descripcion}
              onChange={(evento) => setDescripcion(evento.target.value)}
              rows={4}
              maxLength={2000}
              required
              placeholder="Qué ha pasado, dónde y cómo afecta a la salida…"
              className="w-full bg-white/5 text-white px-3 py-2.5 rounded-xl text-sm border border-white/10 outline-none focus:border-blue-500 resize-y"
            />
            <p className="mt-1 text-[11px] text-slate-500">{descripcion.trim().length}/2000</p>
          </div>

          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5 text-xs text-amber-200">
            <input
              type="checkbox"
              checked={esFuerzaMayor}
              onChange={(evento) => setEsFuerzaMayor(evento.target.checked)}
              className="mt-0.5 h-4 w-4 accent-amber-500"
            />
            <span>
              Es causa de fuerza mayor (meteorología severa, avería grave, cierre de puerto…).
              Quedará marcada para la política de cancelación.
            </span>
          </label>

          <p className="text-[11px] leading-relaxed text-slate-400">
            Al enviar, la agencia propietaria y el armador reciben el aviso automáticamente. Solo
            el armador o su coordinador pueden cerrar la incidencia.
          </p>

          {error && (
            <div role="alert" className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
              {error}
            </div>
          )}
        </div>

        <div className="p-5 border-t border-white/10 bg-white/5 flex flex-col sm:flex-row gap-2">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-semibold text-slate-300 transition-colors hover:bg-white/10"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={enviando}
            className="flex-1 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-[#0f172a] transition-colors hover:bg-amber-400 disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {enviando ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
            {enviando ? "Enviando…" : "Reportar incidencia"}
          </button>
        </div>
      </form>
    </div>
  );
}

