"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Anchor,
  ArrowRight,
  Building2,
  CalendarCheck,
  CheckSquare,
  CircleDollarSign,
  FileText,
  Gift,
  HelpCircle,
  LayoutDashboard,
  Ship,
  Target,
  UserCog,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { esTripulacion, type ContextoSesion } from "@/utils/sesion";

/**
 * Guía interactiva por rol (Fase 4).
 *
 * Detecta el rol activo (`admin`, `agencia`, `armador`, `capitan`,
 * `proveedor_servicios`) y muestra un recorrido paso a paso con enlaces directos
 * a cada pantalla del flujo. Se abre sola la primera vez de cada rol y se puede
 * reabrir con el botón de ayuda flotante.
 */

type RolGuia = "admin" | "agencia" | "armador" | "capitan" | "proveedor_servicios";

type Paso = {
  titulo: string;
  descripcion: string;
  icono: LucideIcon;
  href: string;
  enlace: string;
};

const PASOS: Record<RolGuia, Paso[]> = {
  admin: [
    {
      titulo: "Panel de administración",
      descripcion:
        "Desde Administración das de alta empresas, usuarios, acuerdos entre armadores y agencias, y los parámetros globales (tasa de reserva y % de extras) sin tocar SQL.",
      icono: Building2,
      href: "/dashboard/admin",
      enlace: "Abrir Administración",
    },
    {
      titulo: "Empresas y Stripe Connect",
      descripcion:
        "Crea agencias, armadores, proveedores o empresas mixtas. Cada empresa conecta su propia cuenta de Stripe desde Configuración para poder cobrar.",
      icono: Anchor,
      href: "/dashboard/config",
      enlace: "Ir a Configuración",
    },
    {
      titulo: "Usuarios y accesos",
      descripcion:
        "Invita a coordinadores, capitanes o comerciales y asígnales puesto y permisos. Un mismo usuario puede pertenecer a varias empresas.",
      icono: Users,
      href: "/dashboard/admin",
      enlace: "Gestionar usuarios",
    },
    {
      titulo: "Operación y comisiones",
      descripcion:
        "Revisa la operación diaria, las comisiones pendientes de liquidar y los parámetros con los que se calcula cada cobro.",
      icono: CircleDollarSign,
      href: "/dashboard/comisiones",
      enlace: "Ver comisiones",
    },
  ],
  agencia: [
    {
      titulo: "Bienvenido a Boating Ibiza",
      descripcion:
        "Tu panel reúne leads, propuestas, reservas y comisiones de la agencia activa. Cambia de empresa con el selector del menú si perteneces a varias.",
      icono: LayoutDashboard,
      href: "/dashboard",
      enlace: "Ir al inicio",
    },
    {
      titulo: "Leads y agente IA",
      descripcion:
        "Registra a los interesados en Leads (CRM) y usa el botón de auto-propuesta para que la IA asigne barco, cree la propuesta y redacte el mensaje.",
      icono: Target,
      href: "/dashboard/leads",
      enlace: "Abrir Leads",
    },
    {
      titulo: "Propuestas y portal del cliente",
      descripcion:
        "Crea la propuesta y envía el enlace del portal: el cliente ve el desglose con la tasa de plataforma y paga con tarjeta en una sola pantalla.",
      icono: FileText,
      href: "/dashboard/proposals",
      enlace: "Ver propuestas",
    },
    {
      titulo: "Reservas y comisiones",
      descripcion:
        "La reserva nace confirmada cuando el pago se completa. Liquida las comisiones con el armador en dos pasos.",
      icono: CheckSquare,
      href: "/dashboard/reservations",
      enlace: "Ver reservas",
    },
    {
      titulo: "Productos propios",
      descripcion:
        "Añade villas, packs y servicios de la agencia para combinarlos con el barco en la misma propuesta.",
      icono: Gift,
      href: "/dashboard/productos",
      enlace: "Mis productos",
    },
  ],
  armador: [
    {
      titulo: "Tu flota, en un vistazo",
      descripcion:
        "El panel del armador muestra barcos activos, reservas de tu flota, salidas de hoy y comisiones a liquidar.",
      icono: LayoutDashboard,
      href: "/dashboard",
      enlace: "Ir al inicio",
    },
    {
      titulo: "Flota y tarifas",
      descripcion:
        "Da de alta barcos, define tarifas por temporada y duración, y publica las franjas horarias reales de cada puerto.",
      icono: Ship,
      href: "/dashboard/boats",
      enlace: "Gestionar flota",
    },
    {
      titulo: "Calendario y TBC",
      descripcion:
        "El TBC bloquea la franja mientras la propuesta está viva. Puedes liberarlo a mano o esperar a que expire automáticamente.",
      icono: CalendarCheck,
      href: "/dashboard/calendar",
      enlace: "Abrir calendario",
    },
    {
      titulo: "Operación del día",
      descripcion:
        "Asigna tripulación sin solapes, haz el check-in con QR y cobra el saldo pendiente en efectivo o TPV.",
      icono: CheckSquare,
      href: "/dashboard/operacion",
      enlace: "Operación diaria",
    },
    {
      titulo: "Trabajadores y acuerdos",
      descripcion:
        "Gestiona documentación con caducidad, días libres y las condiciones de cada agencia con la que trabajas.",
      icono: UserCog,
      href: "/dashboard/trabajadores",
      enlace: "Trabajadores",
    },
  ],
  capitan: [
    {
      titulo: "Tu vista de capitán",
      descripcion:
        "Solo ves tus salidas asignadas, el pendiente de cobro del cliente, el check-in con QR y tu propina privada.",
      icono: Anchor,
      href: "/dashboard/capitan",
      enlace: "Abrir mi vista",
    },
    {
      titulo: "Check-in y contrato",
      descripcion:
        "Al embarcar, registra los pasajeros y la firma del contrato. La reserva pasa a EN CURSO.",
      icono: CheckSquare,
      href: "/dashboard/capitan",
      enlace: "Hacer check-in",
    },
    {
      titulo: "Cobro del saldo",
      descripcion:
        "Registra el saldo pendiente en efectivo o TPV desde la propia salida. Nunca verás precios, comisiones ni márgenes.",
      icono: CircleDollarSign,
      href: "/dashboard/capitan",
      enlace: "Ver salidas",
    },
    {
      titulo: "Propinas con QR",
      descripcion:
        "Configura tu método de cobro para que el cliente pueda dejarte propina escaneando tu QR. Solo tú la ves.",
      icono: Gift,
      href: "/dashboard/capitan",
      enlace: "Mi propina",
    },
  ],
  proveedor_servicios: [
    {
      titulo: "Tus extras y servicios",
      descripcion:
        "Publica los extras de tu empresa (transporte, catering, material…) con su precio y comisión de plataforma.",
      icono: Gift,
      href: "/dashboard/extras",
      enlace: "Mis extras",
    },
    {
      titulo: "Servicios asignados",
      descripcion:
        "Consulta las salidas y reservas donde participas y coordina la entrega con el armador o la agencia.",
      icono: CheckSquare,
      href: "/dashboard/operacion",
      enlace: "Ver operación",
    },
    {
      titulo: "Configuración de empresa",
      descripcion:
        "Completa tus datos fiscales, branding y contactos para que aparezcan en las confirmaciones al cliente.",
      icono: Building2,
      href: "/dashboard/config",
      enlace: "Configuración",
    },
  ],
};

