"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Clock, LoaderCircle, MapPin, Plus, Save, Trash2, XCircle } from "lucide-react";
import {
  actualizarFranja,
  crearFranja,
  eliminarFranja,
  listarFranjasCatalogo,
  listarMisFranjas,
} from "@/app/actions/franjas";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { useIdioma } from "../components/IdiomaProvider";
import { tieneTipo, type ContextoSesion } from "@/utils/sesion";
import {
  duracionHorasFranja,
  formatearClaveFranja,
  formatearDuracion,
  PUERTOS_HABITUALES,
  type FranjaHoraria,
} from "@/utils/franjas";

/**
 * Horarios y franjas de salida del armador (v3 §4 #8 y §5.3).
 *
 * Solo se muestra cuando la empresa activa es armador (o admin de plataforma).
 * Las franjas se guardan en `franjas_horarias` con `empresa_id` y su `clave`
 * (`HH:MM-HH:MM (Nombre)`) es la que consumen tarifas, calendario, propuestas y
 * el motor de TBC.
 */

const FORM_INICIAL = {
  nombre: "",
  puerto: "San Antonio",
  horaInicio: "10:00",
  horaFin: "13:30",
};

export default function FranjasHorarias() {
  const { t } = useIdioma();
  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [franjas, setFranjas] = useState<FranjaHoraria[]>([]);
  const [catalogo, setCatalogo] = useState<FranjaHoraria[]>([]);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [form, setForm] = useState(FORM_INICIAL);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const contextoActual = await obtenerContextoSesion();
    setContexto(contextoActual);

    const empresa = contextoActual?.empresaActiva ?? null;
    const puedeGestionar =
      Boolean(empresa && tieneTipo(empresa, "armador")) || Boolean(contextoActual?.esAdminPlataforma);

    if (!puedeGestionar) {
      setCargando(false);
      return;
    }

    const [propias, catalogoRes] = await Promise.all([
      listarMisFranjas(),
      listarFranjasCatalogo(),
    ]);

    if (propias.ok) {
      setFranjas(propias.data);
      setError(null);
    } else {
      setError(propias.error);
    }
    if (catalogoRes.ok) setCatalogo(catalogoRes.data);

    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const actualizarCampo = (campo: keyof typeof FORM_INICIAL, valor: string) => {
    setForm((prev) => ({ ...prev, [campo]: valor }));
  };

  const reiniciarFormulario = () => {
    setEditandoId(null);
    setForm(FORM_INICIAL);
  };

  const handleGuardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const payload = {
      nombre: form.nombre.trim(),
      puerto: form.puerto.trim(),
      horaInicio: form.horaInicio,
      horaFin: form.horaFin,
    };

    const resultado = editandoId
      ? await actualizarFranja({ franjaId: editandoId, ...payload })
      : await crearFranja(payload);

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(editandoId ? "Franja actualizada." : "Franja añadida a tu horario.");
    reiniciarFormulario();
    await cargar();
  };

  const empezarEdicion = (franja: FranjaHoraria) => {
    setEditandoId(franja.id);
    setForm({
      nombre: franja.nombre,
      puerto: franja.puerto ?? "",
      horaInicio: franja.horaInicio,
      horaFin: franja.horaFin,
    });
  };

  const handleEliminar = async (franja: FranjaHoraria) => {
    const etiqueta = formatearClaveFranja(franja.clave);
    if (!window.confirm(`¿Eliminar la franja "${franja.nombre}" (${etiqueta.horas})?`)) return;

    const resultado = await eliminarFranja({ franjaId: franja.id });
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    if (editandoId === franja.id) reiniciarFormulario();
    toast.success("Franja eliminada.");
    await cargar();
  };

  const duracion = duracionHorasFranja(form.horaInicio, form.horaFin);

  if (cargando) {
    return (
      <div className="bg-slate-800 rounded-xl border border-slate-900/8 p-6 text-sm text-slate-400">
        <LoaderCircle className="animate-spin inline" size={16} /> Cargando franjas horarias...
      </div>
    );
  }

  const empresa = contexto?.empresaActiva ?? null;
  const puedeGestionar =
    Boolean(empresa && tieneTipo(empresa, "armador")) || Boolean(contexto?.esAdminPlataforma);

  if (!puedeGestionar) return null;

  return (
    <div
      data-seccion-tour="mis-franjas"
      className="bg-slate-800 rounded-xl border border-slate-900/8 overflow-hidden"
    >
      <div className="p-5 md:p-6 border-b border-slate-900/8 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg md:text-xl font-bold text-white flex items-center gap-2">
            <Clock size={18} className="text-blue-400" /> Horarios y Franjas de Salida
          </h2>
          <p className="text-xs md:text-sm text-slate-400 mt-1">
            {empresa?.empresaNombre} · define tus horarios personalizados (3,5 h, 4 h, 7 h, 8 h…) y los
            puertos de salida. Se usan en tarifas, calendario y propuestas.
          </p>
        </div>
        <span className="text-[10px] uppercase tracking-wider font-bold px-2 py-1 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-300">
          {franjas.length} franja(s)
        </span>
      </div>

      <form onSubmit={handleGuardar} className="p-5 md:p-6 space-y-4 border-b border-slate-900/8">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Nombre</label>
            <input
              required
              value={form.nombre}
              onChange={(e) => actualizarCampo("nombre", e.target.value)}
              placeholder="Ej. Mañana 4h"
              className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Puerto</label>
            <input
              list="puertos-franjas"
              value={form.puerto}
              onChange={(e) => actualizarCampo("puerto", e.target.value)}
              placeholder="Ej. San Antonio"
              className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
            />
            <datalist id="puertos-franjas">
              {PUERTOS_HABITUALES.map((puerto) => (
                <option key={puerto} value={puerto} />
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Hora de inicio</label>
            <input
              type="time"
              required
              value={form.horaInicio}
              onChange={(e) => actualizarCampo("horaInicio", e.target.value)}
              className="w-full bg-slate-900 text-white px-3 py-2 rounded border border-slate-900/8 text-sm focus:outline-none focus:border-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">Hora de fin</label>
            <input
              type="time"
              required
              value={form.horaFin}
              onChange={(e) => actualizarCampo("horaFin", e.target.value)}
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
            ) : editandoId ? (
              <Save size={14} />
            ) : (
              <Plus size={14} />
            )}
            {editandoId ? "Guardar cambios" : "Añadir franja"}
          </button>
          {editandoId && (
            <button
              type="button"
              onClick={reiniciarFormulario}
              className="text-slate-400 hover:text-white text-sm flex items-center gap-1"
            >
              <XCircle size={14} /> Cancelar edición
            </button>
          )}
          <span className="text-[11px] text-slate-500">Duración: {formatearDuracion(duracion)}</span>
        </div>
      </form>

      <div className="p-5 md:p-6 space-y-3">
        {error && (
          <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded p-2">{error}</p>
        )}

        {franjas.length === 0 ? (
          <div className="rounded-lg border border-dashed border-blue-500/30 bg-blue-500/5 px-4 py-3">
            <p className="text-sm font-semibold text-white">
              {t("config.franjas-vacio-titulo")}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              {t("config.franjas-vacio-detalle")}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {franjas.map((franja) => {
              const etiqueta = formatearClaveFranja(franja.clave);
              return (
                <li
                  key={franja.id}
                  className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/60 border border-slate-900/8 rounded-lg px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="text-white text-sm font-semibold">
                      {etiqueta.horas} · {franja.nombre}
                      <span className="ml-2 text-[11px] font-normal text-blue-300">
                        {formatearDuracion(duracionHorasFranja(franja.horaInicio, franja.horaFin))}
                      </span>
                    </p>
                    {franja.puerto && (
                      <p className="text-[11px] text-slate-400 flex items-center gap-1">
                        <MapPin size={11} /> {franja.puerto}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => empezarEdicion(franja)}
                      className="text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 p-2 rounded transition-colors"
                      title="Editar franja"
                    >
                      <Save size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleEliminar(franja)}
                      className="text-slate-400 hover:text-red-400 hover:bg-red-500/10 p-2 rounded transition-colors"
                      title="Eliminar franja"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        {catalogo.length > 0 && (
          <div className="pt-3 border-t border-slate-900/8/70">
            <p className="text-[11px] uppercase tracking-wider font-bold text-slate-500 mb-2">
              Franjas de plataforma (referencia)
            </p>
            <div className="flex flex-wrap gap-2">
              {catalogo.map((franja) => (
                <span
                  key={franja.id}
                  className="text-[11px] text-slate-400 bg-white/5 border border-white/10 rounded-full px-2.5 py-1"
                >
                  {formatearClaveFranja(franja.clave).horas} · {franja.nombre}
                  {franja.puerto ? ` · ${franja.puerto}` : ""}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

