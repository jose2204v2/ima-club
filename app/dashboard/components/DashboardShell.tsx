"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { useEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "sonner";
import TutorialModal from "../TutorialModal";
import { cambiarEmpresaActiva } from "@/app/actions/sesion";
import {
  esTripulacion,
  permisoActivo,
  tieneTipo,
  type ContextoSesion,
  type MembresiaEmpresa,
} from "@/utils/sesion";
import {
  LayoutDashboard, Target, Ship, Calendar, Users, FileText,
  CheckSquare, Gift, Settings, Bell, LogOut, Menu, X, Anchor, Tags,
  ClipboardCheck, Sailboat, CircleDollarSign, Handshake, UserCog, ChevronDown,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

/**
 * Shell del dashboard: selector de empresa activa y menú dinámico por
 * `tipos[]` de la empresa + `puesto`/`permisos` del usuario (v3 §3.1–§3.3).
 */

type Notification = Database["public"]["Tables"]["notificaciones"]["Row"];

type NavItem = { key: string; name: string; path: string; icon: LucideIcon };

const NAV: NavItem[] = [
  { key: "inicio", name: "Inicio", path: "/dashboard", icon: LayoutDashboard },
  { key: "leads", name: "Leads (CRM)", path: "/dashboard/leads", icon: Target },
  { key: "proposals", name: "Propuestas", path: "/dashboard/proposals", icon: FileText },
  { key: "clients", name: "Clientes", path: "/dashboard/clients", icon: Users },
  { key: "boats", name: "Flota", path: "/dashboard/boats", icon: Ship },
  { key: "rates", name: "Tarifas y temporadas", path: "/dashboard/rates", icon: Tags },
  { key: "calendar", name: "Calendario", path: "/dashboard/calendar", icon: Calendar },
  { key: "reservations", name: "Reservas", path: "/dashboard/reservations", icon: CheckSquare },
  { key: "productos", name: "Productos propios", path: "/dashboard/productos", icon: Gift },
  { key: "acuerdos", name: "Acuerdos con agencias", path: "/dashboard/acuerdos", icon: Handshake },
  { key: "operacion", name: "Operación diaria", path: "/dashboard/operacion", icon: ClipboardCheck },
  { key: "trabajadores", name: "Trabajadores", path: "/dashboard/trabajadores", icon: UserCog },
  { key: "capitan", name: "Vista Capitán", path: "/dashboard/capitan", icon: Sailboat },
  { key: "comisiones", name: "Comisiones", path: "/dashboard/comisiones", icon: CircleDollarSign },
  { key: "extras", name: "Mis extras y servicios", path: "/dashboard/extras", icon: Gift },
  { key: "config", name: "Configuración", path: "/dashboard/config", icon: Settings },
];

/** Menú permitido según tipo de empresa, puesto y permisos (v3 §3.3). */
function menuParaContexto(contexto: ContextoSesion): NavItem[] {
  const activa: MembresiaEmpresa | null = contexto.empresaActiva;

  // El admin de plataforma conserva el acceso completo.
  if (contexto.esAdminPlataforma) return NAV;

  if (!activa) return NAV.filter((item) => ["inicio", "config"].includes(item.key));

  // Capitán / tripulación: solo su vista (nada de precios, comisiones ni menú financiero).
  if (esTripulacion(activa.puesto)) return NAV.filter((item) => item.key === "capitan");

  const claves = new Set<string>(["inicio"]);

  if (tieneTipo(activa, "agencia")) {
    ["leads", "proposals", "clients", "reservations", "productos", "comisiones"].forEach((k) =>
      claves.add(k)
    );
  }
  if (tieneTipo(activa, "armador")) {
    ["boats", "rates", "calendar", "acuerdos", "operacion", "trabajadores", "comisiones"].forEach(
      (k) => claves.add(k)
    );
  }
  if (tieneTipo(activa, "proveedor_servicios")) {
    ["extras", "operacion"].forEach((k) => claves.add(k));
  }

  // Permisos activables por persona (v3 §3.2).
  if (!permisoActivo(activa, "ver_comisiones")) claves.delete("comisiones");
  if (!permisoActivo(activa, "crear_productos")) claves.delete("productos");
  if (!permisoActivo(activa, "asignar_trabajadores")) claves.delete("trabajadores");

  claves.add("config");

  return NAV.filter((item) => claves.has(item.key));
}

export default function DashboardShell({
  contexto,
  children,
}: {
  contexto: ContextoSesion;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [cambiandoEmpresa, setCambiandoEmpresa] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const navItems = useMemo(() => menuParaContexto(contexto), [contexto]);
  const empresaActiva = contexto.empresaActiva;

  useEffect(() => {
    const fetchNotifications = async () => {
      const { data } = await supabase
        .from("notificaciones")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(20);
      if (data) setNotifications(data);
    };

    fetchNotifications();

    const channel = supabase
      .channel('notificaciones-realtime')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notificaciones' }, (payload) => {
        setNotifications((prev) => [payload.new as Notification, ...prev]);
      })
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, [supabase]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowNotifications(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    router.push("/login");
  };

  const markAllAsRead = async () => {
    const unreadIds = notifications.filter(n => !n.is_read).map(n => n.id);
    if (unreadIds.length === 0) return;

    await supabase.from("notificaciones").update({ is_read: true }).in("id", unreadIds);
    setNotifications(notifications.map(n => ({ ...n, is_read: true })));
  };

  const handleCambiarEmpresa = async (empresaId: string) => {
    if (!empresaId || empresaId === contexto.empresaActivaId) return;
    setCambiandoEmpresa(true);
    const resultado = await cambiarEmpresaActiva(empresaId);
    setCambiandoEmpresa(false);

    if (!resultado.ok) return;
    router.push("/dashboard");
    router.refresh();
  };

  const unreadCount = notifications.filter(n => !n.is_read).length;

  return (
    <div className="flex h-screen bg-slate-900 text-white font-sans overflow-hidden selection:bg-blue-500/30">

      <Toaster theme="dark" position="bottom-right" richColors />

      {/* FONDO OSCURO PARA EL MENÚ MÓVIL */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 md:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* SIDEBAR (Menú Lateral) */}
      <aside className={`fixed md:static inset-y-0 left-0 w-64 bg-slate-950 flex flex-col border-r border-slate-800/50 shrink-0 z-50 transform transition-transform duration-300 ease-in-out ${isSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <div className="p-5 flex items-start justify-between border-b border-slate-800/50">
          <div className="flex items-start gap-3 min-w-0">
            <div className="bg-blue-600 p-2 rounded-lg text-white shrink-0">
              <Anchor size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold leading-tight tracking-tight truncate">
                {empresaActiva?.empresaNombre ?? "Boating Ibiza"}
              </h1>
              <p className="text-[10px] text-slate-500 uppercase tracking-widest font-bold truncate">
                {empresaActiva
                  ? empresaActiva.tipos.join(" · ").replace(/_/g, " ")
                  : contexto.esAdminPlataforma
                    ? "Admin plataforma"
                    : "Sin empresa activa"}
              </p>
            </div>
          </div>
          <button onClick={() => setIsSidebarOpen(false)} className="md:hidden text-slate-400 hover:text-white transition-colors">
            <X size={24} />
          </button>
        </div>

        {contexto.membresias.length > 1 && (
          <div className="px-3 pt-3">
            <label className="text-[10px] text-slate-500 uppercase tracking-widest font-bold">
              Empresa activa
            </label>
            <div className="relative mt-1">
              <select
                value={contexto.empresaActivaId ?? ""}
                onChange={(e) => void handleCambiarEmpresa(e.target.value)}
                disabled={cambiandoEmpresa}
                className="w-full appearance-none bg-slate-900 text-slate-200 text-sm px-3 py-2 pr-8 rounded-lg border border-slate-800 outline-none focus:border-blue-500 disabled:opacity-50"
              >
                {contexto.membresias.map((m) => (
                  <option key={m.empresaId} value={m.empresaId}>
                    {m.empresaNombre}
                  </option>
                ))}
              </select>
              <ChevronDown size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none" />
            </div>
          </div>
        )}

        <nav className="flex-1 px-3 mt-4 space-y-1 overflow-y-auto custom-scrollbar">
          {navItems.map((item) => {
            const isActive = pathname === item.path;
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={() => setIsSidebarOpen(false)}
                className={`relative flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all duration-200 group ${
                  isActive
                    ? "bg-blue-600/10 text-blue-400 font-semibold"
                    : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200 font-medium"
                }`}
              >
                {isActive && (
                  <motion.div layoutId="active-nav" className="absolute left-0 top-0 bottom-0 w-1 bg-blue-500 rounded-r-full" />
                )}
                <Icon size={18} className={`transition-colors ${isActive ? "text-blue-500" : "text-slate-500 group-hover:text-slate-300"}`} />
                <span className="text-sm">{item.name}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/50 space-y-2">
          <p className="text-[10px] text-slate-500 px-1 truncate">{contexto.nombre}</p>
          <button onClick={handleLogout} className="flex items-center gap-3 w-full px-3 py-2.5 text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-xl transition-all duration-200 font-medium">
            <LogOut size={18} />
            <span className="text-sm">Cerrar Sesión</span>
          </button>
        </div>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <main className="flex-1 flex flex-col overflow-hidden relative w-full bg-[#0B1120]">
        <header className="h-16 bg-[#0B1120]/80 backdrop-blur-md border-b border-slate-800/50 flex items-center justify-between px-4 md:px-8 shrink-0 relative z-50">

          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="md:hidden text-slate-300 hover:text-white p-2 rounded-lg hover:bg-slate-800 transition-colors"
            >
              <Menu size={24} />
            </button>
            <h2 className="text-base md:text-lg font-semibold text-slate-200 hidden sm:block tracking-tight truncate">
              {empresaActiva?.empresaNombre ?? "Panel de Control"}
            </h2>

            {/* Selector compacto en móvil (el sidebar queda oculto) */}
            {contexto.membresias.length > 1 && (
              <select
                value={contexto.empresaActivaId ?? ""}
                onChange={(e) => void handleCambiarEmpresa(e.target.value)}
                disabled={cambiandoEmpresa}
                aria-label="Empresa activa"
                className="md:hidden bg-slate-800 text-slate-200 text-xs px-2 py-1.5 rounded-lg border border-slate-700 outline-none max-w-[9rem]"
              >
                {contexto.membresias.map((m) => (
                  <option key={m.empresaId} value={m.empresaId}>
                    {m.empresaNombre}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex items-center gap-3 md:gap-4">
            {/* CAMPANA DE NOTIFICACIONES */}
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative p-2 text-slate-400 hover:text-white transition-colors rounded-full hover:bg-slate-800 focus:outline-none"
              >
                <Bell size={20} />
                {unreadCount > 0 && (
                  <span className="absolute top-1.5 right-2 inline-flex items-center justify-center px-2 py-0.5 text-[10px] font-bold leading-none text-white bg-red-500 rounded-full border-2 border-[#0B1120]">
                    {unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {showNotifications && (
                  <motion.div
                    initial={{ opacity: 0, y: 10, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10, scale: 0.95 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-[calc(100vw-2rem)] sm:w-80 bg-slate-800 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
                  >
                    <div className="p-4 border-b border-slate-700 flex justify-between items-center bg-slate-900/80">
                      <h3 className="font-bold text-white text-sm">Notificaciones</h3>
                      {unreadCount > 0 && (
                        <button onClick={markAllAsRead} className="text-xs text-blue-400 hover:text-blue-300 font-medium transition-colors">
                          Marcar leídas
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 overflow-y-auto custom-scrollbar">
                      {notifications.length === 0 ? (
                        <p className="p-6 text-center text-sm text-slate-500">No tienes notificaciones.</p>
                      ) : (
                        notifications.map((n) => (
                          <div key={n.id} className={`p-4 border-b border-slate-700/50 text-sm transition-colors ${!n.is_read ? 'bg-blue-500/5 hover:bg-blue-500/10' : 'bg-transparent hover:bg-slate-700/30 opacity-70'}`}>
                            <p className="text-slate-200 leading-snug">{n.content}</p>
                            <p className="text-[10px] text-slate-500 mt-1.5 font-medium">
                              {n.created_at && new Date(n.created_at).toLocaleString()}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center font-bold text-sm shadow-lg shadow-blue-500/20 border border-white/10 uppercase">
              {contexto.nombre.trim().charAt(0) || "U"}
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 md:p-8 relative custom-scrollbar">
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="h-full"
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={pathname}
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -15 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="h-full"
              >
                {children}
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </div>
      </main>

      <TutorialModal />
    </div>
  );
}

