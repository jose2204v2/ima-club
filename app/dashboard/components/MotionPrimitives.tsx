"use client";

import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type Variants,
} from "framer-motion";
import { useEffect, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";

/**
 * Primitivas de animación del sistema *Superyacht Charter* (Fase 6).
 *
 * Todas respetan `prefers-reduced-motion` con `useReducedMotion()`: con la
 * preferencia activa se renderiza el estado final sin animar (nunca se oculta
 * contenido ni se bloquea la interacción).
 *
 * Reglas:
 *  - Solo animan `opacity` y `transform` (compositor, sin reflow).
 *  - Duraciones cortas (200–600 ms) y curva editorial `cubic-bezier(.22,1,.36,1)`.
 *  - Nada de animar tablas grandes ni listas de más de ~24 elementos.
 */

/** Curva de salida del sistema: arranque rápido y frenada larga. */
export const EASE_LUX = [0.22, 1, 0.36, 1] as const;

/** Resorte de los modales: entrada con rebote controlado. */
export const LUX_SPRING = { type: "spring", stiffness: 300, damping: 24, mass: 0.9 } as const;

const DURACION_PAGINA = 0.42;

/* =============================================================================
 * 1. TRANSICIÓN DE PÁGINA
 * ============================================================================= */

/**
 * Entrada cinematográfica de cada sección del dashboard (`app/dashboard/template.tsx`).
 * La `key` es el `pathname`: garantiza que la animación se reproduzca en **cada**
 * cambio de ruta, aunque el template no se remonte.
 */
export function PageTransition({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const reducido = useReducedMotion();
  const pathname = usePathname();

  return (
    <motion.div
      key={pathname}
      className={className}
      initial={reducido ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: reducido ? 0 : DURACION_PAGINA, ease: EASE_LUX }}
    >
      {children}
    </motion.div>
  );
}

/* =============================================================================
 * 2. REJILLAS ESCALONADAS (KPI, flota, propuestas, reservas…)
 * ============================================================================= */

const rejillaContenedor: Variants = {
  hidden: {},
  show: {
    transition: { staggerChildren: 0.08, delayChildren: 0.06 },
  },
};

const rejillaItem: Variants = {
  hidden: { opacity: 0, y: 20, scale: 0.96 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: "spring", stiffness: 240, damping: 22, mass: 0.9 },
  },
};

/** Mapas tipados para no indexar `motion` dinámicamente (mantiene el tipado). */
const CONTENEDORES = { div: motion.div, ul: motion.ul, section: motion.section };
const ITEMS = { div: motion.div, li: motion.li, article: motion.article };

/** Contenedor que escalona la aparición de sus `StaggerItem`. */
export function StaggerGrid({
  children,
  className,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "ul" | "section";
}) {
  const reducido = useReducedMotion();
  const Etiqueta = CONTENEDORES[as];

  return (
    <Etiqueta
      className={className}
      variants={rejillaContenedor}
      initial={reducido ? false : "hidden"}
      animate="show"
    >
      {children}
    </Etiqueta>
  );
}

/** Elemento individual de una `StaggerGrid`. */
export function StaggerItem({
  children,
  className,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "li" | "article";
}) {
  const Etiqueta = ITEMS[as];

  return (
    <Etiqueta className={className} variants={rejillaItem}>
      {children}
    </Etiqueta>
  );
}

/* =============================================================================
 * 3. CONTADOR NUMÉRICO SUAVE
 * ============================================================================= */

export type FormatoNumero = "entero" | "decimal" | "euros";

/** Formato español estable (server y cliente producen el mismo texto). */
export function formatearNumero(valor: number, formato: FormatoNumero = "entero"): string {
  if (formato === "euros") {
    return new Intl.NumberFormat("es-ES", {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    }).format(valor);
  }

  const decimales = formato === "decimal" ? 2 : 0;
  return new Intl.NumberFormat("es-ES", {
    minimumFractionDigits: decimales,
    maximumFractionDigits: decimales,
  }).format(valor);
}

/**
 * Contador con muelle para métricas e importes del dashboard.
 *
 * El valor inicial se formatea igual en servidor y cliente (sin parpadeo); el
 * muelle solo entra en juego cuando el número cambia en el navegador.
 */
