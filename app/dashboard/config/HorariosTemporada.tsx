"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { CalendarRange, LoaderCircle, Plus, Save, Trash2, XCircle } from "lucide-react";
import {
  eliminarFranjaTramo,
  eliminarTramo,
  guardarFranjaTramo,
  guardarTramo,
  listarTramosTemporada,
} from "@/app/actions/franjas";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { duracionHorasFranja, formatearDuracion } from "@/utils/franjas";
import {
  ETIQUETAS_TIPO_FRANJA,
  TIPOS_FRANJA_TEMPORADA,
  formatearFechaTramo,
  type FranjaTemporada,
  type TipoFranjaTemporada,
  type TramoTemporada,
} from "@/utils/horarios-temporada";

/**
 * Horarios por tramos de temporada (v3 §4 #8 · migración `0043`).
 *
 * Solo se muestra al admin de plataforma. Cada tramo cubre un rango de fechas
 * (`desde`–`hasta`) y agrupa sus franjas en `half` (media jornada) y `full`
 * (jornada completa); son las que usa `consultarFranjasDisponibles({ fecha })`
 * cuando el armador aún no tiene franjas propias cargadas.
 */

function temporadaNatural(): number {
  return new Date().getFullYear() + 1;
}

const FORM_TRAMO_INICIAL = {
  nombre: "",
  desde: "",
  hasta: "",
  orden: "0",
  activo: true,
};

const FORM_FRANJA_INICIAL = {
  nombre: "",
  tipo: "half" as TipoFranjaTemporada,
  horaInicio: "10:00",
  horaFin: "13:30",
  nota: "",
  orden: "0",
};

