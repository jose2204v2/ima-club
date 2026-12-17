"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { liberarTbc, liberarTbcExpirados } from "@/app/actions/disponibilidad";
import { consultarFranjasDisponibles } from "@/app/actions/franjas";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { FRANJAS_POR_DEFECTO, formatearClaveFranja, type FranjaHoraria } from "@/utils/franjas";
import { tieneTipo } from "@/utils/sesion";
import {
  COLUMNAS_ACUERDO_FIRMA,
  acuerdoCubreBarco,
  acuerdoFirmado,
  type AcuerdoParaFirma,
} from "@/utils/acuerdos";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { useIdioma } from "../components/IdiomaProvider";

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
  /** Agencia sin rol de armador: calendario en modo consulta (0047). */
  const [modoConsulta, setModoConsulta] = useState(false);

  const supabase = useMemo(() => createClient(), []);
  const { t } = useIdioma();

  const fetchBoats = useCallback(async () => {
    const [contexto, barcosRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.from("barcos").select("id, nombre").order("nombre"),
    ]);

    let filas = barcosRes.data ?? [];
    const empresaActiva = contexto?.empresaActiva ?? null;
    const consulta =
      Boolean(empresaActiva) &&
      !contexto?.esAdminPlataforma &&
      !tieneTipo(empresaActiva, "armador") &&
      tieneTipo(empresaActiva, "agencia");
    setModoConsulta(consulta);

    // La agencia solo consulta barcos con un acuerdo firmado por ambas partes.
    if (consulta && empresaActiva) {
      const { data: acuerdos } = await supabase
        .from("acuerdos_agencia")
        .select(COLUMNAS_ACUERDO_FIRMA)
        .eq("agencia_id", empresaActiva.empresaId);
      const vigentes = ((acuerdos ?? []) as AcuerdoParaFirma[]).filter(acuerdoFirmado);
      filas = filas.filter((barco) => vigentes.some((acuerdo) => acuerdoCubreBarco(acuerdo, barco.id)));
    }

    if (filas.length > 0) {
      setBoats(filas);
      setSelectedBoat((prev) => prev || filas[0].id);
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
    if (modoConsulta) {
      toast.info(t("calendario.consulta-toast"));
      return;
    }

    const existingSlot = dbSlots.find((s) => s.clave_franja === slotName);

    if (existingSlot) {
      // Bloqueo de canal externo (Click&Boat, Viator, webhook…): lo gestiona la
      // sincronización, así que no se libera ni se borra a mano desde aquí.
      if (existingSlot.reserva_externa_id) {
        const canal = canales[existingSlot.reserva_externa_id];
        toast.info(
          `${t("calendario.canal-toast-inicio")} ${canal?.plataforma ?? t("calendario.canal-desconocido")}. ${t("calendario.canal-toast-nota")}`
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
          setError(t("calendario.error-liberar-tbc") + " " + result.error);
          return;
        }
        setError(null);
        setDbSlots(dbSlots.filter((s) => s.id !== existingSlot.id));
        toast.success(t("calendario.tbc-liberado"));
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
    if (modoConsulta) {
      toast.info(t("calendario.consulta-toast"));
      return;
    }
    setLiberando(true);
    const result = await liberarTbcExpirados();
    if (!result.ok) {
      setError(t("calendario.error-liberar-expirados") + " " + result.error);
    } else {
      setError(null);
      if (result.data.liberados > 0) {
        await fetchAvailability();
        toast.success(`${result.data.liberados} ${t("calendario.tbc-expirados-liberados")}`);
      } else {
        toast.info(t("calendario.sin-tbc-caducados"));
      }
    }
    setLiberando(false);
  };

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow={t("calendario.eyebrow")}
        titulo={t("calendario.titulo")}
        subtitulo={t("calendario.subtitulo")}
        acciones={
          modoConsulta ? undefined : (
            <button
              onClick={handleLiberarExpirados}
              disabled={liberando}
              className="btn-lux-ghost disabled:opacity-50"
            >
              {liberando ? t("calendario.liberando") : t("calendario.liberar-expirados")}
            </button>
          )
        }
      />

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      {modoConsulta && (
        <div
          data-seccion-tour="calendario-consulta"
          className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-sm text-amber-200"
        >
          {t("calendario.aviso-consulta")}
        </div>
      )}

      <div data-seccion-tour="selector-disponibilidad" className="bg-slate-800 p-6 rounded-xl border border-slate-900/8 flex flex-col md:flex-row gap-6">
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">{t("calendario.seleccionar-barco")}</label>
          <select value={selectedBoat} onChange={(e) => setSelectedBoat(e.target.value)} className="w-full bg-slate-900 text-white px-3 py-2.5 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500">
            {boats.length === 0 && <option value="">{t("calendario.sin-barcos")}</option>}
            {boats.map((b) => <option key={b.id} value={b.id}>{b.nombre}</option>)}
          </select>
        </div>
        <div className="flex-1">
          <label className="block text-sm text-slate-300 mb-2">{t("calendario.seleccionar-fecha")}</label>
          <input type="date" value={selectedDate} min={new Date().toISOString().split("T")[0]} onChange={(e) => setSelectedDate(e.target.value)} className="w-full bg-slate-900 text-white px-3 py-2.5 rounded-lg border border-slate-900/8 focus:outline-none focus:border-blue-500" />
        </div>
      </div>

      <div className="bg-slate-800 p-6 rounded-xl border border-slate-900/8">
        <h2 className="text-xl font-bold text-white mb-4">{t("calendario.horarios-dia")}</h2>
        {!selectedBoat ? (
          <p className="text-slate-400">{t("calendario.selecciona-barco")}</p>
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
                  : `bg-green-500/10 border-green-500/50 text-green-400${modoConsulta ? "" : " hover:bg-green-500/20"}`;
              return (
                <div
                  key={franja.id}
                  data-seccion-tour={canal ? "franja-canal-externo" : undefined}
                  onClick={modoConsulta ? undefined : () => toggleSlot(franja.clave)}
                  className={`p-4 rounded-xl border-2 transition-all ${modoConsulta ? "cursor-default" : "cursor-pointer"} ${clases}`}
                >
                  <div className="flex justify-between items-center">
                    <span className="font-bold">{horas}</span>
                    <span className="text-sm font-medium">
                      {isBlocked
                        ? canal
                          ? `${t("calendario.estado-canal")} · ${canal.plataforma}`
                          : isBlocked.estado === "tbc"
                            ? "TBC"
                            : t("calendario.estado-bloqueado")
                        : t("calendario.estado-disponible")}
                    </span>
                  </div>
                  <p className="text-[11px] mt-1 opacity-80">
                    {etiqueta ?? t("calendario.franja")}{franja.puerto ? ` · ${franja.puerto}` : ""}
                  </p>
                  {canal?.resumen && <p className="text-[11px] mt-1 opacity-80">{canal.resumen}</p>}
                  {isBlocked?.estado === "tbc" && isBlocked.expires_at && (
                    <p className="text-xs mt-1 font-bold">
                      {t("calendario.tbc-hasta")} {new Date(isBlocked.expires_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                    </p>
                  )}
                  {!modoConsulta && (
                    <p className="text-xs mt-2 opacity-70">
                      {canal
                        ? t("calendario.pista-canal")
                        : isBlocked
                          ? t("calendario.pista-liberar")
                          : t("calendario.pista-bloquear")}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}