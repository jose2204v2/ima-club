"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { liberarTbc, liberarTbcExpirados } from "@/app/actions/disponibilidad";
import { consultarFranjasDisponibles } from "@/app/actions/franjas";
import { FRANJAS_POR_DEFECTO, formatearClaveFranja, type FranjaHoraria } from "@/utils/franjas";

type Boat = { id: string; nombre: string; };
type SlotStatus = { id: string; clave_franja: string; estado: string | null; expires_at: string | null; };

export default function CalendarPage() {
  const [boats, setBoats] = useState<Boat[]>([]);
  const [selectedBoat, setSelectedBoat] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [dbSlots, setDbSlots] = useState<SlotStatus[]>([]);
  const [franjas, setFranjas] = useState<FranjaHoraria[]>(FRANJAS_POR_DEFECTO);
  const [error, setError] = useState<string | null>(null);
  const [liberando, setLiberando] = useState(false);

  const supabase = useMemo(() => createClient(), []);

  const fetchBoats = useCallback(async () => {
    const { data } = await supabase.from("barcos").select("id, nombre").order("nombre");
    if (data && data.length > 0) {
      setBoats(data);
      setSelectedBoat((prev) => prev || data[0].id);
    }
  }, [supabase]);

  const fetchAvailability = useCallback(async () => {
    if (!selectedBoat || !selectedDate) return;
    
    const { data, error } = await supabase
      .from("disponibilidad")
      .select("*")
      .eq("barco_id", selectedBoat)
      .eq("fecha", selectedDate);

    if (error) setError(error.message);
    else setDbSlots(data || []);
  }, [supabase, selectedBoat, selectedDate]);

  useEffect(() => {
    const loadBoats = async () => { await fetchBoats(); };
    loadBoats();
  }, [fetchBoats]);

  useEffect(() => {
    const loadAvailability = async () => { await fetchAvailability(); };
    loadAvailability();
  }, [fetchAvailability]);

  // Franjas configuradas por el armador del barco (catálogo como respaldo).
  useEffect(() => {
    let activo = true;
    if (!selectedBoat) {
      const timer = setTimeout(() => {
        if (activo) setFranjas(FRANJAS_POR_DEFECTO);
      }, 0);
      return () => { activo = false; clearTimeout(timer); };
    }
    const cargarFranjas = async () => {
      const resultado = await consultarFranjasDisponibles({ barcoId: selectedBoat });
      if (!activo) return;
      setFranjas(resultado.ok && resultado.data.length > 0 ? resultado.data : FRANJAS_POR_DEFECTO);
    };
    cargarFranjas();
    return () => { activo = false; };
  }, [selectedBoat]);

  const toggleSlot = async (slotName: string) => {
    const existingSlot = dbSlots.find((s) => s.clave_franja === slotName);

    if (existingSlot) {
      // Un TBC se libera con la RPC (respeta permisos y avisa si procede).
      if (existingSlot.estado === "tbc") {
        const result = await liberarTbc({
          barcoId: selectedBoat,
          fecha: selectedDate,
          claveFranja: slotName,
        });
        if (!result.ok) {
          setError("No se pudo liberar el TBC: " + result.error);
          return;
        }
        setError(null);
        setDbSlots(dbSlots.filter((s) => s.id !== existingSlot.id));
        toast.success("TBC liberado");
        return;
      }

      const { error } = await supabase.from("disponibilidad").delete().eq("id", existingSlot.id);
      if (!error) setDbSlots(dbSlots.filter((s) => s.id !== existingSlot.id));
      else setError(error.message);
    } else {
      const { data, error } = await supabase
        .from("disponibilidad")
        .insert([{ barco_id: selectedBoat, fecha: selectedDate, clave_franja: slotName, estado: "bloqueado" }])
        .select().single();

      if (!error && data) setDbSlots([...dbSlots, data]);
      else if (error) setError(error.message);
    }
  };

  const handleLiberarExpirados = async () => {
    setLiberando(true);
    const result = await liberarTbcExpirados();
    if (!result.ok) {
      setError("No se pudieron liberar los TBC caducados: " + result.error);
    } else {
      setError(null);
      if (result.data.liberados > 0) {
        await fetchAvailability();
        toast.success(`${result.data.liberados} TBC caducado(s) liberado(s)`);
      } else {
        toast.info("No hay TBC caducados");
      }
    }
    setLiberando(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <p className="lux-eyebrow text-lux-champagne">Disponibilidad</p>
          <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-white">
            Calendario de disponibilidad
          </h1>
          <p className="mt-1 text-sm text-slate-400">Gestiona los horarios y evita dobles reservas.</p>
        </div>
        <button
          onClick={handleLiberarExpirados}
          disabled={liberando}
          className="bg-orange-500/20 hover:bg-orange-500/30 text-orange-300 border border-orange-500/30 px-4 py-2 rounded-lg font-medium transition-all disabled:opacity-50"
        >
          {liberando ? "Liberando..." : "Liberar TBC caducados"}
        </button>
      </div>

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      <div className="bg-slate-800 p-6 rounded-xl border border-slate-900/8 flex flex-col md:flex-row gap-6">
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">Seleccionar Barco</label>
          <select value={selectedBoat} onChange={(e) => setSelectedBoat(e.target.value)} className="w-full bg-slate-900 text-white px-4 py-3 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500">
            {boats.length === 0 && <option value="">No hay barcos...</option>}
            {boats.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">Seleccionar Fecha</label>
          <input type="date" value={selectedDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setSelectedDate(e.target.value)} className="w-full bg-slate-900 text-white px-4 py-3 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500" />
        </div>
      </div>

      <div className="bg-slate-800 p-6 rounded-xl border border-slate-900/8">
        <h2 className="text-xl font-bold text-white mb-4">Horarios del día</h2>
        {!selectedBoat ? (
          <p className="text-slate-400">Selecciona un barco.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {franjas.map((franja) => {
              const { horas, etiqueta } = formatearClaveFranja(franja.clave);
              const isBlocked = dbSlots.find((s) => s.clave_franja === franja.clave);
              return (
                <div key={franja.id} onClick={() => toggleSlot(franja.clave)} className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${isBlocked ? "bg-red-500/10 border-red-500/50 text-red-400" : "bg-green-500/10 border-green-500/50 text-green-400 hover:bg-green-500/20"}`}>
                  <div className="flex justify-between items-center">
                    <span className="font-bold">{horas}</span>
                    <span className="text-sm font-medium">
                      {isBlocked ? (isBlocked.estado === "tbc" ? "TBC" : "Bloqueado") : "Disponible"}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1 opacity-80">
                    {etiqueta ?? "Franja"}{franja.puerto ? ` · ${franja.puerto}` : ""}
                  </p>
                  {isBlocked?.estado === "tbc" && isBlocked.expires_at && (
                    <p className="text-xs mt-1 font-bold">
                      TBC hasta {new Date(isBlocked.expires_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  )}
                  <p className="text-xs mt-2 opacity-70">{isBlocked ? "Haz clic para liberar" : "Haz clic para bloquear"}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}