export default function HorariosTemporada() {
  const [esAdmin, setEsAdmin] = useState(false);
  const [temporada, setTemporada] = useState(temporadaNatural);
  const [tramos, setTramos] = useState<TramoTemporada[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tramoEditandoId, setTramoEditandoId] = useState<string | null>(null);
  const [formTramoAbierto, setFormTramoAbierto] = useState(false);
  const [formTramo, setFormTramo] = useState(FORM_TRAMO_INICIAL);

  const [franjaDestino, setFranjaDestino] = useState<{
    tramoId: string;
    franjaId: string | null;
  } | null>(null);
  const [formFranja, setFormFranja] = useState(FORM_FRANJA_INICIAL);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async (anio: number) => {
    const contexto = await obtenerContextoSesion();
    const admin = Boolean(contexto?.esAdminPlataforma);
    setEsAdmin(admin);

    if (!admin) {
      setCargando(false);
      return;
    }

    const resultado = await listarTramosTemporada({ temporada: anio });
    if (resultado.ok) {
      setTramos(resultado.data);
      setError(null);
    } else {
      setError(resultado.error);
    }

    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar(temporada);
    };
    void cargarInicial();
  }, [cargar, temporada]);

  const abrirNuevoTramo = () => {
    setTramoEditandoId(null);
    setFormTramo({ ...FORM_TRAMO_INICIAL, desde: `${temporada}-04-01` });
    setFormTramoAbierto(true);
  };

  const empezarEdicionTramo = (tramo: TramoTemporada) => {
    setTramoEditandoId(tramo.id);
    setFormTramo({
      nombre: tramo.nombre,
      desde: tramo.desde,
      hasta: tramo.hasta,
      orden: String(tramo.orden),
      activo: tramo.activo,
    });
    setFormTramoAbierto(true);
  };

  const cerrarFormTramo = () => {
    setTramoEditandoId(null);
    setFormTramo(FORM_TRAMO_INICIAL);
    setFormTramoAbierto(false);
  };

  const handleGuardarTramo = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await guardarTramo({
      tramoId: tramoEditandoId ?? undefined,
      temporada,
      nombre: formTramo.nombre.trim(),
      desde: formTramo.desde,
      hasta: formTramo.hasta,
      orden: Number(formTramo.orden) || 0,
      activo: formTramo.activo,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(tramoEditandoId ? "Tramo actualizado." : "Tramo añadido a la temporada.");
    cerrarFormTramo();
    await cargar(temporada);
  };

  const handleEliminarTramo = async (tramo: TramoTemporada) => {
    const rango = `${formatearFechaTramo(tramo.desde)} → ${formatearFechaTramo(tramo.hasta)}`;
    if (!window.confirm(`¿Eliminar el tramo "${tramo.nombre}" (${rango}) y todas sus franjas?`)) {
      return;
    }

    const resultado = await eliminarTramo({ tramoId: tramo.id });
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    if (tramoEditandoId === tramo.id) cerrarFormTramo();
    toast.success("Tramo eliminado.");
    await cargar(temporada);
  };

  const abrirFranjaNueva = (tramoId: string) => {
    setFranjaDestino({ tramoId, franjaId: null });
    setFormFranja(FORM_FRANJA_INICIAL);
  };

  const empezarEdicionFranja = (tramoId: string, franja: FranjaTemporada) => {
    setFranjaDestino({ tramoId, franjaId: franja.id });
    setFormFranja({
      nombre: franja.nombre,
      tipo: franja.tipo,
      horaInicio: franja.horaInicio,
      horaFin: franja.horaFin,
      nota: franja.nota ?? "",
      orden: String(franja.orden),
    });
  };

  const cerrarFormFranja = () => {
    setFranjaDestino(null);
    setFormFranja(FORM_FRANJA_INICIAL);
  };

  const handleGuardarFranja = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!franjaDestino) return;
    setGuardando(true);

    const resultado = await guardarFranjaTramo({
      franjaId: franjaDestino.franjaId ?? undefined,
      tramoId: franjaDestino.tramoId,
      nombre: formFranja.nombre.trim(),
      tipo: formFranja.tipo,
      horaInicio: formFranja.horaInicio,
      horaFin: formFranja.horaFin,
      nota: formFranja.nota.trim(),
      orden: Number(formFranja.orden) || 0,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(franjaDestino.franjaId ? "Franja actualizada." : "Franja añadida al tramo.");
    cerrarFormFranja();
    await cargar(temporada);
  };

  const handleEliminarFranja = async (franja: FranjaTemporada) => {
    if (!window.confirm(`¿Eliminar la franja "${franja.nombre}"?`)) return;

    const resultado = await eliminarFranjaTramo({ franjaId: franja.id });
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    if (franjaDestino?.franjaId === franja.id) cerrarFormFranja();
    toast.success("Franja eliminada.");
    await cargar(temporada);
  };

  if (cargando) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-900/8 p-6 text-sm text-slate-400">
        <LoaderCircle className="animate-spin inline" size={16} /> Cargando horarios de temporada...
      </div>
    );
  }

  if (!esAdmin) return null;

  const duracion = duracionHorasFranja(formFranja.horaInicio, formFranja.horaFin);

  return (
    <div
      data-seccion-tour="config-horarios-temporada"
      className="bg-slate-800 rounded-xl border border-slate-900/8 overflow-hidden"
    >
      <div className="p-5 md:p-6 border-b border-slate-900/8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg md:text-xl font-bold text-white flex items-center gap-2">
            <CalendarRange size={18} className="text-blue-400" /> Horarios por tramos · Temporada{" "}
            {temporada}
          </h2>
          <p className="text-xs md:text-sm text-slate-400 mt-1">
            Define los tramos de fechas y sus franjas (media jornada y jornada completa). Se aplican
            como horario de respaldo cuando un barco todavía no tiene franjas propias cargadas.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label
            htmlFor="temporada-horarios"
            className="text-[11px] uppercase tracking-wider font-bold text-slate-500"
          >
            Temporada
          </label>
          <input
            id="temporada-horarios"
            type="number"
            min={2020}
            max={2100}
            value={temporada}
            onChange={(e) => setTemporada(Number(e.target.value) || temporadaNatural())}
            className="w-24 bg-slate-900 text-white px-2 py-1 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
          />
          <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-300">
            {tramos.length} tramo(s)
          </span>
        </div>
      </div>

      {formTramoAbierto && (
        <form
          onSubmit={handleGuardarTramo}
          className="p-5 md:p-6 space-y-4 border-b border-slate-900/8 bg-slate-900/40"
        >
          <p className="text-sm font-semibold text-white">
            {tramoEditandoId ? "Editar tramo" : "Nuevo tramo"}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-xs font-medium text-slate-300 mb-1">Nombre</label>
              <input
                required
                value={formTramo.nombre}
                onChange={(e) => setFormTramo((prev) => ({ ...prev, nombre: e.target.value }))}
                placeholder="Ej. Temporada alta"
                className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Desde</label>
              <input
                type="date"
                required
                value={formTramo.desde}
                onChange={(e) => setFormTramo((prev) => ({ ...prev, desde: e.target.value }))}
                className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Hasta</label>
              <input
                type="date"
                required
                value={formTramo.hasta}
                onChange={(e) => setFormTramo((prev) => ({ ...prev, hasta: e.target.value }))}
                className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Orden</label>
              <input
                type="number"
                min={0}
                max={999}
                value={formTramo.orden}
                onChange={(e) => setFormTramo((prev) => ({ ...prev, orden: e.target.value }))}
                className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="text-xs text-slate-300 flex items-center gap-2">
              <input
                type="checkbox"
                checked={formTramo.activo}
                onChange={(e) => setFormTramo((prev) => ({ ...prev, activo: e.target.checked }))}
              />
              Tramo activo
            </label>
            <button
              type="submit"
              disabled={guardando}
              className="bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 px-4 rounded text-sm flex items-center gap-2 disabled:opacity-50"
            >
              {guardando ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Save size={14} />
              )}
              {tramoEditandoId ? "Guardar tramo" : "Añadir tramo"}
            </button>
            <button
              type="button"
              onClick={cerrarFormTramo}
              className="text-slate-400 hover:text-white text-sm flex items-center gap-1"
            >
              <XCircle size={14} /> Cancelar
            </button>
          </div>
        </form>
      )}

      <div className="p-5 md:p-6 space-y-3">
        {error && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded p-2">
            {error}
          </p>
        )}

        {!formTramoAbierto && (
          <button
            type="button"
            onClick={abrirNuevoTramo}
            className="bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 px-4 rounded text-sm flex items-center gap-2"
          >
            <Plus size={14} /> Nuevo tramo
          </button>
        )}

        {franjaDestino && (
          <form
            onSubmit={handleGuardarFranja}
            className="bg-slate-900/70 border border-slate-900/8 rounded-lg p-4 space-y-3"
          >
            <p className="text-sm font-semibold text-white">
              {franjaDestino.franjaId ? "Editar franja" : "Nueva franja"}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-xs font-medium text-slate-300 mb-1">Nombre</label>
                <input
                  required
                  value={formFranja.nombre}
                  onChange={(e) => setFormFranja((prev) => ({ ...prev, nombre: e.target.value }))}
                  placeholder="Ej. Mañana"
                  className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Tipo</label>
                <select
                  value={formFranja.tipo}
                  onChange={(e) =>
                    setFormFranja((prev) => ({
                      ...prev,
                      tipo: e.target.value === "full" ? "full" : "half",
                    }))
                  }
                  className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                >
                  {TIPOS_FRANJA_TEMPORADA.map((tipo) => (
                    <option key={tipo} value={tipo}>
                      {ETIQUETAS_TIPO_FRANJA[tipo]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Inicio</label>
                <input
                  type="time"
                  required
                  value={formFranja.horaInicio}
                  onChange={(e) => setFormFranja((prev) => ({ ...prev, horaInicio: e.target.value }))}
                  className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Fin</label>
                <input
                  type="time"
                  required
                  value={formFranja.horaFin}
                  onChange={(e) => setFormFranja((prev) => ({ ...prev, horaFin: e.target.value }))}
                  className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">Nota</label>
                <input
                  value={formFranja.nota}
                  onChange={(e) => setFormFranja((prev) => ({ ...prev, nota: e.target.value }))}
                  placeholder="sunset / varía"
                  className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={guardando}
                className="bg-blue-600 hover:bg-blue-500 text-white font-medium py-2 px-4 rounded text-sm flex items-center gap-2 disabled:opacity-50"
              >
                {guardando ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Save size={14} />
                )}
                {franjaDestino.franjaId ? "Guardar franja" : "Añadir franja"}
              </button>
              <button
                type="button"
                onClick={cerrarFormFranja}
                className="text-slate-400 hover:text-white text-sm flex items-center gap-1"
              >
                <XCircle size={14} /> Cancelar
              </button>
              <span className="text-[11px] text-slate-500">Duración: {formatearDuracion(duracion)}</span>
            </div>
          </form>
        )}

        {tramos.length === 0 ? (
          <p className="text-sm text-slate-400">
            Todavía no hay tramos para la temporada {temporada}. Crea el primero para definir sus
            franjas horarias.
          </p>
        ) : (
          <ul className="space-y-3">
            {tramos.map((tramo) => (
              <li
                key={tramo.id}
                className="bg-slate-900/60 border border-slate-900/8 rounded-lg p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-white text-sm font-semibold flex items-center gap-2">
                      {tramo.nombre}
                      {!tramo.activo && (
                        <span className="text-[10px] uppercase tracking-wider font-bold px-1.5 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-300">
                          Inactivo
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {formatearFechaTramo(tramo.desde)} → {formatearFechaTramo(tramo.hasta)} ·{" "}
                      {tramo.franjas.length} franja(s)
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => abrirFranjaNueva(tramo.id)}
                      title="Añadir franja"
                      className="text-blue-300 hover:text-white hover:bg-blue-600/30 rounded p-1.5"
                    >
                      <Plus size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => empezarEdicionTramo(tramo)}
                      title="Editar tramo"
                      className="text-slate-300 hover:text-white hover:bg-white/10 rounded p-1.5"
                    >
                      <Save size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEliminarTramo(tramo)}
                      title="Eliminar tramo"
                      className="text-red-300 hover:text-white hover:bg-red-600/30 rounded p-1.5"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {TIPOS_FRANJA_TEMPORADA.map((tipo) => {
                  const franjasTipo = tramo.franjas.filter((franja) => franja.tipo === tipo);
                  return (
                    <div key={tipo}>
                      <p className="text-[11px] uppercase tracking-wider font-bold text-slate-500 mb-1">
                        {ETIQUETAS_TIPO_FRANJA[tipo]}
                      </p>
                      {franjasTipo.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Sin franjas.</p>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {franjasTipo.map((franja) => (
                            <span
                              key={franja.id}
                              className="inline-flex items-center gap-1.5 text-[11px] text-slate-200 bg-white/5 border border-white/10 rounded-full pl-2.5 pr-1 py-1"
                            >
                              <span className="font-semibold tabular-nums">
                                {franja.horaInicio}–{franja.horaFin}
                              </span>
                              <span className="text-slate-300">{franja.nombre}</span>
                              {franja.nota && (
                                <span className="text-[10px] italic text-amber-300">
                                  {franja.nota}
                                </span>
                              )}
                              <span className="text-slate-500 tabular-nums">
                                {formatearDuracion(
                                  duracionHorasFranja(franja.horaInicio, franja.horaFin)
                                )}
                              </span>
                              <button
                                type="button"
                                onClick={() => empezarEdicionFranja(tramo.id, franja)}
                                title="Editar franja"
                                className="text-slate-300 hover:text-white hover:bg-white/10 rounded p-1"
                              >
                                <Save size={11} />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleEliminarFranja(franja)}
                                title="Eliminar franja"
                                className="text-red-300 hover:text-white hover:bg-red-600/30 rounded p-1"
                              >
                                <Trash2 size={11} />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}



