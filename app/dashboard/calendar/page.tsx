"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { liberarTbc, liberarTbcExpirados } from "@/app/actions/disponibilidad";
import { consultarFranjasDisponibles } from "@/app/actions/franjas";
import { FRANJAS_POR_DEFECTO, formatearClaveFranja, type FranjaHoraria } from "@/utils/franjas";
import PageHeaderNautico from "../components/PageHeaderNautico";

type Boat = { id: string; nombre: string; };
type SlotStatus = {
  id: string;
  clave_franja: string;
  estado: string | null;
  expires_at: string | null;
  /** Bloqueo creado por un canal externo (feed .ics o webhook, 0042). */
  reserva_externa_id?: string | null;
};
/** Reserva/bloqueo externo que origina una franja (plataforma del canal). */
type CanalBloqueo = { id: string; plataforma: string; resumen: string | null };

export default function CalendarPage() {
  const [boats, setBoats] = useState<Boat[]>([]);
  const [selectedBoat, setSelectedBoat] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toISOString().split("T")[0]);
  const [dbSlots, setDbSlots] = useState<SlotStatus[]>([]);
  const [canales, setCanales] = useState<Record<string, CanalBloqueo>>({});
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

    if (error) {
      setError(error.message);
      return;
    }
    const filas = data || [];
    setDbSlots(filas);

    // Plataforma del canal que bloquea cada franja (reservas_externas, 0042).
    const idsExternos = [
      ...new Set(filas.map((f) => f.reserva_externa_id).filter((v): v is string => Boolean(v))),
    ];
    if (idsExternos.length === 0) {
      setCanales({});
      return;
    }
    const { data: externas } = await supabase
      .from("reservas_externas")
      .select("id, plataforma, resumen")
      .in("id", idsExternos);
    const mapa: Record<string, CanalBloqueo> = {};
    for (const externa of externas ?? []) mapa[externa.id] = externa;
    setCanales(mapa);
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
      // Bloqueo de canal externo (Click&Boat, Viator, webhook…): lo gestiona la
      // sincronización, así que no se libera ni se borra a mano desde aquí.
      if (existingSlot.reserva_externa_id) {
        const canal = canales[existingSlot.reserva_externa_id];
        toast.info(
          `Franja bloqueada por ${canal?.plataforma ?? "un canal externo"}. Se libera al cancelar la reserva en el canal o al pausar el calendario en «Canales externos».`
        );
        return;
      }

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
      <PageHeaderNautico
        eyebrow="Disponibilidad"
        titulo="Calendario de disponibilidad"
        subtitulo="Gestiona los horarios y evita dobles reservas. Las franjas en TBC y los bloqueos manuales se pintan en el día."
        acciones={
          <button
            onClick={handleLiberarExpirados}
            disabled={liberando}
            className="btn-lux-ghost disabled:opacity-50"
          >
            {liberando ? "Liberando..." : "Liberar TBC caducados"}
          </button>
        }
      />

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      <div data-seccion-tour="selector-disponibilidad" className="bg-slate-800 p-6 rounded-xl border border-slate-900/8 flex flex-col md:flex-row gap-6">
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">Seleccionar Barco</label>
          <select value={selectedBoat} onChange={(e) => setSelectedBoat(e.target.value)} className="w-full bg-slate-900 text-white px-3 py-2.5 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500">
            {boats.length === 0 && <option value="">No hay barcos...</option>}
            {boats.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">Seleccionar Fecha</label>
          <input type="date" value={selectedDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setSelectedDate(e.target.value)} className="w-full bg-slate-900 text-white px-3 py-2.5 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500" />
        </div>
      </div>

      <div className="bg-slate-800 p-6 rounded-xl border border-slate-900/8">
        <h2 className="text-xl font-bold text-white mb-4">Horarios del día</h2>
        {!selectedBoat ? (
          <p className="text-slate-400">Selecciona un barco.</p>
        ) : (
          <div data-seccion-tour="franjas-disponibilidad" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {franjas.map((franja) => {
              const { horas, etiqueta } = formatearClaveFranja(franja.clave);
              const isBlocked = dbSlots.find((s) => s.clave_franja === franja.clave);
              // Bloqueo de un canal externo (feed .ics o webhook, 0042).
              const canal = isBlocked?.reserva_externa_id ? canales[isBlocked.reserva_externa_id] : undefined;
              const clases = canal
                ? "bg-amber-500/10 border-amber-500/50 text-amber-300"
                : isBlocked
                  ? "bg-red-500/10 border-red-500/50 text-red-400"
                  : "bg-green-500/10 border-green-500/50 text-green-400 hover:bg-green-500/20";
              return (
                <div
                  key={franja.id}
                  data-seccion-tour={canal ? "franja-canal-externo" : undefined}
                  onClick={() => toggleSlot(franja.clave)}
                  className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${clases}`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-bold">{horas}</span>
                    <span className="text-sm font-medium">
                      {isBlocked
                        ? canal
                          ? `Canal · ${canal.plataforma}`
                          : isBlocked.estado === "tbc"
                            ? "TBC"
                            : "Bloqueado"
                        : "Disponible"}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1 opacity-80">
                    {etiqueta ?? "Franja"}{franja.puerto ? ` · ${franja.puerto}` : ""}
                  </p>
                  {canal?.resumen && <p className="text-[11px] mt-1 opacity-80">{canal.resumen}</p>}
                  {isBlocked?.estado === "tbc" && isBlocked.expires_at && (
                    <p className="text-xs mt-1 font-bold">
                      TBC hasta {new Date(isBlocked.expires_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  )}
                  <p className="text-xs mt-2 opacity-70">
                    {canal
                      ? "Bloqueado por una reserva de canal externo (se libera en el canal)"
                      : isBlocked
                        ? "Haz clic para liberar"
                        : "Haz clic para bloquear"}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}