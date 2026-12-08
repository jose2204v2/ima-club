"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import { createClient } from "@/utils/client";
import { crearCliente } from "@/app/actions/registros";
import {
  PREFIJOS_TELEFONO,
  PREFIJO_TELEFONO_POR_DEFECTO,
  componerTelefono,
  separarTelefono,
  type PrefijoTelefono,
} from "@/utils/telefonos";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { UserPlus, Pencil, Users, X } from "lucide-react";
import PageHeaderNautico from "../components/PageHeaderNautico";
type Client = {
  id: string;
  nombre: string;
  apellidos: string;
  email: string | null;
  phone: string | null;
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

export default function ClientsPage() {
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // Estados para el Modal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null); 
  
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  // Teléfono internacional: prefijo elegido + número nacional (Fase 4).
  const [phonePrefijo, setPhonePrefijo] = useState<PrefijoTelefono>(PREFIJO_TELEFONO_POR_DEFECTO);
  const [phone, setPhone] = useState("");
  const [saving, setSaving] = useState(false);

  const supabase = useMemo(() => createClient(), []);

  const fetchClients = useCallback(async () => {
    const { data, error } = await supabase
      .from("clientes")
      .select("*")
      .order("nombre", { ascending: true });

    if (error) setError(error.message);
    else setClients(data || []);
    setLoading(false);
  }, [supabase]);

  useEffect(() => {
    let active = true;
    const load = async () => { if (active) await fetchClients(); };
    const timer = setTimeout(load, 0);
    return () => { active = false; clearTimeout(timer); };
  }, [fetchClients]);

  const openCreateModal = () => {
    setEditingId(null);
    setFirstName(""); setLastName(""); setEmail(""); setPhone("");
    setPhonePrefijo(PREFIJO_TELEFONO_POR_DEFECTO);
    setIsModalOpen(true);
  };

  const openEditModal = (client: Client) => {
    const { prefijo, numero } = separarTelefono(client.phone);
    setEditingId(client.id);
    setFirstName(client.nombre);
    setLastName(client.apellidos);
    setEmail(client.email || "");
    setPhonePrefijo(prefijo);
    setPhone(numero);
    setIsModalOpen(true);
  };

  const handleSaveClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    // El teléfono se guarda en formato internacional (`+<prefijo><dígitos>`).
    const telefonoCompleto = componerTelefono(phonePrefijo, phone);

    try {
      if (editingId) {
        const { error: updateError } = await supabase
          .from("clientes")
          .update({ nombre: firstName, apellidos: lastName, email, phone: telefonoCompleto || null })
          .eq("id", editingId);

        if (updateError) {
          toast.error("Error: " + updateError.message);
          return;
        }
        toast.success("Cliente actualizado");
      } else {
        // Alta con la agencia activa explícita (§6.4 #13).
        const resultado = await crearCliente({
          nombre: firstName,
          apellidos: lastName,
          email,
          telefono: telefonoCompleto,
        });

        if (!resultado.ok) {
          toast.error(resultado.error);
          return;
        }
        toast.success("Cliente creado con éxito");
      }

      setIsModalOpen(false);
      await fetchClients();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 relative">
      <PageHeaderNautico
        eyebrow="CRM"
        titulo="Directorio de clientes"
        subtitulo="Gestiona la base de datos de tus clientes y su consentimiento RGPD."
        icono={Users}
        acciones={
          <button onClick={openCreateModal} className="btn-lux w-full sm:w-auto">
            <UserPlus size={18} /> Añadir Cliente
          </button>
        }
      />

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      <div className="surface lux-elevated overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse align-middle">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-900/8">
                <th className="px-3 py-3 font-medium">Nombre Completo</th>
                <th className="px-3 py-3 font-medium">Email</th>
                <th className="px-3 py-3 font-medium">Teléfono</th>
                <th className="px-3 py-3 font-medium text-right">Acciones</th>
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
                <tr><td colSpan={4} className="px-6 py-8 text-center text-slate-400">Cargando clientes...</td></tr>
              ) : clients.length === 0 ? (
                <tr><td colSpan={4} className="px-6 py-8 text-center text-slate-400">No hay clientes registrados.</td></tr>
              ) : (
                <AnimatePresence>
                  {clients.map((c) => (
                    <motion.tr 
                      key={c.id} 
                      variants={item}
                      className="hover:bg-white/5 transition-colors group"
                    >
                      <td data-label="Cliente" className="px-3 py-3 font-medium text-white flex items-center gap-2">
                        <Users size={16} className="shrink-0 text-blue-400" />
                        <span className="min-w-0">
                          <span className="block truncate">{c.nombre} {c.apellidos}</span>
                          {c.phone ? (
                            <span className="block text-[11px] font-normal text-slate-500">{c.phone}</span>
                          ) : null}
                        </span>
                      </td>
                      <td data-label="Email" className="px-3 py-3 text-slate-300">
                        <span className="cell-truncate" title={c.email ?? undefined}>{c.email || "—"}</span>
                      </td>
                      <td data-label="Teléfono" className="px-3 py-3 text-slate-300">{c.phone || "—"}</td>
                      <td data-label="Acciones" className="px-3 py-3 text-right opacity-80 group-hover:opacity-100 transition-opacity">
                        <button 
                          onClick={() => openEditModal(c)}
                          className="text-blue-400 hover:text-blue-300 bg-blue-500/10 hover:bg-blue-500/20 p-2 rounded-md transition-colors"
                          title="Editar Cliente"
                        >
                          <Pencil size={16} />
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
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-white/10 shrink-0">
              <h2 className="text-xl font-bold text-white">
                {editingId ? "Editar Cliente" : "Añadir Nuevo Cliente"}
              </h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition-colors"><X size={20} /></button>
            </div>
            <form onSubmit={handleSaveClient} className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Nombre</label>
                  <input type="text" required value={firstName} onChange={(e) => setFirstName(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
                <div>
                  <label className="block text-sm font-medium text-slate-300 mb-1">Apellido</label>
                  <input type="text" required value={lastName} onChange={(e) => setLastName(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Email</label>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors" />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-1">Teléfono</label>
                <div className="flex gap-2">
                  <select
                    aria-label="Prefijo internacional"
                    value={phonePrefijo}
                    onChange={(e) => setPhonePrefijo(e.target.value as PrefijoTelefono)}
                    className="w-[7.5rem] shrink-0 bg-white/5 text-white px-3 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors"
                  >
                    {PREFIJOS_TELEFONO.map((opcion) => (
                      <option key={opcion.valor} value={opcion.valor} className="bg-slate-800">
                        {opcion.etiqueta}
                      </option>
                    ))}
                  </select>
                  <input
                    type="tel"
                    inputMode="tel"
                    placeholder={phonePrefijo === 'otro' ? '+44 7700 900123' : '600 000 000'}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:outline-none focus:border-blue-500 transition-colors"
                  />
                </div>
              </div>
              <div className="pt-4 flex flex-col sm:flex-row gap-3 shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-medium py-2.5 rounded-lg transition-colors order-2 sm:order-1">Cancelar</button>
                <button type="submit" disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg transition-all disabled:opacity-50 order-1 sm:order-2">
                  {saving ? "Guardando..." : (editingId ? "Actualizar Cliente" : "Guardar Cliente")}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </div>
  );
}