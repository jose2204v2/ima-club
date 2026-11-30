"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { Plus, Trash2, Tag, Calendar, MapPin } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { listarFranjasCatalogo, listarMisFranjas } from "@/app/actions/franjas";
import { duracionHorasFranja, type FranjaHoraria } from "@/utils/franjas";

type Row<T extends keyof Database["public"]["Tables"]> = Database["public"]["Tables"][T]["Row"];

type Boat = Pick<Row<"barcos">, "id" | "nombre">;
type Season = Pick<Row<"temporadas">, "id" | "name" | "start_date" | "end_date">;
type Rate = Row<"tarifas"> & {
  barcos: { nombre: string } | null;
  temporadas: { name: string } | null;
};

const ROUTES = ["Estándar", "Es Vedra", "Formentera", "Ruta Norte"];

export default function RatesPage() {
  const [rates, setRates] = useState<Rate[]>([]);
  const [boats, setBoats] = useState<Boat[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [franjas, setFranjas] = useState<FranjaHoraria[]>([]);
  const [catalogo, setCatalogo] = useState<FranjaHoraria[]>([]);
  const [loading, setLoading] = useState(true);

  // Estado para el Modal de Tarifas
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedBoat, setSelectedBoat] = useState("");
  const [selectedSeason, setSelectedSeason] = useState("");
  const [duration, setDuration] = useState("3.5");
  const [route, setRoute] = useState("Estándar");
  const [price, setPrice] = useState("");
  const [discount, setDiscount] = useState("0");
  const [saving, setSaving] = useState(false);

  // Estado para el Modal de Temporadas
  const [isSeasonModalOpen, setIsSeasonModalOpen] = useState(false);
  const [seasonName, setSeasonName] = useState("");
  const [seasonStart, setSeasonStart] = useState("");
  const [seasonEnd, setSeasonEnd] = useState("");
  const [editingSeasonId, setEditingSeasonId] = useState<string | null>(null);

  const supabase = useMemo(() => createClient(), []);

  const fetchData = useCallback(async () => {
    const [ratesRes, boatsRes, seasonsRes, propiasRes, catalogoRes] = await Promise.all([
      supabase.from("tarifas").select(`*, barcos (nombre), temporadas (name)`).order("created_at", { ascending: false }),
      supabase.from("barcos").select("id, nombre").eq("activo", true),
      supabase.from("temporadas").select("id, name, start_date, end_date"),
      listarMisFranjas(),
      listarFranjasCatalogo()
    ]);

    if (ratesRes.data) setRates(ratesRes.data);
    if (boatsRes.data) setBoats(boatsRes.data);
    if (seasonsRes.data) setSeasons(seasonsRes.data);
    if (propiasRes.ok) setFranjas(propiasRes.data);
    if (catalogoRes.ok) setCatalogo(catalogoRes.data);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    const load = async () => { if (active) await fetchData(); };
    setTimeout(load, 0);
    return () => { active = false; };
  }, [fetchData]);

  // Duraciones y puertos reales del armador (catálogo y valores históricos como
  // respaldo) para que las tarifas casen con sus franjas horarias.
  const duraciones = useMemo(() => {
    const valores = new Set<number>([3.5, 7]);
    [...franjas, ...catalogo].forEach((franja) => {
      const horas = duracionHorasFranja(franja.horaInicio, franja.horaFin);
      if (horas > 0) valores.add(horas);
    });
    return Array.from(valores).sort((a, b) => a - b);
  }, [franjas, catalogo]);

  const rutas = useMemo(() => {
    const valores = new Set<string>(ROUTES);
    [...franjas, ...catalogo].forEach((franja) => {
      if (franja.puerto) valores.add(franja.puerto);
    });
    return Array.from(valores);
  }, [franjas, catalogo]);

  const handleSaveSeason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!seasonStart || !seasonEnd) { toast.warning("Selecciona las fechas"); return; }
    
    const payload = { name: seasonName, start_date: seasonStart, end_date: seasonEnd };
    
    let error;
    if (editingSeasonId) {
      const { error: err } = await supabase.from("temporadas").update(payload).eq("id", editingSeasonId);
      error = err;
    } else {
      const { error: err } = await supabase.from("temporadas").insert([payload]);
      error = err;
    }

    if (error) toast.error("Error: " + error.message);
    else {
      setIsSeasonModalOpen(false);
      await fetchData();
      toast.success("Temporada guardada");
    }
  };

  const openSeasonEdit = (season: Season) => {
    setEditingSeasonId(season.id);
    setSeasonName(season.name);
    setSeasonStart(season.start_date || "");
    setSeasonEnd(season.end_date || "");
    setIsSeasonModalOpen(true);
  };

  const handleAddRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    const { error } = await supabase.from("tarifas").upsert([{
      barco_id: selectedBoat, temporada_id: selectedSeason, duracion_horas: Number(duration),
      route: route, price: Number(price), discount_pct: Number(discount)
    }], { onConflict: 'barco_id, temporada_id, duracion_horas, route' });

    if (error) toast.error("Error: " + error.message);
    else {
      setIsModalOpen(false);
      setPrice(""); setDiscount("0");
      await fetchData();
      toast.success("Tarifa guardada");
    }
    setSaving(false);
  };

  const handleDeleteRate = async (id: string) => {
    if (!window.confirm("¿Eliminar esta tarifa?")) return;
    await supabase.from("tarifas").delete().eq("id", id);
    await fetchData();
    toast.success("Tarifa eliminada");
  };

  return (
    <div className="space-y-8 relative">
      
      {/* SECCIÓN 1: CONFIGURACIÓN DE TEMPORADAS */}
      <div>
        <div className="flex justify-between items-center mb-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">Temporadas</h1>
            <p className="text-slate-400 mt-1">Define los periodos exactos del año (Alta, Baja, Media).</p>
          </div>
        </div>
        
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
          {seasons.map(season => (
            <motion.div 
              key={season.id} 
              onClick={() => openSeasonEdit(season)}
              className="bg-white/5 backdrop-blur-xl p-5 rounded-xl border border-white/10 hover:border-blue-500/50 cursor-pointer transition-all group"
            >
              <div className="flex justify-between items-center mb-3">
                <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border ${
                  season.name === 'Alta' ? "bg-red-500/10 text-red-400 border-red-500/20" :
                  season.name === 'Media' ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/20" :
                  "bg-green-500/10 text-green-400 border-green-500/20"
                }`}>
                  <Tag size={12} /> {season.name}
                </span>
                <span className="text-xs text-blue-400 opacity-0 group-hover:opacity-100 transition-opacity">Editar ✏️</span>
              </div>
              <div className="flex items-center gap-2 text-sm text-slate-300">
                <Calendar size={14} className="text-slate-500" />
                <span>{season.start_date ? new Date(season.start_date).toLocaleDateString() : '—'}</span>
                <span className="text-slate-600">→</span>
                <span>{season.end_date ? new Date(season.end_date).toLocaleDateString() : '—'}</span>
              </div>
            </motion.div>
          ))}
        </div>
      </div>

      {/* SECCIÓN 2: TARIFAS POR BARCO */}
      <div>
        <div className="flex justify-between items-center mb-4">
          <div>
            <h2 className="text-2xl font-bold text-white tracking-tight">Tarifas por Barco</h2>
            <p className="text-slate-400 mt-1">Precios base según barco, temporada, duración y puerto. Las duraciones y puertos salen de tus franjas horarias.</p>
          </div>
          <button onClick={() => setIsModalOpen(true)} className="bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 border border-blue-500/30 px-4 py-2 rounded-lg font-medium transition-all flex items-center gap-2">
            <Plus size={18} /> Nueva Tarifa
          </button>
        </div>

        <div className="bg-white/5 backdrop-blur-xl rounded-2xl border border-white/10 overflow-hidden shadow-2xl">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse whitespace-nowrap">
              <thead>
                <tr className="bg-white/5 text-slate-300 text-sm border-b border-white/10">
                  <th className="px-6 py-4 font-medium">Barco</th>
                  <th className="px-6 py-4 font-medium">Temporada</th>
                  <th className="px-6 py-4 font-medium">Duración</th>
                  <th className="px-6 py-4 font-medium">Ruta</th>
                  <th className="px-6 py-4 font-medium">Precio Base</th>
                  <th className="px-6 py-4 font-medium">Descuento</th>
                  <th className="px-6 py-4 font-medium">Precio Final</th>
                  <th className="px-6 py-4 font-medium text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {loading ? (
                  <tr><td colSpan={8} className="px-6 py-8 text-center text-slate-400">Cargando tarifas...</td></tr>
                ) : rates.length === 0 ? (
                  <tr><td colSpan={8} className="px-6 py-8 text-center text-slate-400">No hay tarifas configuradas.</td></tr>
                ) : (
                  <AnimatePresence>
                    {rates.map((rate) => {
                      const finalPrice = rate.price - (rate.price * (Number(rate.discount_pct ?? 0) / 100));
                      return (
                        <motion.tr key={rate.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="hover:bg-white/5 transition-colors group">
                          <td className="px-6 py-4 font-medium text-white">{rate.barcos?.nombre}</td>
                          <td className="px-6 py-4">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-bold border ${
                              rate.temporadas?.name === 'Alta' ? "bg-red-500/10 text-red-400 border-red-500/20" :
                              rate.temporadas?.name === 'Media' ? "bg-yellow-500/10 text-yellow-400 border-yellow-500/20" :
                              "bg-green-500/10 text-green-400 border-green-500/20"
                            }`}>
                              <Tag size={12} /> {rate.temporadas?.name}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-slate-300">{rate.duracion_horas}h</td>
                          <td className="px-6 py-4">
                            <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                              <MapPin size={12} /> {rate.route || 'Estándar'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-slate-400 line-through">{rate.price} €</td>
                          <td className="px-6 py-4 text-orange-400 font-medium">{rate.discount_pct}%</td>
                          <td className="px-6 py-4 text-emerald-400 font-bold text-lg">{finalPrice.toFixed(2)} €</td>
                          <td className="px-6 py-4 text-right">
                            <button onClick={() => handleDeleteRate(rate.id)} className="text-slate-500 hover:text-red-400 hover:bg-red-500/10 p-2 rounded-md transition-colors opacity-0 group-hover:opacity-100">
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* MODAL TEMPORADAS */}
      {isSeasonModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#1e293b]/90 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-white/10 shrink-0">
              <h2 className="text-xl font-bold text-white">Editar Periodo de Temporada</h2>
              <button onClick={() => setIsSeasonModalOpen(false)} className="text-slate-400 hover:text-white transition-colors">&times;</button>
            </div>
            <form onSubmit={handleSaveSeason} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Nombre de la Temporada</label>
                <input type="text" required value={seasonName} readOnly className="w-full bg-white/5 text-slate-400 px-4 py-2.5 rounded-lg border border-white/10 cursor-not-allowed" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Fecha Inicio</label>
                  <input type="date" required value={seasonStart} onChange={(e) => setSeasonStart(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Fecha Fin</label>
                  <input type="date" required value={seasonEnd} onChange={(e) => setSeasonEnd(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
              </div>
              <div className="pt-4 flex flex-col sm:flex-row gap-3 shrink-0">
                <button type="button" onClick={() => setIsSeasonModalOpen(false)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-medium py-2.5 rounded-lg transition-colors order-2 sm:order-1">Cancelar</button>
                <button type="submit" className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg transition-all order-1 sm:order-2">Guardar Periodo</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* MODAL NUEVA TARIFA */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#1e293b]/90 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="flex justify-between items-center p-6 border-b border-white/10 shrink-0">
              <h2 className="text-xl font-bold text-white">Nueva Tarifa</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition-colors">&times;</button>
            </div>
            <form onSubmit={handleAddRate} className="p-6 space-y-4 overflow-y-auto">
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Barco</label>
                <select required value={selectedBoat} onChange={(e) => setSelectedBoat(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors">
                  <option value="">Selecciona un barco...</option>
                  {boats.map(b => <option key={b.id} value={b.id} className="bg-slate-800">{b.nombre}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Temporada</label>
                <select required value={selectedSeason} onChange={(e) => setSelectedSeason(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors">
                  <option value="">Selecciona temporada...</option>
                  {seasons.map(s => <option key={s.id} value={s.id} className="bg-slate-800">{s.name}</option>)}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Duración</label>
                  <select value={duration} onChange={(e) => setDuration(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors">
                    {duraciones.map((horas) => (
                      <option key={horas} value={String(horas)} className="bg-slate-800">{horas} Horas</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Ruta</label>
                  <select value={route} onChange={(e) => setRoute(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors">
                    {rutas.map(r => <option key={r} value={r} className="bg-slate-800">{r}</option>)}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Precio Base (€)</label>
                  <input type="number" required min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Descuento (%)</label>
                  <input type="number" min="0" max="100" step="0.1" value={discount} onChange={(e) => setDiscount(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
              </div>
              <div className="pt-4 flex flex-col sm:flex-row gap-3 shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-medium py-2.5 rounded-lg transition-colors order-2 sm:order-1">Cancelar</button>
                <button type="submit" disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg transition-all disabled:opacity-50 order-1 sm:order-2">
                  {saving ? "Guardando..." : "Guardar Tarifa"}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}