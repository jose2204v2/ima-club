"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { Gift, LoaderCircle, Pencil, Percent, Plus, Tag, Trash2, X } from "lucide-react";
import { actualizarExtra, crearExtra, eliminarExtra } from "@/app/actions/extras";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { formatearEuros } from "@/utils/operacion";
import type { ContextoSesion } from "@/utils/sesion";
import PageHeaderNautico from "../components/PageHeaderNautico";

/**
 * Catálogo de extras por empresa (v3 §9.1).
 * Proveedores de servicios y armadores publican sus extras en
 * `empresa_proveedora_id`; la comisión de plataforma se lee de
 * `config_plataforma.pct_comision_extras` (nunca fija en el código).
 */

type Extra = Database["public"]["Tables"]["extras"]["Row"];

type Formulario = {
  nombre: string;
  descripcion: string;
  precio: string;
  activo: boolean;
  // THE TRIBE 0036: extra gratuito («incluido»): precio forzado a 0 €.
  gratuito: boolean;
};

const variables_extra_default = {
  nombre: "",
  descripcion: "",
  precio: "",
  activo: true,
  gratuito: false,
};

const FORM_VACIO: Formulario = variables_extra_default;

export default function ExtrasPage() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [extras, setExtras] = useState<Extra[]>([]);
  const [comision, setComision] = useState<number | null>(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalAbierto, setModalAbierto] = useState(false);
  const [editando, setEditando] = useState<Extra | null>(null);
  const [form, setForm] = useState<Formulario>(FORM_VACIO);
  const [guardando, setGuardando] = useState(false);
  const [procesando, setProcesando] = useState<string | null>(null);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    setError(null);

    const [contextoActual, extrasRes, configRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.from("extras").select("*").order("name"),
      supabase.from("config_plataforma").select("pct_comision_extras").limit(1).maybeSingle(),
    ]);

    setContexto(contextoActual);

    if (extrasRes.error) {
      setError(extrasRes.error.message);
      setExtras([]);
    } else {
      setExtras(extrasRes.data ?? []);
    }

    setComision(
      configRes.data?.pct_comision_extras === null || configRes.data === null
        ? null
        : Number(configRes.data.pct_comision_extras)
    );

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const empresaActiva = contexto?.empresaActiva ?? null;
  const puedePublicar =
    Boolean(contexto?.esAdminPlataforma) ||
    Boolean(
      empresaActiva &&
        empresaActiva.permisos?.publicar_extras !== false &&
        (empresaActiva.tipos.includes("armador") ||
          empresaActiva.tipos.includes("proveedor_servicios"))
    );

  const propios = empresaActiva
    ? extras.filter((extra) => extra.empresa_proveedora_id === empresaActiva.empresaId)
    : [];
  const globales = extras.filter((extra) => extra.empresa_proveedora_id === null);

  const abrirCrear = () => {
    setEditando(null);
    setForm(FORM_VACIO);
    setModalAbierto(true);
  };

  const abrirEditar = (extra: Extra) => {
    setEditando(extra);
    setForm({
      nombre: extra.name,
      descripcion: extra.description ?? "",
      precio: String(extra.price ?? ""),
      activo: extra.is_active !== false,
      gratuito: extra.es_gratuito === true,
    });
    setModalAbierto(true);
  };

  const handleGuardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const datos = {
      nombre: form.nombre,
      descripcion: form.descripcion,
      precio: form.gratuito ? 0 : Number(form.precio.replace(",", ".")),
      activo: form.activo,
      gratuito: form.gratuito,
    };

    const resultado = editando
      ? await actualizarExtra({ extraId: editando.id, ...datos })
      : await crearExtra(datos);

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(editando ? "Extra actualizado." : "Extra publicado en tu catálogo.");
    setModalAbierto(false);
    await cargar();
  };

  const handleToggle = async (extra: Extra) => {
    setProcesando(extra.id);
    const resultado = await actualizarExtra({
      extraId: extra.id,
      nombre: extra.name,
      descripcion: extra.description ?? "",
      precio: Number(extra.price),
      activo: extra.is_active === false,
      gratuito: extra.es_gratuito === true,
    });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    await cargar();
  };

  const handleEliminar = async (extra: Extra) => {
    if (!window.confirm(`¿Eliminar el extra "${extra.name}"?`)) return;

    setProcesando(extra.id);
    const resultado = await eliminarExtra({ extraId: extra.id });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Extra eliminado.");
    await cargar();
  };

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Servicios extra"
        titulo="Catálogo de extras"
        subtitulo={`Publica y gestiona los servicios extra de ${empresaActiva?.empresaNombre ?? "tu empresa"}: se suman a la reserva del cliente.`}
        icono={Gift}
        acciones={
          puedePublicar ? (
            <button type="button" data-seccion-tour="nuevo-extra" onClick={abrirCrear} className="btn-lux">
              <Plus size={18} /> Publicar extra
            </button>
          ) : undefined
        }
      />

      {comision !== null && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 text-xs text-amber-300 flex items-center gap-2">
          <Percent size={14} />
          Comisión de plataforma por extra: <strong>{comision.toFixed(2)} %</strong> (aplicada como
          <code className="mx-1">application_fee</code> en el cargo del proveedor).
        </div>
      )}

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      {!puedePublicar && (
        <div className="surface rounded-2xl p-4 text-sm text-slate-400">
          Solo los proveedores de servicios y los armadores publican extras. Cambia de empresa activa
          en el menú lateral o revisa tus permisos.
        </div>
      )}

      <section data-seccion-tour="mis-extras" className="space-y-3">
        <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
          Mis extras ({propios.length})
        </h2>

        {cargando ? (
          <div className="surface rounded-2xl p-8 text-center text-slate-400">
            <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> Cargando extras...
          </div>
        ) : propios.length === 0 ? (
          <div className="surface rounded-2xl p-8 text-center text-slate-400">
            Todavía no has publicado extras.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {propios.map((extra) => (
              <article
                key={extra.id}
                className="surface rounded-2xl p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-white font-semibold flex items-center gap-2">
                    <Gift size={15} className="text-purple-400" /> {extra.name}
                  </p>
                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-1 rounded-full border ${
                      extra.is_active === false
                        ? "bg-red-500/10 text-red-400 border-red-500/20"
                        : "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    }`}
                  >
                    {extra.is_active === false ? "Inactivo" : "Activo"}
                  </span>
                </div>
                <p className="text-xs text-slate-400 min-h-[1rem]">
                  {extra.description || "Sin descripción"}
                </p>
                <p className="text-emerald-400 font-bold flex items-center gap-1">
                  <Tag size={14} /> {formatearEuros(extra.price)}
                  {extra.es_gratuito ? (
                    <span className="ml-2 rounded-full border border-lux-champagne/40 bg-lux-champagne/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-lux-champagne">
                      Incluido · 0 €
                    </span>
                  ) : null}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleToggle(extra)}
                    disabled={procesando === extra.id}
                    className="text-xs px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white disabled:opacity-50"
                  >
                    {extra.is_active === false ? "Activar" : "Desactivar"}
                  </button>
                  <button
                    type="button"
                    onClick={() => abrirEditar(extra)}
                    className="text-xs px-3 py-1.5 rounded-lg bg-blue-600/20 hover:bg-blue-600 text-blue-300 hover:text-white flex items-center gap-1"
                  >
                    <Pencil size={12} /> Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleEliminar(extra)}
                    disabled={procesando === extra.id}
                    className="text-xs px-3 py-1.5 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white flex items-center gap-1 disabled:opacity-50"
                  >
                    <Trash2 size={12} /> Eliminar
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wider">
          Catálogo global de la plataforma ({globales.length})
        </h2>
        {globales.length === 0 ? (
          <p className="text-xs text-slate-500">No hay extras globales publicados.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {globales.map((extra) => (
              <div
                key={extra.id}
                className="surface rounded-xl p-3 flex items-center justify-between gap-3 text-sm"
              >
                <span className="text-slate-200">{extra.name}</span>
                <span className="text-emerald-400 font-semibold whitespace-nowrap">
                  {formatearEuros(extra.price)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {modalAbierto && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handleGuardar}
            className="w-full sm:max-w-md bg-[#0f172a] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-3"
          >
            <div className="flex items-start justify-between">
              <h2 className="text-lg font-bold text-white">
                {editando ? "Editar extra" : "Nuevo extra"}
              </h2>
              <button
                type="button"
                onClick={() => setModalAbierto(false)}
                className="text-slate-400 hover:text-white"
                aria-label="Cerrar"
              >
                <X size={20} />
              </button>
            </div>

            <input
              type="text"
              required
              placeholder="Nombre (ej. DJ profesional)"
              value={form.nombre}
              onChange={(e) => setForm((prev) => ({ ...prev, nombre: e.target.value }))}
              className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            />
            <input
              type="text"
              placeholder="Descripción (opcional)"
              value={form.descripcion}
              onChange={(e) => setForm((prev) => ({ ...prev, descripcion: e.target.value }))}
              className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            />
            <input
              type="number"
              required={!form.gratuito}
              disabled={form.gratuito}
              min="0"
              step="0.01"
              placeholder="Precio (€)"
              value={form.gratuito ? "0" : form.precio}
              onChange={(e) => setForm((prev) => ({ ...prev, precio: e.target.value }))}
              className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500 disabled:opacity-50"
            />
            {/* THE TRIBE 0036: selector gratuito («incluido») */}
            <div data-seccion-tour="extra-gratuito" className="rounded-xl border border-lux-champagne/30 bg-lux-champagne/5 p-3">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-lux-champagne">
                <input
                  type="checkbox"
                  checked={form.gratuito}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      gratuito: e.target.checked,
                      precio: e.target.checked ? "0" : "",
                    }))
                  }
                  className="h-4 w-4 accent-amber-500"
                />
                Extra gratuito · incluido de serie (0 €)
              </label>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                No se cobra al cliente. Marca por barco qué gratuitos van incluidos de serie
                en <strong>Barcos → Inclusiones del barco</strong>; la tripulación los verifica
                en la checklist del día anterior.
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input
                type="checkbox"
                checked={form.activo}
                onChange={(e) => setForm((prev) => ({ ...prev, activo: e.target.checked }))}
                className="w-4 h-4 accent-blue-500"
              />
              Publicado y activo
            </label>

            <button
              type="submit"
              disabled={guardando}
              className="w-full bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
              {editando ? "Guardar cambios" : "Publicar extra"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}