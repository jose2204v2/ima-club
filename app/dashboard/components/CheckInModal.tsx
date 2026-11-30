"use client";

import { useState } from "react";
import { toast } from "sonner";
import { X, Plus, Trash2, PenTool, LoaderCircle, Users } from "lucide-react";
import { registrarCheckInYContrato } from "@/app/actions/operacion";

/**
 * Check-in de una salida (v3 §5.2 paso 7 y §10): lista de pasajeros + firma del
 * contrato. Lo comparten la vista diaria de operación y la vista capitán.
 */

type PasajeroForm = { nombre: string; apellidos: string; documento: string };

const PASAJERO_VACIO: PasajeroForm = { nombre: "", apellidos: "", documento: "" };

export default function CheckInModal({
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
  const [pasajeros, setPasajeros] = useState<PasajeroForm[]>([{ ...PASAJERO_VACIO }]);
  const [firmante, setFirmante] = useState("");
  const [guardando, setGuardando] = useState(false);

  const actualizarPasajero = (indice: number, campo: keyof PasajeroForm, valor: string) => {
    setPasajeros((prev) =>
      prev.map((pasajero, i) => (i === indice ? { ...pasajero, [campo]: valor } : pasajero))
    );
  };

  const quitarPasajero = (indice: number) => {
    setPasajeros((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== indice)));
  };

  const handleSubmit = async (evento: React.FormEvent) => {
    evento.preventDefault();

    const limpios = pasajeros.filter(
      (pasajero) => pasajero.nombre.trim() !== "" && pasajero.apellidos.trim() !== ""
    );

    if (limpios.length === 0) {
      toast.warning("Añade al menos un pasajero con nombre y apellidos.");
      return;
    }

    if (firmante.trim().length < 2) {
      toast.warning("Escribe el nombre del titular que firma el contrato.");
      return;
    }

    setGuardando(true);
    const resultado = await registrarCheckInYContrato({
      reservaId,
      pasajeros: limpios,
      firmante,
    });
    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(
      `Check-in registrado: ${resultado.data.pasajeros} pasajero(s) y contrato firmado.`
    );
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
            <h2 className="text-lg font-bold text-white tracking-tight">Check-in de la salida</h2>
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
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
            <Users size={14} /> Pasajeros
          </div>

          <div className="space-y-3">
            {pasajeros.map((pasajero, indice) => (
              <div key={indice} className="bg-white/5 border border-white/10 rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Pasajero {indice + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => quitarPasajero(indice)}
                    disabled={pasajeros.length === 1}
                    className="text-red-400 hover:text-red-300 disabled:opacity-30 p-1"
                    aria-label="Quitar pasajero"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Nombre"
                    value={pasajero.nombre}
                    onChange={(e) => actualizarPasajero(indice, "nombre", e.target.value)}
                    className="bg-[#0b1120] text-white px-3 py-2 rounded-md text-sm border border-white/10 outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    placeholder="Apellidos"
                    value={pasajero.apellidos}
                    onChange={(e) => actualizarPasajero(indice, "apellidos", e.target.value)}
                    className="bg-[#0b1120] text-white px-3 py-2 rounded-md text-sm border border-white/10 outline-none focus:border-blue-500"
                  />
                </div>
                <input
                  type="text"
                  placeholder="DNI / Pasaporte (opcional)"
                  value={pasajero.documento}
                  onChange={(e) => actualizarPasajero(indice, "documento", e.target.value)}
                  className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-md text-sm border border-white/10 outline-none focus:border-blue-500"
                />
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setPasajeros((prev) => [...prev, { ...PASAJERO_VACIO }])}
            className="w-full bg-white/5 hover:bg-white/10 text-slate-200 border border-white/10 font-medium py-2 rounded-md text-sm transition-colors flex items-center justify-center gap-1"
          >
            <Plus size={16} /> Añadir pasajero
          </button>

          <div className="pt-2 border-t border-white/10 space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
              <PenTool size={14} /> Firma del titular
            </label>
            <input
              type="text"
              placeholder="Nombre completo de quien firma"
              value={firmante}
              onChange={(e) => setFirmante(e.target.value)}
              className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-md text-sm border border-white/10 outline-none focus:border-blue-500"
            />
            <p className="text-[11px] text-slate-500 leading-snug">
              Se guarda la firma en el contrato de la reserva y la salida pasa a{" "}
              <strong>en curso</strong>.
            </p>
          </div>
        </div>

        <div className="p-4 border-t border-white/10 bg-white/5">
          <button
            type="submit"
            disabled={guardando}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-3 rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {guardando ? <LoaderCircle size={18} className="animate-spin" /> : <PenTool size={18} />}
            {guardando ? "Guardando..." : "Firmar y hacer check-in"}
          </button>
        </div>
      </form>
    </div>
  );
}
