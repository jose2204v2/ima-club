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
 * Shell del dashboard (v3 §3.1–§3.3).
 * Selector de empresa activa + menú dinámico por `tipos[]`, `puesto` y `permisos`.
 * Paleta mediterránea: azul marino, turquesa de Ibiza y detalles champán.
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

  if (!permisoActivo(activa, "ver_comisiones")) claves.delete("comisiones");
  if (!permisoActivo(activa, "crear_productos")) claves.delete("productos");
  if (!permisoActivo(activa, "asignar_trabajadores")) claves.delete("trabajadores");

  claves.add("config");

  return NAV.filter((item) => claves.has(item.key));
}

/** Etiqueta legible del tipo de cuenta. */
function etiquetaTipos(membresia: MembresiaEmpresa | null): string {
  if (!membresia) return "Sin empresa activa";
  const etiquetas: Record<string, string> = {
    agencia: "Agencia",
    armador: "Armador",
    proveedor_servicios: "Proveedor",
  };
  return membresia.tipos.map((tipo) => etiquetas[tipo] ?? tipo).join(" · ") || "Empresa";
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
      .channel("notificaciones-realtime")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "notificaciones" },
        (payload) => {
          setNotifications((prev) => [payload.new as Notification, ...prev]);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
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
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    await supabase.from("notificaciones").update({ is_read: true }).in("id", unreadIds);
    setNotifications(notifications.map((n) => ({ ...n, is_read: true })));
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

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="flex h-screen overflow-hidden text-slate-100">
      <Toaster theme="dark" position="bottom-right" richColors />

      {/* Fondo del menú móvil */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-40 bg-ibiza-ink/70 backdrop-blur-sm md:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* SIDEBAR */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col border-r border-white/5 bg-ibiza-ink/95 backdrop-blur-xl transition-transform duration-300 ease-out md:static md:translate-x-0 ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-start justify-between gap-2 border-b border-white/5 p-5">
          <div className="flex min-w-0 items-start gap-3">
            <div className="shrink-0 rounded-xl bg-gradient-to-br from-ibiza-sea to-ibiza-turquoise p-2 text-white shadow-[0_10px_25px_-12px_rgba(14,165,233,0.9)]">
              <Anchor size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-base font-bold leading-tight tracking-tight text-white">
                Boating Ibiza
              </h1>
              <p className="mt-0.5 truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-ibiza-gold/80">
                {empresaActiva?.empresaNombre ?? (contexto.esAdminPlataforma ? "Admin plataforma" : "Sin empresa activa")}
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsSidebarOpen(false)}
            className="text-slate-400 transition-colors hover:text-white md:hidden"
            aria-label="Cerrar menú"
          >
            <X size={22} />
          </button>
        </div>

        {/* Selector de empresa activa */}
        <div className="px-3 pt-3">
          <label className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Empresa activa
          </label>
          <div className="relative mt-1.5">
            <select
              value={contexto.empresaActivaId ?? ""}
              onChange={(e) => void handleCambiarEmpresa(e.target.value)}
              disabled={cambiandoEmpresa || contexto.membresias.length <= 1}
              aria-label="Empresa activa"
              className="w-full appearance-none rounded-xl border border-white/10 bg-ibiza-navy/70 px-3 py-2 pr-8 text-sm text-slate-100 outline-none transition-colors hover:border-ibiza-turquoise/40 focus:border-ibiza-turquoise disabled:cursor-not-allowed disabled:opacity-80"
            >
              {contexto.membresias.length === 0 && <option value="">Sin membresías</option>}
              {contexto.membresias.map((m) => (
                <option key={m.empresaId} value={m.empresaId}>
                  {m.empresaNombre}
                </option>
              ))}
            </select>
            <ChevronDown
              size={14}
              className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500"
            />
          </div>
          <p className="mt-1.5 text-[10px] font-medium uppercase tracking-wider text-ibiza-turquoise/70">
            {etiquetaTipos(empresaActiva)}
            {empresaActiva?.puesto ? ` · ${empresaActiva.puesto}` : ""}
          </p>
        </div>

        <nav className="custom-scrollbar mt-4 flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {navItems.map((item, index) => {
            const isActive = pathname === item.path;
            const Icon = item.icon;
            return (
              <Link
                key={item.path}
                href={item.path}
                onClick={() => setIsSidebarOpen(false)}
                style={{ animationDelay: `${index * 30}ms` }}
                className={`fade-in-up group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all duration-200 ${
                  isActive
                    ? "bg-ibiza-turquoise/15 font-semibold text-white"
                    : "font-medium text-slate-400 hover:bg-white/5 hover:text-slate-100"
                }`}
              >
                {isActive && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-gradient-to-b from-ibiza-turquoise to-ibiza-gold"
                  />
                )}
                <Icon
                  size={18}
                  className={`transition-colors ${
                    isActive ? "text-ibiza-turquoise" : "text-slate-500 group-hover:text-ibiza-aqua"
                  }`}
                />
                <span className="truncate">{item.name}</span>
              </Link>
            );
          })}
        </nav>

        <div className="space-y-2 border-t border-white/5 p-4">
          <p className="truncate px-1 text-[11px] text-slate-500">{contexto.nombre}</p>
          <button
            onClick={handleLogout}
            className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 font-medium text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
          >
            <LogOut size={18} />
            <span className="text-sm">Cerrar sesión</span>
          </button>
        </div>
      </aside>

      {/* CONTENIDO PRINCIPAL */}
      <main className="relative flex w-full flex-1 flex-col overflow-hidden">
        <header className="relative z-40 flex h-16 shrink-0 items-center justify-between border-b border-white/5 bg-ibiza-navy/70 px-4 backdrop-blur-xl md:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="rounded-lg p-2 text-slate-300 transition-colors hover:bg-white/5 hover:text-white md:hidden"
              aria-label="Abrir menú"
            >
              <Menu size={22} />
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-white md:text-base">
                {empresaActiva?.empresaNombre ?? "Panel de control"}
              </h2>
              <p className="truncate text-[10px] uppercase tracking-[0.16em] text-ibiza-gold/70">
                {etiquetaTipos(empresaActiva)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            <div className="relative" ref={dropdownRef}>
              <button
                onClick={() => setShowNotifications(!showNotifications)}
                className="relative rounded-full p-2 text-slate-400 transition-colors hover:bg-white/5 hover:text-white"
                aria-label="Notificaciones"
              >
                <Bell size={19} />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 inline-flex items-center justify-center rounded-full border-2 border-ibiza-navy bg-ibiza-turquoise px-1.5 py-0.5 text-[10px] font-bold leading-none text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {showNotifications && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.97 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 8, scale: 0.97 }}
                    transition={{ duration: 0.16 }}
                    className="surface absolute right-0 mt-2 w-[calc(100vw-2rem)] overflow-hidden p-0 shadow-2xl sm:w-80"
                  >
                    <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                      <h3 className="text-sm font-semibold text-white">Notificaciones</h3>
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllAsRead}
                          className="text-xs font-medium text-ibiza-aqua transition-colors hover:text-white"
                        >
                          Marcar leídas
                        </button>
                      )}
                    </div>
                    <div className="custom-scrollbar max-h-80 overflow-y-auto">
                      {notifications.length === 0 ? (
                        <p className="p-6 text-center text-sm text-slate-500">
                          No tienes notificaciones.
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`border-b border-white/5 px-4 py-3 text-sm transition-colors ${
                              !n.is_read
                                ? "bg-ibiza-turquoise/5 hover:bg-ibiza-turquoise/10"
                                : "opacity-70 hover:bg-white/5"
                            }`}
                          >
                            <p className="leading-snug text-slate-200">{n.content}</p>
                            <p className="mt-1 text-[10px] font-medium text-slate-500">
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

            <div className="flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-gradient-to-tr from-ibiza-sea to-ibiza-turquoise text-sm font-bold uppercase text-white shadow-[0_8px_20px_-10px_rgba(14,165,233,0.9)]">
              {contexto.nombre.trim().charAt(0) || "U"}
            </div>
          </div>
        </header>

        <div className="custom-scrollbar relative flex-1 overflow-y-auto p-4 md:p-8">
          <AnimatePresence mode="wait">
            <motion.div
              key={pathname}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22, ease: "easeOut" }}
              className="h-full"
            >
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </main>

      <TutorialModal />
    </div>
  );
}