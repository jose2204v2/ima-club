"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import {
  Anchor,
  ArrowLeft,
  ArrowRight,
  BarChart3,
  Bell,
  Building2,
  CalendarCheck,
  Check,
  CheckSquare,
  CircleDollarSign,
  Gift,
  ImagePlus,
  MessageCircle,
  Percent,
  Settings,
  Target,
  UserCog,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { esTripulacion, type ContextoSesion } from "@/utils/sesion";
import { desplazarVerticalSuave } from "@/utils/scroll-seguro";
import { useIdioma } from "./components/IdiomaProvider";

/**
 * Tour interactivo guiado con *spotlight* (Fase 4, experiencia de usuario).
 *
 * Cada paso apunta a un elemento real del DOM marcado con `data-tour` en
 * `DashboardShell` (selector de empresa, enlaces de navegación del rol activo,
 * botón de notificaciones, avatar…). Al avanzar:
 *   1. se hace scroll suave hasta el elemento,
 *   2. se dibuja un recuadro de enfoque turquesa → champán con el resto de la
 *      pantalla atenuada,
 *   3. se coloca una tarjeta flotante con la explicación y los botones
 *      *Anterior*, *Siguiente* y *Entendido* (en el último paso).
 *
 * Los pasos se adaptan al rol activo (`admin`, `agencia`, `armador`,
 * `capitan`, `proveedor_servicios`).
 */

type RolGuia = "admin" | "agencia" | "armador" | "capitan" | "proveedor_servicios";

type Paso = {
  /** Valor de `data-tour` del elemento real a enfocar. */
  objetivo: string;
  titulo: string;
  descripcion: string;
  icono: LucideIcon;
};