export function AnimatedNumber({
  value,
  formato = "entero",
  className,
}: {
  value: number;
  formato?: FormatoNumero;
  className?: string;
}) {
  const reducido = useReducedMotion();
  const objetivo = useMotionValue(value);
  const suave = useSpring(objetivo, { stiffness: 90, damping: 20, mass: 0.6 });
  const animado = useTransform(suave, (actual: number) => formatearNumero(actual, formato));
  const [texto, setTexto] = useState(() => formatearNumero(value, formato));

  // Con movimiento reducido el valor se muestra tal cual, derivado en el
  // render (sin efecto). Con animación, el muelle alimenta `texto` por evento.
  useEffect(() => {
    if (!reducido) objetivo.set(value);
  }, [objetivo, reducido, value]);

  useEffect(() => animado.on("change", (siguiente) => setTexto(siguiente)), [animado]);

  const textoVisible = reducido ? formatearNumero(value, formato) : texto;

  return (
    <span className={className} aria-label={formatearNumero(value, formato)}>
      {textoVisible}
    </span>
  );
}

/* =============================================================================
 * 5. TARJETAS INTERACTIVAS Y FILAS DE TABLA EN CASCADA
 * ============================================================================= */

const TARJETAS = { div: motion.div, article: motion.article };

/** Tarjeta con elevación sedosa al pasar el ratón y ligero “press” al pulsar. */
export function InteractiveCard({
  children,
  className,
  onClick,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
  as?: "div" | "article";
}) {
  const reducido = useReducedMotion();
  const Etiqueta = TARJETAS[as];

  return (
    <Etiqueta
      className={className}
      onClick={onClick}
      whileHover={reducido ? undefined : { y: -5, scale: 1.008 }}
      whileTap={reducido ? undefined : { scale: 0.99 }}
      transition={{ type: "spring", stiffness: 320, damping: 26, mass: 0.7 }}
    >
      {children}
    </Etiqueta>
  );
}

const filasContenedor: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.04, delayChildren: 0.02 } },
};

const filaItem: Variants = {
  hidden: { opacity: 0, y: 10 },
  show: { opacity: 1, y: 0, transition: { duration: 0.32, ease: EASE_LUX } },
};

/** `tbody` animado: sus `AnimatedRow` aparecen en cascada (40 ms entre filas). */
export function AnimatedTableBody({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const reducido = useReducedMotion();

  return (
    <motion.tbody
      className={className}
      variants={filasContenedor}
      initial={reducido ? false : "hidden"}
      animate="show"
    >
      {children}
    </motion.tbody>
  );
}

/** Fila de tabla animada; debe vivir dentro de `AnimatedTableBody`. */
export function AnimatedRow({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <motion.tr className={className} variants={filaItem}>
      {children}
    </motion.tr>
  );
}

/* =============================================================================
 * 4. MODALES Y DRAWERS CON FÍSICA DE RESORTE
 * ============================================================================= */

/**
 * Envoltorio de modal/drawer: fondo con `backdrop-blur-md` y tarjeta blanca que
 * entra con resorte. `alinear="right"` lo usa como panel lateral (drawers).
 */
export function LuxuryModalWrapper({
  open,
  onClose,
  children,
  className = "",
  labelledBy,
  alinear = "centro",
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  labelledBy?: string;
  alinear?: "centro" | "derecha";
}) {
  const reducido = useReducedMotion();

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="lux-modal"
          className={`fixed inset-0 z-50 flex ${
            alinear === "derecha" ? "items-stretch justify-end" : "items-center justify-center p-3 sm:p-4"
          }`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducido ? 0 : 0.2 }}
        >
          <motion.button
            type="button"
            tabIndex={-1}
            aria-label="Cerrar"
            onClick={onClose}
            className="absolute inset-0 h-full w-full cursor-default bg-lux-navy/60 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby={labelledBy}
            initial={reducido ? false : { opacity: 0, y: 26, scale: 0.92 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reducido ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.94 }}
            transition={reducido ? { duration: 0 } : LUX_SPRING}
            className={`relative z-10 w-full overflow-hidden border border-slate-900/10 bg-white shadow-[var(--shadow-lift)] ${className}`}
          >
            {children}
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

