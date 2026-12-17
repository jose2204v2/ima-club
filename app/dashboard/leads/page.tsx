"use client";

import { useEffect, useState, useMemo, useSyncExternalStore } from "react";
import { createClient } from "@/utils/client";
import { actualizarLeadCRM, crearLead } from "@/app/actions/registros";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus, Sparkles, Trash2, X,
  Target, Phone, Mail, Copy, Link2, ExternalLink, ArrowRight, Pencil, Check,
} from "lucide-react";
import ConvertirPropuestaDrawer from "./components/ConvertirPropuestaDrawer";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { useIdioma } from "../components/IdiomaProvider";
import type { ContextoSesion } from "@/utils/sesion";
import {
  PREFIJOS_TELEFONO,
  PREFIJO_TELEFONO_POR_DEFECTO,
  componerTelefono,
  type PrefijoTelefono,
} from "@/utils/telefonos";
import {
  PROVENIENCIAS,
  provenienciaLegible,
  requiereDetalleProveniencia,
  type Proveniencia,
} from "@/utils/proveniencia";

type Lead = Database["public"]["Tables"]["leads"]["Row"];

type AiData = {
  score: number;
  temperature: string;
  analysis: string;
  recommended_boat: string;
  objections: string[];
  message: string;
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

/**
 * Normaliza el lead antes de enviarlo a `/api/generate-message`: Supabase
 * devuelve `null` en las columnas opcionales vacías y el endpoint valida con
 * Zod, así que los nulos viajan como `undefined` (el campo se omite en el JSON).
 */
const leadParaAnalisis = (lead: Lead) => ({
  first_name: lead.first_name ?? undefined,
  last_name: lead.last_name ?? undefined,
  email: lead.email ?? undefined,
  phone: lead.phone ?? undefined,
  source: lead.source ?? undefined,
  proveniencia: lead.proveniencia ?? undefined,
  proveniencia_detalle: lead.proveniencia_detalle ?? undefined,
  referido_por: lead.referido_por ?? undefined,
  notes: lead.notes ?? undefined,
  budget: lead.budget ?? undefined,
  personas: lead.personas ?? undefined,
  fecha: lead.fecha ?? undefined,
  duracion: lead.duracion ?? undefined,
});

export default function LeadsPage() {
  const { t } = useIdioma();
  const etiquetaEstadoLead = (estado: string | null): string => {
    switch (estado) {
      case "convertido": return t("estado.convertido");
      case "nuevo": return t("estado.nuevo");
      case "pendiente": return t("estado.pendiente");
      default: return estado ?? "";
    }
  };
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  // La captación y la conversión usan Server Actions: no hace falta router aquí.


  // Modal Crear Lead
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  // Teléfono internacional: prefijo elegido + número nacional (Fase 4).
  const [phonePrefijo, setPhonePrefijo] = useState<PrefijoTelefono>(PREFIJO_TELEFONO_POR_DEFECTO);
  const [phone, setPhone] = useState("");
  const [proveniencia, setProveniencia] = useState<string>("Instagram");
  const [provenienciaDetalle, setProvenienciaDetalle] = useState("");
  const [referidoPor, setReferidoPor] = useState("");
  const [budget, setBudget] = useState("");
  const [personas, setPersonas] = useState("");
  const [fecha, setFecha] = useState("");
  const [duracion, setDuracion] = useState("");
  const [saving, setSaving] = useState(false);

  // Enlace público de captación + conversión asistida a propuesta
  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  // Origen del navegador solo tras hidratar (en el servidor vale ""): el
  // enlace público no participa en la hidratación y no necesita un efecto.
  const origen = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );
  const [leadAConvertir, setLeadAConvertir] = useState<Lead | null>(null);

  // Edición de proveniencia y referido del lead (Bloque 3 de la Fase 7)
  const [leadEditando, setLeadEditando] = useState<Lead | null>(null);
  const [editProveniencia, setEditProveniencia] = useState("");
  const [editProvenienciaDetalle, setEditProvenienciaDetalle] = useState("");
  const [editReferidoPor, setEditReferidoPor] = useState("");
  const [guardandoEdicion, setGuardandoEdicion] = useState(false);

  // Modal IA Análisis
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [aiData, setAiData] = useState<AiData | null>(null); 
  const [generatingAi, setGeneratingAi] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);

  const supabase = useMemo(() => createClient(), []);

  useEffect(() => {
    let isMounted = true;
    const loadData = async () => {
      const [leadsRes, contextoActual] = await Promise.all([
        supabase.from("leads").select("*").order("created_at", { ascending: false }),
        obtenerContextoSesion(),
      ]);
      if (!isMounted) return;
      if (leadsRes.error) setError(leadsRes.error.message);
      else setLeads(leadsRes.data || []);
      setContexto(contextoActual);
      setLoading(false);
    };
    loadData();
    return () => { isMounted = false; };
  }, [supabase]);

  const fetchLeads = async () => {
    const { data } = await supabase.from("leads").select("*").order("created_at", { ascending: false });
    if (data) setLeads(data);
  };

  const handleAddLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    // Alta con la agencia activa explícita (§6.4 #13): manda el selector.
    const resultado = await crearLead({
      nombre: firstName,
      apellidos: lastName,
      email,
      telefono: componerTelefono(phonePrefijo, phone),
      origen: proveniencia,
      presupuesto: budget ? Number(budget) : null,
      personas,
      fecha: fecha || null,
      duracion,
      proveniencia: proveniencia as Proveniencia,
      provenienciaDetalle,
      referidoPor,
    });

    if (resultado.ok) {
      setFirstName(""); setLastName(""); setEmail(""); setPhone("");
      setPhonePrefijo(PREFIJO_TELEFONO_POR_DEFECTO);
      setBudget(""); setPersonas(""); setFecha(""); setDuracion("");
      setProveniencia("Instagram"); setProvenienciaDetalle(""); setReferidoPor("");
      setIsModalOpen(false);
      await fetchLeads();
      toast.success("Lead creado con éxito"); 
    } else { 
      toast.error("Error al crear lead: " + resultado.error); 
    }
    setSaving(false);
  };

  /** Abre la edición de proveniencia y referido de un lead del CRM. */
  const abrirEdicionProveniencia = (lead: Lead) => {
    setLeadEditando(lead);
    setEditProveniencia(lead.proveniencia ?? "");
    setEditProvenienciaDetalle(lead.proveniencia_detalle ?? "");
    setEditReferidoPor(lead.referido_por ?? "");
  };

  /** Guarda la proveniencia y el referido del lead (Server Action con Zod). */
  const guardarProvenienciaLead = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!leadEditando) return;

    setGuardandoEdicion(true);
    const resultado = await actualizarLeadCRM({
      leadId: leadEditando.id,
      proveniencia: editProveniencia as Proveniencia,
      provenienciaDetalle: editProvenienciaDetalle,
      referidoPor: editReferidoPor,
    });
    setGuardandoEdicion(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Proveniencia y referido actualizados");
    setLeadEditando(null);
    await fetchLeads();
  };

  const handleDeleteLead = async (id: string) => {
    if (!window.confirm("¿Seguro que quieres eliminar este lead?")) return;
    const { error } = await supabase.from("leads").delete().eq("id", id);
    if (!error) {
      await fetchLeads();
      toast.success("Lead eliminado"); 
    } else {
      toast.error("Error al eliminar: " + error.message); 
    }
  };

  const handleGenerateAiMessage = async (lead: Lead) => {
    setSelectedLead(lead);
    setIsAiModalOpen(true);
    setGeneratingAi(true);
    setAiData(null);

    try {
      const response = await fetch('/api/generate-message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lead: leadParaAnalisis(lead) })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        const detalle =
          data && typeof data.error === "string" && data.error.trim().length > 0
            ? data.error
            : `El servidor respondió ${response.status}.`;
        throw new Error(detalle);
      }
      if (!data) throw new Error("La IA no devolvió un análisis válido.");
      setAiData(data);
    } catch (err) {
      toast.error(
        "No se pudo analizar el lead: " + (err instanceof Error ? err.message : "Error desconocido")
      );
      setIsAiModalOpen(false);
    } finally { setGeneratingAi(false); }
  };

  const copyToClipboard = async (text: string, mensaje = "Copiado al portapapeles") => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(mensaje);
    } catch {
      toast.error("No se pudo copiar. Selecciona el texto a mano.");
    }
  };

  // Enlace público de captación de la agencia activa (v3 §5.2 paso 1).
  const enlaceCaptacion =
    contexto?.empresaActiva && origen
      ? `${origen}/inquire/${contexto.empresaActiva.empresaId}`
      : null;

  return (
    <div className="space-y-6 relative">
      <PageHeaderNautico
        eyebrow="CRM"
        titulo="Leads"
        subtitulo="Gestiona los contactos interesados y conviértelos en propuestas."
        icono={Target}
        acciones={
          <button onClick={() => setIsModalOpen(true)} className="btn-lux w-full sm:w-auto">
            <Plus size={18} /> {t("boton.anadir-lead")}
          </button>
        }
      />

      {/* ENLACE PÚBLICO DE CAPTACIÓN (v3 §5.2 paso 1) */}
      <section data-seccion-tour="enlace-captacion" className="card-luxury animate-fade-in-up p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <p className="lux-eyebrow text-lux-champagne">{t("leads.enlace-publico")}</p>
            <h2 className="mt-1 font-display text-xl font-semibold tracking-tight text-lux-ink">
              {t("leads.formulario-list")}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              {t("leads.formulario-desc")}
            </p>
            <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-900/8 bg-slate-50 px-3 py-2">
              <Link2 size={14} className="shrink-0 text-lux-sea" />
              <code className="truncate text-xs text-lux-ink">
                {enlaceCaptacion ?? t("leads.selecciona-agencia")}
              </code>
            </div>
          </div>

          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <button
              type="button"
              disabled={!enlaceCaptacion}
              onClick={() =>
                enlaceCaptacion &&
                copyToClipboard(enlaceCaptacion, t("leads.enlace-copiado"))
              }
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Copy size={16} /> {t("leads.copiar-enlace")}
            </button>
            {enlaceCaptacion && (
              <a
                href={enlaceCaptacion}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-lux-ink transition-colors hover:bg-slate-50"
              >
                <ExternalLink size={16} /> {t("leads.abrir")}
              </a>
            )}
          </div>
        </div>
      </section>

      {error && <div className="bg-red-500/10 border border-red-500 text-red-500 p-4 rounded-lg">Error: {error}</div>}

      <div data-seccion-tour="tabla-leads" className="surface lux-elevated min-w-0 overflow-x-clip rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse align-middle">
            <thead>
              <tr className="bg-slate-50 text-slate-500 text-sm border-b border-slate-900/8">
                <th className="px-3 py-3 font-medium">{t("tabla.nombre")}</th>
                <th className="px-3 py-3 font-medium">{t("comun.contacto")}</th>
                <th className="px-3 py-3 font-medium">{t("comun.detalles-solicitud")}</th>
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
                <tr><td colSpan={5} className="px-6 py-8 text-center text-slate-400">{t("comun.cargando")}</td></tr>
              ) : leads.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-8 text-center text-slate-400">{t("comun.sin-leads")}</td></tr>
              ) : (
                <AnimatePresence>
                  {leads.map((lead) => (
                    <motion.tr 
                      key={lead.id} 
                      variants={item}
                      className="hover:bg-white/5 transition-colors group"
                    >
                      <td data-label={t("comun.cliente")} className="px-3 py-3 font-medium text-white">
                        <div className="flex flex-wrap items-center gap-2">
                          <Target size={16} className="shrink-0 text-blue-400" />
                          <span className="min-w-0 truncate">
                            {lead.first_name} {lead.last_name}
                          </span>
                          {provenienciaLegible(lead.proveniencia, lead.proveniencia_detalle) ? (
                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-lux-turquoise/40 bg-lux-turquoise/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-lux-sea">
                              {provenienciaLegible(lead.proveniencia, lead.proveniencia_detalle)}
                            </span>
                          ) : lead.source ? (
                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-slate-900/10 bg-slate-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                              {lead.source}
                            </span>
                          ) : null}
                          {lead.referido_por ? (
                            <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full border border-lux-champagne/40 bg-lux-champagne/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-lux-champagne">
                              Ref. {lead.referido_por}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td data-label={t("comun.contacto")} className="px-3 py-3 text-slate-300">
                        {lead.email && (
                          <div className="flex items-center gap-1 text-sm">
                            <Mail size={12} className="shrink-0" />
                            <span className="cell-truncate" title={lead.email}>{lead.email}</span>
                          </div>
                        )}
                        {lead.phone && (
                          <div className="flex items-center gap-1 text-sm text-slate-400 mt-1 whitespace-nowrap">
                            <Phone size={12} className="shrink-0" /> {lead.phone}
                          </div>
                        )}
                      </td>
                      <td data-label={t("leads.preferencias")} className="px-3 py-3 text-slate-300 text-sm">
                        <div className="flex flex-col gap-1">
                          {lead.personas && <span className="flex items-center gap-1">👥 {lead.personas} pax</span>}
                          {lead.budget && (
                            <span className="flex items-center gap-1">
                              💶 {t("leads.presupuesto-estimado")}: {lead.budget} €
                            </span>
                          )}
                          {lead.fecha && <span className="flex items-center gap-1">📅 {lead.fecha}</span>}
                        </div>
                      </td>
                      <td data-label={t("tabla.estado-estado")} className="px-3 py-3">
                        <span className={`badge-lux ${
                          lead.status === 'convertido'
                            ? "border-emerald-500/20 bg-emerald-500/10 text-emerald-400"
                            : "border-blue-500/20 bg-blue-500/10 text-blue-400"
                        }`}>
                          {etiquetaEstadoLead(lead.status)}
                        </span>
                      </td>
                      <td data-label={t("comunes.acciones")} className="px-3 py-3 text-right space-x-2 opacity-80 group-hover:opacity-100 transition-opacity">
                        {lead.status !== 'convertido' && (
                          <>
                            <button onClick={() => setLeadAConvertir(lead)} className="text-white bg-gradient-to-r from-lux-sea to-lux-turquoise hover:-translate-y-0.5 text-sm font-bold px-3 py-2 rounded-md transition-all shadow-lg shadow-sky-500/20 inline-flex items-center gap-1">
                              <ArrowRight size={16}/> {t("boton.convertir-propuesta")}
                            </button>
                            <button data-seccion-tour="asistente-ia" onClick={() => handleGenerateAiMessage(lead)} className="text-slate-300 hover:text-white bg-white/5 hover:bg-white/10 text-sm font-medium px-3 py-2 rounded-md transition-colors inline-flex items-center gap-1">
                              <Sparkles size={16}/> {t("leads.analizar")}
                            </button>
                          </>
                        )}
                        <button onClick={() => abrirEdicionProveniencia(lead)} className="text-lux-sea hover:text-lux-turquoise bg-lux-turquoise/10 hover:bg-lux-turquoise/20 p-2 rounded-md transition-colors" title={t("leads.editar-proveniencia")}>
                          <Pencil size={16} />
                        </button>
                        <button onClick={() => handleDeleteLead(lead.id)} className="text-red-400 hover:text-red-300 bg-red-500/10 hover:bg-red-500/20 p-2 rounded-md transition-colors" title="Eliminar">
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

      {/* MODAL CREAR LEAD */}
      {isModalOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-white/10 shrink-0">
              <h2 className="text-xl font-bold text-white">{t("leads.nuevo")}</h2>
              <button onClick={() => setIsModalOpen(false)} className="text-slate-400 hover:text-white transition-colors"><X size={20} /></button>
            </div>
            <form onSubmit={handleAddLead} className="p-6 space-y-4 overflow-y-auto custom-scrollbar">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input type="text" required placeholder={t("tabla.nombre")} value={firstName} onChange={e => setFirstName(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
                <input type="text" required placeholder={t("leads.apellido")} value={lastName} onChange={e => setLastName(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
                <div className="flex gap-2">
                  <select
                    aria-label="Prefijo internacional"
                    value={phonePrefijo}
                    onChange={e => setPhonePrefijo(e.target.value as PrefijoTelefono)}
                    className="w-[7.5rem] shrink-0 bg-white/5 text-white px-3 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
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
                    onChange={e => setPhone(e.target.value)}
                    className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input type="text" placeholder={t("leads.personas-ph")} value={personas} onChange={e => setPersonas(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
                <input type="number" placeholder={t("leads.presupuesto-ph")} value={budget} onChange={e => setBudget(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <input type="date" value={fecha} onChange={e => setFecha(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none" />
                <select value={duracion} onChange={e => setDuracion(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none">
                  <option value="" className="bg-slate-800">{t("leads.duracion-ph")}</option>
                  <option value="10:00-13:30 (Morning)" className="bg-slate-800">{t("leads.manana")}</option>
                  <option value="14:00-17:30 (Afternoon)" className="bg-slate-800">{t("leads.tarde")}</option>
                  <option value="10:00-17:00 (Full Day Mañana)" className="bg-slate-800">{t("leads.dia-completo")}</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{t("leads.como-conocio")}</label>
                  <select value={proveniencia} onChange={e => setProveniencia(e.target.value)} className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none">
                    {PROVENIENCIAS.map((opcion) => (
                      <option key={opcion.valor} value={opcion.valor} className="bg-slate-800">
                        {opcion.etiqueta}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{t("leads.referido-por")}</label>
                  <input
                    type="text"
                    value={referidoPor}
                    onChange={e => setReferidoPor(e.target.value)}
                    maxLength={120}
                    placeholder="Amigo, concierge, agencia…"
                    className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                  />
                </div>
              </div>
              {requiereDetalleProveniencia(proveniencia) && (
                <input
                  type="text"
                  required
                  value={provenienciaDetalle}
                  onChange={e => setProvenienciaDetalle(e.target.value)}
                  maxLength={180}
                  placeholder="Especifica cómo nos conoció (feria, revista, evento…)"
                  className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                />
              )}
              <div className="pt-4 flex flex-col sm:flex-row gap-3 shrink-0">
                <button type="button" onClick={() => setIsModalOpen(false)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-medium py-2.5 rounded-lg transition-colors order-2 sm:order-1">{t("boton.cancelar")}</button>
                <button type="submit" disabled={saving} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg transition-all disabled:opacity-50 order-1 sm:order-2">{saving ? t("boton.guardar") + "..." : t("leads.guardar-lead")}</button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* MODAL: PROVENIENCIA Y REFERIDO DEL LEAD (Bloque 3 de la Fase 7) */}
      {leadEditando && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="flex justify-between items-center p-6 border-b border-white/10">
              <div className="min-w-0">
                <h2 className="text-xl font-bold text-white">{t("leads.editar-proveniencia")}</h2>
                <p className="mt-1 truncate text-xs text-slate-400">
                  {leadEditando.first_name} {leadEditando.last_name}
                </p>
              </div>
              <button onClick={() => setLeadEditando(null)} className="text-slate-400 hover:text-white transition-colors" aria-label="Cerrar"><X size={20} /></button>
            </div>
            <form onSubmit={guardarProvenienciaLead} className="p-6 space-y-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{t("leads.como-conocio")}</label>
                <select
                  value={editProveniencia}
                  onChange={e => setEditProveniencia(e.target.value)}
                  className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                >
                  <option value="" className="bg-slate-800">{t("comun.sin-dato")}</option>
                  {PROVENIENCIAS.map((opcion) => (
                    <option key={opcion.valor} value={opcion.valor} className="bg-slate-800">
                      {opcion.etiqueta}
                    </option>
                  ))}
                </select>
              </div>

              {requiereDetalleProveniencia(editProveniencia) && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{t("leads.detalle-otro")}</label>
                  <input
                    type="text"
                    value={editProvenienciaDetalle}
                    onChange={e => setEditProvenienciaDetalle(e.target.value)}
                    maxLength={180}
                    placeholder="Feria, revista, evento privado…"
                    className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{t("leads.referido-por")}</label>
                <input
                  type="text"
                  value={editReferidoPor}
                  onChange={e => setEditReferidoPor(e.target.value)}
                  maxLength={120}
                  placeholder="Amigo, concierge, agencia colaboradora…"
                  className="w-full bg-white/5 text-white px-4 py-2.5 rounded-lg border border-white/10 focus:border-blue-500 outline-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button type="button" onClick={() => setLeadEditando(null)} className="flex-1 bg-white/5 hover:bg-white/10 text-white font-medium py-2.5 rounded-lg transition-colors order-2 sm:order-1">{t("boton.cancelar")}</button>
                <button type="submit" disabled={guardandoEdicion} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white font-bold py-2.5 rounded-lg transition-all disabled:opacity-50 order-1 sm:order-2 inline-flex items-center justify-center gap-2">
                  {guardandoEdicion ? t("boton.guardar") + "..." : (<><Check size={16} /> {t("boton.guardar")}</>)}
                </button>
              </div>
            </form>
          </motion.div>
        </div>
      )}

      {/* DRAWER: CONVERTIR LEAD EN PROPUESTA (v3 §5.2 pasos 2–3) */}
      {leadAConvertir && (
        <ConvertirPropuestaDrawer
          lead={leadAConvertir}
          onClose={() => setLeadAConvertir(null)}
          onConverted={fetchLeads}
        />
      )}

      {/* MODAL ANÁLISIS IA */}
      {isAiModalOpen && selectedLead && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <motion.div initial={{ scale: 0.95, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="bg-[#0f172a]/95 backdrop-blur-2xl rounded-2xl border border-white/10 shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh]">
            <div className="flex justify-between items-center p-6 border-b border-white/10 bg-white/5 shrink-0">
              <h2 className="text-xl font-bold text-white flex items-center gap-2"><Sparkles size={20} className="text-purple-400"/> {t("leads.analisis-ia")}</h2>
              <button onClick={() => setIsAiModalOpen(false)} className="text-slate-400 hover:text-white transition-colors"><X size={20} /></button>
            </div>
            <div className="p-6 overflow-y-auto custom-scrollbar">
              {generatingAi ? (
                <div className="flex flex-col items-center justify-center py-16">
                  <div className="w-10 h-10 border-4 border-purple-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                  <p className="text-purple-300 font-medium animate-pulse">{t("leads.analizando")}</p>
                </div>
              ) : aiData && (
                <div className="space-y-5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="bg-white/5 border border-white/10 p-4 rounded-xl">
                      <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mb-1">{t("leads.temperatura")}</p>
                      <div className="flex items-center gap-2">
                        <span className="text-2xl">{aiData.temperature === 'Caliente' ? '🔥' : aiData.temperature === 'Tibio' ? '🌤️' : '❄️'}</span>
                        <span className="text-lg font-bold uppercase text-white">{aiData.temperature}</span>
                      </div>
                    </div>
                    <div className="bg-white/5 border border-white/10 p-4 rounded-xl">
                      <p className="text-xs text-slate-400 font-bold uppercase tracking-wider mb-1">Score</p>
                      <div className="flex items-center gap-3">
                        <span className="text-2xl font-bold text-white">{aiData.score}/100</span>
                        <div className="flex-1 bg-[#0f172a] h-2 rounded-full overflow-hidden border border-white/5">
                          <div className={`h-full ${aiData.score > 70 ? 'bg-emerald-500' : aiData.score > 40 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ width: `${aiData.score}%` }}></div>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="bg-blue-500/10 border border-blue-500/30 p-4 rounded-xl">
                    <p className="text-sm font-bold text-blue-400 mb-1 flex items-center gap-2">🧠 {t("leads.analisis-interno")}</p>
                    <p className="text-slate-300 text-sm">{aiData.analysis}</p>
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-300 mb-2">📱 {t("leads.mensaje-sugerido")}</p>
                    <div className="bg-[#0f172a] p-4 rounded-xl border border-white/10 text-slate-200 text-sm whitespace-pre-wrap max-h-40 overflow-y-auto custom-scrollbar">
                      {aiData.message}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}