const PASOS: Record<RolGuia, Paso[]> = {
  admin: [
    {
      objetivo: "empresa",
      titulo: "Empresa activa",
      descripcion:
        "Cambia de empresa cuando perteneces a varias. Todo el panel (menú, datos y permisos) se adapta a la empresa seleccionada.",
      icono: Building2,
    },
    {
      objetivo: "nav-admin",
      titulo: "Administración de plataforma",
      descripcion:
        "Da de alta empresas, usuarios y acuerdos, y ajusta la tasa de reserva (fija o en %) sin tocar SQL.",
      icono: Building2,
    },
    {
      objetivo: "nav-operacion",
      titulo: "Operación y automatizaciones",
      descripcion:
        "Revisa las salidas del día, las alertas ARM y las incidencias enrutadas a agencia y armador.",
      icono: CheckSquare,
    },
    {
      objetivo: "nav-comisiones",
      titulo: "Comisiones y abonos parciales",
      descripcion: "Controla las comisiones pendientes y registra abonos parciales: el estado pasa a «Parcial» hasta liquidar el total, con su historial de movimientos.",
      icono: CircleDollarSign,
    },
    {
      objetivo: "nav-config",
      titulo: "Perfil y parámetros",
      descripcion:
        "Sube tu foto de perfil profesional y ajusta Stripe, políticas de cancelación y franjas horarias desde Configuración.",
      icono: Settings,
    },
    {
      objetivo: "notificaciones",
      titulo: "Notificaciones",
      descripcion:
        "Aquí llegan los avisos de TBC, incidencias, documentación y nuevos leads en tiempo real.",
      icono: Bell,
    },
  ],
  agencia: [
    {
      objetivo: "empresa",
      titulo: "Empresa activa",
      descripcion:
        "Si trabajas con varias agencias, cambia aquí. El menú y los datos cambian al instante.",
      icono: Building2,
    },
    {
      objetivo: "nav-leads",
      titulo: "Leads con proveniencia y referido",
      descripcion:
        "Cada solicitud llega con «¿cómo nos conociste?» (y su detalle si eligen «Otro») y con quién te refiere. Al registrarse se envía sola la bienvenida por email y por WhatsApp.",
      icono: Target,
    },
    {
      objetivo: "nav-proposals",
      titulo: "Propuestas con tu galería",
      descripcion:
        "Personaliza la presentación de cada barco con tus fotos y su ficha técnica en PDF, crea la propuesta con el desglose real y envía el portal al cliente.",
      icono: ImagePlus,
    },
    {
      objetivo: "nav-reservations",
      titulo: "Reservas con vista Lista y Calendario",
      descripcion:
        "Alterna entre la lista y el itinerario (Día, Semana o Mes) con filtros Todas/Pendientes/Completadas, y consulta el historial unificado de movimientos.",
      icono: CheckSquare,
    },
    {
      objetivo: "nav-productos",
      titulo: "Productos propios",
      descripcion:
        "Añade villas, packs y servicios de la agencia para combinarlos con el barco en la misma propuesta.",
      icono: Gift,
    },
    {
      objetivo: "contenido",
      titulo: "Analíticas de proveniencia",
      descripcion:
        "En Reportes ves qué canal trae más clientes, cuántos leads acaban en reserva, el desglose de «Otro» y el ranking de quién te refiere más reservas.",
      icono: BarChart3,
    },
    {
      objetivo: "nav-config",
      titulo: "Perfil, WhatsApp y Meta",
      descripcion:
        "Sube tu foto de asesor, define tu WhatsApp Directo y conecta Meta WhatsApp Cloud API para automatizar el saludo al lead.",
      icono: MessageCircle,
    },
    {
      objetivo: "notificaciones",
      titulo: "Notificaciones",
      descripcion:
        "Los avisos de TBC expirado, pagos confirmados, nuevos leads e incidencias aparecen aquí al momento.",
      icono: Bell,
    },
  ],
  armador: [
    {
      objetivo: "empresa",
      titulo: "Empresa activa",
      descripcion:
        "Cambia de empresa si gestionas varias. El panel se adapta a la flota y los permisos de cada una.",
      icono: Building2,
    },
    {
      objetivo: "nav-boats",
      titulo: "Flota, galería y ficha PDF",
      descripcion:
        "Da de alta tus barcos y abre «Fotos y experiencias»: arrastra varias fotos a la vez, marca la portada principal, crea las experiencias y sube la ficha técnica en PDF que la agencia ofrece al cliente.",
      icono: ImagePlus,
    },
    {
      objetivo: "nav-rates",
      titulo: "Tarifas y franjas",
      descripcion:
        "Define precios por temporada y duración, y publica las franjas horarias reales de cada puerto.",
      icono: CalendarCheck,
    },
    {
      objetivo: "nav-calendar",
      titulo: "Calendario y TBC",
      descripcion:
        "El TBC bloquea la franja mientras la propuesta está viva. Puedes liberarlo a mano o dejar que expire.",
      icono: CalendarCheck,
    },
    {
      objetivo: "nav-operacion",
      titulo: "Operación diaria",
      descripcion:
        "Salidas del día con tripulación, check-in y saldo pendiente. También con vista Calendario Día/Semana/Mes.",
      icono: CheckSquare,
    },
    {
      objetivo: "nav-comisiones",
      titulo: "Comisiones con abonos parciales",
      descripcion:
        "Cada armador tiene su cuenta por mes. Registra pagos totales o abonos parciales con fecha y referencia; la barra muestra pagado/pendiente y el historial recoge cada movimiento.",
      icono: Percent,
    },
    {
      objetivo: "nav-config",
      titulo: "Enganche, foto y perfil",
      descripcion:
        "En «Condiciones de Reserva y Enganche» defines el % de depósito y los minutos de TBC sin tocar código; en «Mi Perfil y Foto» subes tu foto profesional.",
      icono: Settings,
    },
    {
      objetivo: "notificaciones",
      titulo: "Notificaciones",
      descripcion:
        "Avisos de salidas sin capitán, documentación caducada, TBC e incidencias de la flota.",
      icono: Bell,
    },
  ],
  capitan: [
    {
      objetivo: "nav-capitan",
      titulo: "Tu vista de capitán",
      descripcion:
        "Aquí solo ves tus salidas asignadas en vistas Día, Semana y Mes: check-in con QR, pendiente de cobro y tu propina privada. Nunca precios ni comisiones.",
      icono: Anchor,
    },
    {
      objetivo: "empresa",
      titulo: "Empresa activa",
      descripcion:
        "Indica la empresa con la que trabajas hoy si colaboras con varias. Tus salidas se filtran por ella.",
      icono: Building2,
    },
    {
      objetivo: "notificaciones",
      titulo: "Notificaciones",
      descripcion:
        "Recibirás un aviso cuando te asignen una salida o cambie el estado de una reserva.",
      icono: Bell,
    },
    {
      objetivo: "perfil",
      titulo: "Tu cuenta",
      descripcion:
        "Desde aquí cierras sesión. La guía se puede reabrir en cualquier momento con el botón de ayuda.",
      icono: UserCog,
    },
  ],
  proveedor_servicios: [
    {
      objetivo: "empresa",
      titulo: "Empresa activa",
      descripcion:
        "Cambia de empresa si prestas servicios para varias. El menú se ajusta a la empresa seleccionada.",
      icono: Building2,
    },
    {
      objetivo: "nav-extras",
      titulo: "Mis extras y servicios",
      descripcion:
        "Publica tus extras (transporte, catering, material…) con su precio y su comisión de plataforma.",
      icono: Gift,
    },
    {
      objetivo: "nav-operacion",
      titulo: "Servicios asignados",
      descripcion:
        "Consulta las salidas donde participas y coordina la entrega con el armador o la agencia.",
      icono: CheckSquare,
    },
    {
      objetivo: "notificaciones",
      titulo: "Notificaciones",
      descripcion:
        "Aquí llegan las asignaciones y los cambios de las salidas en las que participas.",
      icono: Bell,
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

const ANCHO_TARJETA = 352;
const ALTO_TARJETA = 246;
const MARGEN = 12;

type Caja = { top: number; left: number; width: number; height: number; bottom: number; right: number };

/** Convierte un `DOMRect` en la caja redondeada que usa el spotlight. */
function aCaja(rect: DOMRect): Caja {
  return {
    top: Math.round(rect.top),
    left: Math.round(rect.left),
    width: Math.round(rect.width),
    height: Math.round(rect.height),
    bottom: Math.round(rect.bottom),
    right: Math.round(rect.right),
  };
}

/** Elemento enfocable: existe, mide más de 4x4 y está dentro del viewport. */
function esEnfocable(elemento: HTMLElement | null): elemento is HTMLElement {
  if (!elemento) return false;
  const rect = elemento.getBoundingClientRect();
  const estilo = window.getComputedStyle(elemento);
  return (
    rect.width > 4 &&
    rect.height > 4 &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight &&
    estilo.visibility !== "hidden" &&
    estilo.display !== "none"
  );
}

export default function TutorialModal({
  contexto,
  solicitudApertura = 0,
}: {
  contexto?: ContextoSesion | null;
  /** Contador que incrementa el botón «Guía interactiva» del shell (Fase 5 fix). */
  solicitudApertura?: number;
}) {
  const { t } = useIdioma();
  const rol = useMemo(() => rolDeContexto(contexto), [contexto]);
  const pasos = PASOS[rol];
  const claveVisto = `ima_tutorial_seen:${rol}`;

  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState(0);
  const [caja, setCaja] = useState<Caja | null>(null);
  // Hueco alternativo del botón ☰ cuando el objetivo del paso está en el sidebar
  // plegado (móvil): el tour bloquea todo menos ese botón.
  const [cajaMenu, setCajaMenu] = useState<Caja | null>(null);
  const [sinObjetivo, setSinObjetivo] = useState(false);

  // Primera visita de este rol: el tour se abre solo una vez.
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.localStorage.getItem(claveVisto)) return;

    const temporizador = window.setTimeout(() => setAbierto(true), 1200);
    return () => window.clearTimeout(temporizador);
  }, [claveVisto]);

  // El botón «Guía interactiva» de la cabecera abre el tour SIEMPRE, sin mirar
  // `localStorage`: cada incremento del contador cuenta como una petición.
  const ultimaSolicitud = useRef(solicitudApertura);
  useEffect(() => {
    if (solicitudApertura === ultimaSolicitud.current) return;
    ultimaSolicitud.current = solicitudApertura;
    setPaso(0);
    setCaja(null);
    setCajaMenu(null);
    setAbierto(true);
  }, [solicitudApertura]);

  // Al cambiar de rol se reinicia el paso: patrón recomendado por React
  // (guardar la prop anterior durante el render, sin efecto).
  const [rolPrevio, setRolPrevio] = useState(rol);
  if (rol !== rolPrevio) {
    setRolPrevio(rol);
    setPaso(0);
  }

  const actual = pasos[Math.min(paso, pasos.length - 1)];
  const esUltimo = paso >= pasos.length - 1;

  /**
   * Mide el elemento real del paso y decide si se puede enfocar.
   *
   * Si no existe, mide 0x0, está oculto o queda fuera de la ventana (sidebar
   * plegado en móvil), devuelve `caja = null` para que la tarjeta se muestre
   * **centrada** con su explicación: el tour nunca se queda en blanco.
   */
  const medir = useCallback(() => {
    if (typeof window === "undefined") return;

    const elemento = document.querySelector<HTMLElement>(`[data-tour="${actual.objetivo}"]`);

    if (!esEnfocable(elemento)) {
      // El objetivo del paso no es enfocable (móvil con el sidebar plegado, otra
      // ruta…). Se muestra la tarjeta centrada y, si existe el botón ☰, ese es el
      // único hueco interactivo para poder abrir el menú.
      setCaja(null);
      setSinObjetivo(true);

      const botonMenu = document.querySelector<HTMLElement>('[data-tour="menu-movil"]');
      setCajaMenu(esEnfocable(botonMenu) ? aCaja(botonMenu.getBoundingClientRect()) : null);
      return;
    }

    setSinObjetivo(false);
    setCajaMenu(null);

    const siguiente = aCaja(elemento.getBoundingClientRect());

    // Solo se actualiza el estado si el recuadro se ha movido (evita re-renders
    // continuos del refresco periódico).
    setCaja((previo) =>
      previo &&
      previo.top === siguiente.top &&
      previo.left === siguiente.left &&
      previo.width === siguiente.width &&
      previo.height === siguiente.height
        ? previo
        : siguiente
    );
  }, [actual.objetivo]);

  // Al abrir o cambiar de paso: scroll suave + medición (con reintentos por si el
  // layout o el sidebar tardan en estar listos).
  useEffect(() => {
    if (!abierto) return;

    const elemento = document.querySelector<HTMLElement>(`[data-tour="${actual.objetivo}"]`);
    // Solo scroll vertical (contenedor de contenido o window): jamás el
    // scroll nativo con alineación inline, que desplazaría ancestros `overflow-x-auto`.
    if (elemento) desplazarVerticalSuave(elemento);

    // La primera medición va en un temporizador (callback): nunca como
    // setState síncrono dentro del cuerpo del efecto.
    const temporizadores = [0, 120, 340, 700, 1200].map((retraso) =>
      window.setTimeout(medir, retraso)
    );

    return () => temporizadores.forEach((temporizador) => window.clearTimeout(temporizador));
  }, [abierto, actual.objetivo, medir]);

  // Mantiene el recuadro pegado al elemento al redimensionar o hacer scroll.
  useEffect(() => {
    if (!abierto) return;

    const alCambiar = () => medir();
    window.addEventListener("resize", alCambiar);
    window.addEventListener("scroll", alCambiar, true);
    return () => {
      window.removeEventListener("resize", alCambiar);
      window.removeEventListener("scroll", alCambiar, true);
    };
  }, [abierto, medir]);

  // Refresco periódico: cubre animaciones, acordeones y la apertura del menú
  // móvil, de modo que el paso pase de «centrado» a «enfoque» sin cerrar nada.
  useEffect(() => {
    if (!abierto) return;
    const intervalo = window.setInterval(medir, 700);
    return () => window.clearInterval(intervalo);
  }, [abierto, medir]);

  /** Cierra el tour y recuerda que ya se ha visto (única salida antes de acabar). */
  const cerrar = useCallback(() => {
    if (typeof window !== "undefined") window.localStorage.setItem(claveVisto, "true");
    setAbierto(false);
  }, [claveVisto]);

  /** Avanza al siguiente paso o finaliza el recorrido en el último. */
  const avanzar = useCallback(() => {
    if (paso >= pasos.length - 1) {
      cerrar();
      return;
    }
    setPaso((previo) => Math.min(previo + 1, pasos.length - 1));
  }, [cerrar, paso, pasos.length]);

  /**
   * Modo guiado estricto: un clic real sobre el elemento iluminado (`data-tour`
   * del paso) avanza al siguiente paso —o finaliza si es el último— sin
   * necesidad de usar la tarjeta. El elemento conserva su acción (abrir el menú,
   * navegar…), porque el clic no se cancela: solo se observa.
   */
  useEffect(() => {
    if (!abierto) return;

    let ultimoClic = 0;
    const alHacerClic = (evento: MouseEvent) => {
      const nodo = evento.target as Element | null;
      if (!nodo || typeof nodo.closest !== "function") return;
      if (!nodo.closest(`[data-tour="${actual.objetivo}"]`)) return;

      const ahora = Date.now();
      if (ahora - ultimoClic < 400) return;
      ultimoClic = ahora;
      avanzar();
    };

    document.addEventListener("click", alHacerClic, true);
    return () => document.removeEventListener("click", alHacerClic, true);
  }, [abierto, actual.objetivo, avanzar]);

  const posicion = useMemo(() => {
    if (typeof window === "undefined" || !caja) {
      return { centrada: true, estilo: {} as CSSProperties };
    }

    const ancho = Math.min(ANCHO_TARJETA, window.innerWidth - MARGEN * 2);

    let top = caja.bottom + MARGEN;
    if (top + ALTO_TARJETA > window.innerHeight - MARGEN) {
      top = Math.max(MARGEN, caja.top - ALTO_TARJETA - MARGEN);
    }

    let left = caja.left + caja.width / 2 - ancho / 2;
    left = Math.min(Math.max(MARGEN, left), Math.max(MARGEN, window.innerWidth - ancho - MARGEN));

    return { centrada: false, estilo: { top, left, width: ancho } as CSSProperties };
  }, [caja]);

  const Icono = actual.icono;
  // Hueco interactivo del bloqueo: el objetivo del paso o, si está en el menú
  // plegado, el botón ☰ para poder abrirlo.
  const hueco = caja ?? cajaMenu;

  return (
    <>
      {abierto && (
        <div className="pointer-events-none fixed inset-0 z-[9999]">
          {/* Fondo atenuado en cuatro paneles para dejar libre el elemento */}
          {hueco ? (
            <>
              <div
                className="pointer-events-auto fixed left-0 right-0 top-0 bg-lux-navy/70 backdrop-blur-[1px]"
                style={{ height: Math.max(hueco.top, 0) }}
              />
              <div
                className="pointer-events-auto fixed bottom-0 left-0 right-0 bg-lux-navy/70 backdrop-blur-[1px]"
                style={{ top: hueco.bottom }}
              />
              <div
                className="pointer-events-auto fixed bg-lux-navy/70"
                style={{
                  top: hueco.top,
                  height: hueco.height,
                  left: 0,
                  width: Math.max(hueco.left, 0),
                }}
              />
              <div
                className="pointer-events-auto fixed bg-lux-navy/70"
                style={{
                  top: hueco.top,
                  height: hueco.height,
                  left: hueco.right,
                  right: 0,
                }}
              />

              {caja ? (
                /* Recuadro de enfoque turquesa → champán sobre el objetivo del paso */
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed rounded-xl border-2 border-lux-turquoise/90 shadow-[0_0_0_3px_rgba(197,155,39,0.55),0_0_38px_rgba(14,165,233,0.45)] transition-all duration-200"
                  style={{
                    top: caja.top - 6,
                    left: caja.left - 6,
                    width: caja.width + 12,
                    height: caja.height + 12,
                  }}
                />
              ) : (
                /* Sin objetivo enfocable: se ilumina el botón ☰ del menú móvil */
                <>
                  <div
                    aria-hidden="true"
                    className="pointer-events-none fixed rounded-xl border-2 border-dashed border-lux-aqua/90 shadow-[0_0_0_3px_rgba(197,155,39,0.45),0_0_30px_rgba(125,211,252,0.5)]"
                    style={{
                      top: hueco.top - 6,
                      left: hueco.left - 6,
                      width: hueco.width + 12,
                      height: hueco.height + 12,
                    }}
                  />
                  <span
                    className="pointer-events-none fixed z-[1] max-w-[15rem] rounded-lg bg-white px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-lux-sea shadow-[var(--shadow-card)]"
                    style={{ top: hueco.bottom + 10, left: Math.max(10, hueco.left) }}
                  >
                    {t("tutorial.pulsa-menu")}
                  </span>
                </>
              )}
            </>
          ) : (
            /* Sin objetivo ni menú móvil: el fondo bloquea toda la pantalla. */
            <div className="pointer-events-auto fixed inset-0 bg-lux-navy/75 backdrop-blur-sm" />
          )}

          {/* Tarjeta flotante del paso */}
          <div
            role="dialog"
            aria-modal="true"
            aria-live="polite"
            aria-label={`${t("tutorial.guia")} ${ETIQUETA_ROL[rol]}`}
            style={posicion.estilo}
            className={`pointer-events-auto fixed animate-scale-in overflow-x-clip rounded-2xl border border-slate-900/10 bg-white shadow-[0_34px_70px_-30px_rgba(7,26,47,0.65)] ${
              posicion.centrada
                ? "left-1/2 top-1/2 max-h-[calc(100vh-2rem)] w-[min(22rem,calc(100vw-1.5rem))] -translate-x-1/2 -translate-y-1/2 overflow-visible overflow-y-auto custom-scrollbar"
                : ""
            }`}
          >
            <div className="flex gap-1 bg-slate-50 p-3">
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
              aria-label={t("tutorial.saltar")}
              className="absolute right-3 top-[38px] inline-flex items-center gap-1 rounded-lg border border-slate-900/10 bg-white px-2 py-1 text-[11px] font-semibold text-slate-500 shadow-sm transition-colors hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
            >
              <X size={12} /> {t("tutorial.saltar")}
            </button>

            <div className="px-5 pb-4 pt-4">
              <p className="lux-eyebrow">
                {ETIQUETA_ROL[rol]} · {t("tutorial.paso")} {paso + 1} {t("tutorial.de")} {pasos.length}
              </p>
              <h2 className="mt-1.5 flex items-center gap-2 pr-24 font-display text-lg font-semibold leading-tight tracking-tight text-lux-ink">
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20">
                  <Icono size={16} />
                </span>
                {actual.titulo}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{actual.descripcion}</p>

              {sinObjetivo && (
                <p className="mt-3 rounded-lg border border-lux-champagne/30 bg-lux-champagne/5 p-2.5 text-[11px] leading-snug text-slate-600">
                  {t("tutorial.sin-objetivo")}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-900/8 bg-slate-50 p-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPaso((previo) => Math.max(previo - 1, 0))}
                  disabled={paso === 0}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl border border-slate-900/10 bg-white px-3 text-xs font-medium text-slate-600 transition-colors hover:border-lux-sea/30 disabled:opacity-40"
                >
                  <ArrowLeft size={13} />
                  {t("tutorial.anterior")}
                </button>

                <button
                  type="button"
                  onClick={avanzar}
                  className="inline-flex min-h-10 items-center gap-1 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-3.5 text-xs font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5"
                >
                  {esUltimo ? (
                    <>
                      {t("tutorial.finalizar")} <Check size={13} />
                    </>
                  ) : (
                    <>
                      {t("tutorial.siguiente")} <ArrowRight size={13} />
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