const ETIQUETA_ROL: Record<RolGuia, string> = {
  admin: "Administrador de plataforma",
  agencia: "Agencia",
  armador: "Armador",
  capitan: "Capitán / tripulación",
  proveedor_servicios: "Proveedor de servicios",
};

/** Rol de la guía a partir del contexto de sesión. */
export function rolDeContexto(contexto?: ContextoSesion | null): RolGuia {
  if (!contexto) return "agencia";
  if (contexto.esAdminPlataforma) return "admin";

  const empresa = contexto.empresaActiva;
  if (empresa && (esTripulacion(empresa.puesto) || contexto.rol === "capitan")) return "capitan";
  if (empresa?.tipos.includes("agencia")) return "agencia";
  if (empresa?.tipos.includes("armador")) return "armador";
  if (empresa?.tipos.includes("proveedor_servicios")) return "proveedor_servicios";
  return "agencia";
}

export default function TutorialModal({ contexto }: { contexto?: ContextoSesion | null }) {
  const rol = useMemo(() => rolDeContexto(contexto), [contexto]);
  const pasos = PASOS[rol];
  const claveVisto = `ima_tutorial_seen:${rol}`;

  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState(0);

  // Primera visita de este rol: se abre solo una vez.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.localStorage.getItem(claveVisto)) return;

    const temporizador = setTimeout(() => setAbierto(true), 1200);
    return () => clearTimeout(temporizador);
  }, [claveVisto]);

  useEffect(() => {
    setPaso(0);
  }, [rol]);

  const cerrar = () => {
    if (typeof window !== "undefined") window.localStorage.setItem(claveVisto, "true");
    setAbierto(false);
  };

  const actual = pasos[paso] ?? pasos[0];
  const Icono = actual.icono;
  const esUltimo = paso === pasos.length - 1;

  return (
    <>
      {/* Botón flotante para reabrir la guía del rol activo */}
      <button
        type="button"
        onClick={() => {
          setPaso(0);
          setAbierto(true);
        }}
        aria-label="Abrir guía rápida"
        title="Guía rápida"
        className="fixed bottom-5 left-4 z-30 inline-flex h-11 w-11 items-center justify-center rounded-full border border-slate-900/10 bg-white text-lux-sea shadow-[var(--shadow-card)] transition-transform hover:-translate-y-0.5 hover:shadow-[var(--shadow-lift)] md:left-6"
      >
        <HelpCircle size={20} />
      </button>

      {abierto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Guía de ${ETIQUETA_ROL[rol]}`}
          className="fixed inset-0 z-[100] flex items-center justify-center bg-lux-navy/45 p-4 backdrop-blur-sm"
        >
          <div className="card-luxury animate-scale-in relative w-full max-w-lg overflow-hidden">
            <div className="flex gap-1 bg-slate-50 p-4">
              {pasos.map((_, indice) => (
                <div
                  key={indice}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    indice <= paso
                      ? "bg-gradient-to-r from-lux-turquoise to-lux-champagne"
                      : "bg-slate-200"
                  }`}
                />
              ))}
            </div>

            <button
              type="button"
              onClick={cerrar}
              aria-label="Cerrar guía"
              className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
            >
              <X size={18} />
            </button>

            <div className="flex flex-col items-center px-6 py-8 text-center">
              <div className="mb-4 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20">
                <Icono size={26} />
              </div>
              <p className="lux-eyebrow">
                {ETIQUETA_ROL[rol]} · Paso {paso + 1} de {pasos.length}
              </p>
              <h2 className="mt-2 font-display text-2xl font-semibold tracking-tight text-lux-ink">
                {actual.titulo}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{actual.descripcion}</p>

              <Link
                href={actual.href}
                onClick={cerrar}
                className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5"
              >
                {actual.enlace} <ArrowRight size={16} />
              </Link>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-slate-900/8 bg-slate-50 p-4">
              <button
                type="button"
                onClick={cerrar}
                className="text-xs font-medium text-slate-500 transition-colors hover:text-lux-ink"
              >
                Saltar guía
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPaso((previo) => Math.max(previo - 1, 0))}
                  disabled={paso === 0}
                  className="min-h-11 rounded-xl border border-slate-900/10 bg-white px-3 text-sm font-medium text-slate-600 transition-colors hover:border-lux-sea/30 disabled:opacity-40"
                >
                  Anterior
                </button>
                <button
                  type="button"
                  onClick={() => (esUltimo ? cerrar() : setPaso((previo) => previo + 1))}
                  className="min-h-11 rounded-xl bg-lux-navy px-4 text-sm font-semibold text-white transition-colors hover:bg-lux-navy-soft"
                >
                  {esUltimo ? "Empezar" : "Siguiente"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
