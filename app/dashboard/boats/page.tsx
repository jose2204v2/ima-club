"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import { crearBarco } from "@/app/actions/registros";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { Plus, Pencil, Trash2, Ship, X, ImagePlus, Images } from "lucide-react";
import GestorMultimedia, { leerExperiencias } from "./GestorMultimedia";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { useIdioma } from "../components/IdiomaProvider";

type ModalidadTarifa = "todo_incluido" | "solo_barco" | "pendiente_confirmar";

type Boat = {
  id: string;
  nombre: string;
  capacidad: number;
  precio_base: number;
  activo: boolean | null;
  descripcion: string | null;
  imagenes: string[] | null;
  experiencias: unknown;
  ficha_pdf_url: string | null;
  // La BD lo tipa como `string` (CHECK en BD); al abrir el modal se normaliza.
  modalidad_tarifa: string;
};

// VARIANTES PARA LA ANIMACIÓN EN CASCADA
const container = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05 } }
};

const item = {
  hidden: { opacity: 0, x: -20 },
  show: { opacity: 1, x: 0 }
};

export default function BoatsPage() {
  const { t } = useIdioma();
  const [boats, setBoats] = useState<Boat[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  
  const [newName, setNewName] = useState("");
  const [newCapacity, setNewCapacity] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [newModalidad, setNewModalidad] = useState<ModalidadTarifa>("pendiente_confirmar");
  const [saving, setSaving] = useState(false);
  const [gestorBarco, setGestorBarco] = useState<Boat | null>(null);

  const supabase = useMemo(() => createClient(), []);

  const fetchBoats = useCallback(async () => {
    const { data, error } = await supabase
      .from("barcos")
      .select("*")
      .order("nombre", { ascending: true });

    if (error) setError(error.message);
    else setBoats(data || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    const loadInitialData = async () => {
      if (active) await fetchBoats();
    };
    const timer = setTimeout(loadInitialData, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [fetchBoats]);

  const openCreateModal = () => {
    setEditingId(null);
    setNewName(""); setNewCapacity(""); setNewPrice(""); setIsActive(true); setNewModalidad("pendiente_confirmar");
    setIsModalOpen(true);
  };

  const openEditModal = (boat: Boat) => {
    setEditingId(boat.id);
    setNewName(boat.nombre);
    setNewCapacity(boat.capacidad.toString());
    setNewPrice(boat.precio_base.toString());
    setIsActive(boat.activo ?? true);
    setNewModalidad(
      boat.modalidad_tarifa === "todo_incluido" || boat.modalidad_tarifa === "solo_barco"
        ? boat.modalidad_tarifa
        : "pendiente_confirmar"
    );
    setIsModalOpen(true);
  };

  const handleSaveBoat = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      if (editingId) {
        const { error: updateError } = await supabase
          .from("barcos")
          .update({
            nombre: newName,
            capacidad: Number(newCapacity),
            precio_base: Number(newPrice),
            activo: isActive,
            modalidad_tarifa: newModalidad,
          })
          .eq("id", editingId);

        if (updateError) {
          toast.error("Error: " + updateError.message);
          return;
        }
        toast.success("Barco actualizado");
      } else {
        // Alta con la empresa activa explícita (§6.4 #13): manda el selector.
        const resultado = await crearBarco({
          nombre: newName,
          capacidad: Number(newCapacity),
          precioBase: Number(newPrice),
          activo: isActive,
          modalidadTarifa: newModalidad,
        });

        if (!resultado.ok) {
          toast.error(resultado.error);
          return;
        }
        toast.success("Barco creado con éxito");
      }

      setIsModalOpen(false);
      await fetchBoats();
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBoat = async (id: string, name: string) => {
    if (!window.confirm(`¿Estás seguro de que quieres eliminar el barco "${name}"? Esta acción no se puede deshacer.`)) return;
    
    const { error } = await supabase.from("barcos").delete().eq("id", id);
    if (error) {
      toast.error("Error al eliminar: " + error.message);
    } else {
      await fetchBoats();
      toast.success("Barco eliminado");
    }
  };

  return (
    <div className="space-y-6 relative">
      <PageHeaderNautico
        eyebrow="Flota"
        titulo="Flota de barcos"
        subtitulo="Gestiona tus barcos, la galería de fotos y las experiencias a bordo."
        icono={Ship}
        acciones={
          <button data-seccion-tour="nuevo-barco" onClick={openCreateModal} className="btn-lux w-full sm:w-auto">
            <Plus size={18} /> {t("boton.anadir-barco-real")}
          </button>
        }
      />

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      <div data-seccion-tour="tabla-flota" className="surface lux-elevated overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse align-middle">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-900/8">
                <th className="px-3 py-3 font-medium">{t("comun.nombre-barco")}</th>
                <th className="px-3 py-3 font-medium">{t("comun.galeria")}</th>
                <th className="px-3 py-3 font-medium">{t("comun.capacidad")}</th>
                <th className="px-3 py-3 font-medium">{t("comun.precio-base")}</th>
                <th className="px-3 py-3 font-medium">{t("tabla.estado-estado")}</th>
                <th className="px-3 py-3 font-medium text-right">{t("comunes.acciones")}</th>
              </tr>
            </thead>
            {/* APLICAMOS LA ANIMACIÓN AL TBODY */}
            <motion.tbody 
              variants={container} 
              initial="hidden" 
              animate="show" 
              className="divide-y divide-white/5"
            >
              {loading ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-slate-400">{t("flota.cargando-barcos")}</td></tr>
              ) : boats.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-8 text-center text-slate-400">{t("flota.sin-barcos")}</td></tr>
              ) : (
                <AnimatePresence>
                  {boats.map((boat) => (
                    <motion.tr 
                      key={boat.id} 
                      variants={item}
                      className="hover:bg-white/5 transition-colors group"
                    >
                      <td data-label={t("tabla.barco")} className="px-3 py-3 font-medium text-white">
                        <div className="flex items-center gap-3">
                          <div className="h-11 w-16 shrink-0 overflow-hidden rounded-lg border border-white/15 bg-white/5">
                            {boat.imagenes?.[0] ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={boat.imagenes[0]}
                                alt={`Portada de ${boat.nombre}`}
                                className="h-full w-full object-cover"
                                loading="lazy"
                              />
                            ) : (
                              <span className="flex h-full w-full items-center justify-center text-slate-500">
                                <Ship size={16} />
                              </span>
                            )}
                          </div>
                          <span className="min-w-0">
                            <span className="block truncate">{boat.nombre}</span>
                            <span className="block text-[11px] font-normal text-slate-500">
                              {boat.capacidad} pax · {boat.precio_base} €
                            </span>
                          </span>
                        </div>
                      </td>
                      <td data-label={t("comun.galeria")} className="px-3 py-3 text-slate-300">
                        <span className="inline-flex items-center gap-1 text-xs font-medium">
                          <Images size={13} className="text-slate-400" />
                          {boat.imagenes?.length ?? 0} foto(s)
                        </span>
                        <span className="mt-0.5 block text-[11px] text-slate-500">
                          {leerExperiencias(boat.experiencias).length} experiencia(s)
                        </span>
                        {boat.ficha_pdf_url ? (
                          <span className="mt-0.5 block text-[11px] font-medium text-emerald-600">
                            Ficha PDF
                          </span>
                        ) : null}
                      </td>
                      <td data-label={t("comun.capacidad")} className="px-3 py-3 text-slate-300">{boat.capacidad} {t("comunes.personas")}</td>
                      <td data-label={t("tabla.precio")} className="px-3 py-3 text-slate-300">{boat.precio_base} €</td>
                      <td data-label={t("tabla.estado-estado")} className="px-3 py-3">
                        <span className={`badge-lux ${boat.activo ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400" : "border-red-500/20 bg-red-500/10 text-red-400"}`}>
                          {boat.activo ? t("estado.activo") : t("estado.inactivo")}
                        </span>
                      </td>
                      <td data-label={t("comunes.acciones")} className="px-3 py-3 text-right space-x-2 opacity-80 group-hover:opacity-100 transition-opacity">
                        <button data-seccion-tour="fotos-experiencias" onClick={() => setGestorBarco(boat)} className="text-amber-300 hover:text-amber-200 bg-amber-500/10 hover:bg-amber-500/20 p-2 rounded-md transition-colors" title={t("flota.fotos-experiencias")}>
                          <ImagePlus size={16} />
                        </button>
                        <button onClick={() => openEditModal(boat)} className="text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 p-2 rounded-md transition-colors" title={t("boton.editar")}>
                          <Pencil size={16} />
                        </button>
                        <button onClick={() => handleDeleteBoat(boat.id, boat.nombre)} className="text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 p-2 rounded-md transition-colors" title={t("boton.eliminar")}>
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </motion.tr>
                  ))}
                </AnimatePresence>
              )}
            </motion.tbody>
          </table>
        </div>
      </div>

      {/* MODAL CRISTAL */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="surface lux-elevated w-full max-w-md overflow-hidden rounded-2xl flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-slate-900/8 shrink-0">
              <h2 className="text-xl font-bold text-white">{editingId ? t("flota.editar-barco") : t("flota.anadir-barco")}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition-colors" aria-label={t("comun.cerrar")}><X size={20} /></button>
            </div>
            <form onSubmit={handleSaveBoat} className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">{t("comun.nombre-barco")}</label>
                <input type="text" required value={newName} onChange={(e) => setNewName(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">{t("comun.capacidad")}</label>
                  <input type="number" required min="1" value={newCapacity} onChange={(e) => setNewCapacity(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">{t("comunes.precio")}</label>
                  <input type="number" required min="0" step="0.01" value={newPrice} onChange={(e) => setNewPrice(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
              </div>
              <div data-seccion-tour="modalidad-tarifa">
                <label htmlFor="modalidadTarifa" className="block text-sm font-medium text-slate-300 mb-1">{t("flota.modalidad-tarifa")}</label>
                <select id="modalidadTarifa" value={newModalidad} onChange={(e) => setNewModalidad(e.target.value as ModalidadTarifa)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors [&>option]:text-slate-900">
                  <option value="pendiente_confirmar">{t("flota.modalidad-pendiente")}</option>
                  <option value="todo_incluido">{t("flota.modalidad-todo-incluido")}</option>
                  <option value="solo_barco">{t("flota.modalidad-solo-barco")}</option>
                </select>
              </div>
              <div className="flex items-center gap-2 mt-2">
                <input type="checkbox" id="isActive" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="w-4 h-4 accent-blue-500 cursor-pointer" />
                <label htmlFor="isActive" className="text-sm font-medium text-slate-300 cursor-pointer">{t("flota.barco-activo")}</label>
              </div>
              <div className="pt-4 flex flex-col sm:flex-row gap-3 shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} className="btn-lux-ghost order-2 flex-1 sm:order-1">{t("boton.cancelar")}</button>
                <button type="submit" disabled={saving} className="btn-lux order-1 flex-1 sm:order-2">
                  {saving ? t("boton.guardar") + "..." : (editingId ? t("boton.editar") : t("boton.guardar"))}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* GESTOR MULTIMEDIA (galería + experiencias del armador) */}
      {gestorBarco && (
        <GestorMultimedia
          barco={{
            id: gestorBarco.id,
            nombre: gestorBarco.nombre,
            imagenes: gestorBarco.imagenes ?? [],
            experiencias: leerExperiencias(gestorBarco.experiencias),
            fichaPdfUrl: gestorBarco.ficha_pdf_url ?? null,
          }}
          onClose={() => setGestorBarco(null)}
          onSaved={fetchBoats}
        />
      )}
    </div>
  );
}