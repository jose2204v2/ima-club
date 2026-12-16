"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Anchor,
  CalendarDays,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Clock,
  LayoutList,
  LoaderCircle,
  MapPin,
  Users,
  X,
} from "lucide-react";

/**
 * Itinerario estilo Google Calendar para Reservas, Operación diaria y Vista
 * capitán (Fase 4, experiencia de usuario).
 *
 * - Dos alcances: **Mes** (cuadrícula mensual completa con navegación y botón
 *   *Hoy*) y **Semana** (7 días detallados).
 * - Cada evento es clicable y abre un panel de resumen rápido.
 * - Aislamiento financiero (v3 §3.2): los importes solo se pintan si la pantalla
 *   pasa `permitirImportes`; la Vista capitán **nunca** los activa y el tipo de
 *   evento no transporta comisiones ni márgenes.
 * - Fechas tratadas como `YYYY-MM-DD` construidas en local (nunca `Date` UTC)
 *   para que el HTML del servidor y el del navegador coincidan.
 */

export type VistaItinerario = "lista" | "calendario";
export type AlcanceCalendario = "dia" | "semana" | "mes";
export type FiltroEstadoCalendario = "todas" | "pendientes" | "completadas";

export type EventoItinerario = {
  id: string;
  /** `YYYY-MM-DD` */
  fecha: string;
  /** `HH:MM` */
  horaInicio: string | null;
  /** `HH:MM` */
  horaFin: string | null;
  franja: string | null;
  barco: string;
  cliente: string | null;
  pasajeros: number | null;
  estado: string;
  empresa: string | null;
  detalle: string | null;
  /** Solo se pinta si `permitirImportes` y la pantalla lo envía. */
  importe: number | null;
};

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

const DIAS_CORTOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"] as const;
const DIAS_LARGOS = [
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
  "domingo",
] as const;

type EstiloEstado = { etiqueta: string; chip: string; punto: string };

const ESTADOS: Record<string, EstiloEstado> = {
  confirmada: {
    etiqueta: "Confirmada",
    chip: "border-sky-200 bg-sky-50 text-sky-800",
    punto: "bg-lux-turquoise",
  },
  en_curso: {
    etiqueta: "En curso",
    chip: "border-amber-200 bg-amber-50 text-amber-800",
    punto: "bg-lux-champagne",
  },
  completada: {
    etiqueta: "Completada",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-800",
    punto: "bg-emerald-500",
  },
  pagada: {
    etiqueta: "Pagada",
    chip: "border-emerald-200 bg-emerald-50 text-emerald-800",
    punto: "bg-emerald-500",
  },
  cancelada: {
    etiqueta: "Cancelada",
    chip: "border-rose-200 bg-rose-50 text-rose-700 line-through",
    punto: "bg-rose-500",
  },
  pendiente_pago: {
    etiqueta: "Pendiente de pago",
    chip: "border-rose-200 bg-rose-50 text-rose-700",
    punto: "bg-rose-400",
  },
};

const ESTADO_POR_DEFECTO: EstiloEstado = {
  etiqueta: "Sin estado",
  chip: "border-slate-200 bg-slate-50 text-slate-600",
  punto: "bg-slate-400",
};

function estiloEstado(estado: string | null | undefined): EstiloEstado {
  return ESTADOS[(estado ?? "").toLowerCase()] ?? ESTADO_POR_DEFECTO;
}

/* ---------------------------------------------------------------------------
 * Utilidades de fecha (siempre en local, nunca `new Date('YYYY-MM-DD')`)
 * ------------------------------------------------------------------------- */

function partesISO(fecha: string): { anio: number; mes: number; dia: number } {
  const [anio, mes, dia] = fecha.split("-").map((valor) => Number(valor));
  return { anio, mes, dia };
}

function isoDeFecha(fecha: Date): string {
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

function diaLocal(fechaISO: string): Date {
  const { anio, mes, dia } = partesISO(fechaISO);
  return new Date(anio, (mes || 1) - 1, dia || 1);
}

/** Índice del día con la semana empezando en lunes (0 = lunes). */
function indiceLunes(fecha: Date): number {
  return (fecha.getDay() + 6) % 7;
}

function sumarDias(fecha: Date, dias: number): Date {
  const copia = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  copia.setDate(copia.getDate() + dias);
  return copia;
}

function fechaHoyISO(): string {
  return isoDeFecha(new Date());
}

function tituloFecha(fechaISO: string): string {
  const { anio, mes, dia } = partesISO(fechaISO);
  return `${dia} de ${MESES[(mes || 1) - 1]} de ${anio}`;
}

/* ---------------------------------------------------------------------------
 * Toggle Lista | Calendario (se reutiliza en las tres pantallas)
 * ------------------------------------------------------------------------- */

export function ToggleVistaItinerario({
  vista,
  onCambiar,
  tourId,
}: {
  vista: VistaItinerario;
  onCambiar: (vista: VistaItinerario) => void;
  tourId?: string;
}) {
  const opciones: { valor: VistaItinerario; etiqueta: string; icono: typeof LayoutList }[] = [
    { valor: "lista", etiqueta: "Lista", icono: LayoutList },
    { valor: "calendario", etiqueta: "Calendario", icono: CalendarDays },
  ];

  return (
    <div
      role="group"
      aria-label="Vista del itinerario"
      data-tour={tourId}
      data-seccion-tour="toggle-vista"
      className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-full border border-slate-900/10 bg-white p-1 shadow-[var(--shadow-card)]"
    >
      {opciones.map((opcion) => {
        const Icono = opcion.icono;
        const activa = vista === opcion.valor;
        return (
          <button
            key={opcion.valor}
            type="button"
            data-tour-tab={`vista-${opcion.valor}`}
            onClick={() => onCambiar(opcion.valor)}
            aria-pressed={activa}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold tracking-wide transition-all duration-200 ${
              activa
                ? "bg-gradient-to-r from-lux-sea to-lux-turquoise text-white shadow-[var(--shadow-glow-sea)]"
                : "border border-slate-300/80 bg-slate-50 text-slate-900 shadow-sm hover:border-lux-sea/50 hover:bg-white hover:text-lux-navy"
            }`}
          >
            <Icono size={14} />
            {opcion.etiqueta}
          </button>
        );
      })}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Componente principal
 * ------------------------------------------------------------------------- */

export default function ItinerarioCalendar({
  eventos,
  permitirImportes = false,
  cargando = false,
  onRangoCambio,
  onVerDia,
  vacio = "No hay salidas en este periodo.",
  tourId,
}: {
  eventos: EventoItinerario[];
  permitirImportes?: boolean;
  cargando?: boolean;
  onRangoCambio?: (inicio: string, fin: string) => void;
  onVerDia?: (fecha: string) => void;
  vacio?: string;
  tourId?: string;
}) {
  // El día real solo existe en el navegador (en el servidor vale `null`): así
  // el HTML inicial y el primer render coinciden (#418) sin leer la fecha en
  // un efecto. Al hidratar, React entrega el valor real del navegador.
  const hoy = useSyncExternalStore(
    () => () => {},
    () => fechaHoyISO(),
    () => null
  );
  const [anclaGuardada, setAncla] = useState<string | null>(null);
  const ancla = anclaGuardada ?? hoy;
  const [alcance, setAlcance] = useState<AlcanceCalendario>("mes");
  const [filtroEstado, setFiltroEstado] = useState<FiltroEstadoCalendario>("todas");
  const [eventoAbierto, setEventoAbierto] = useState<EventoItinerario | null>(null);

  const eventosFiltrados = useMemo(() => {
    if (filtroEstado === "todas") return eventos;
    if (filtroEstado === "completadas") {
      return eventos.filter((e) => ["completada", "pagada"].includes((e.estado ?? "").toLowerCase()));
    }
    return eventos.filter((e) => !["completada", "pagada"].includes((e.estado ?? "").toLowerCase()));
  }, [eventos, filtroEstado]);

  const eventosPorDia = useMemo(() => {
    const mapa = new Map<string, EventoItinerario[]>();
    for (const evento of eventosFiltrados) {
      const lista = mapa.get(evento.fecha) ?? [];
      lista.push(evento);
      mapa.set(evento.fecha, lista);
    }
    for (const lista of mapa.values()) {
      lista.sort((a, b) =>
        (a.horaInicio ?? "99:99").localeCompare(b.horaInicio ?? "99:99")
      );
    }
    return mapa;
  }, [eventosFiltrados]);

  const rango = useMemo(() => {
    const base = diaLocal(ancla ?? hoy ?? "2026-01-01");

    if (alcance === "dia") {
      return { inicio: base, fin: base, dias: [base] };
    }

    if (alcance === "semana") {
      const inicio = sumarDias(base, -indiceLunes(base));
      const dias = Array.from({ length: 7 }, (_, indice) => sumarDias(inicio, indice));
      return { inicio: dias[0], fin: dias[6], dias };
    }

    const primero = new Date(base.getFullYear(), base.getMonth(), 1);
    const inicio = sumarDias(primero, -indiceLunes(primero));
    const diasDelMes = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
    const celdas = Math.ceil((indiceLunes(primero) + diasDelMes) / 7) * 7;
    const dias = Array.from({ length: celdas }, (_, indice) => sumarDias(inicio, indice));

    return { inicio, fin: dias[dias.length - 1], dias };
  }, [alcance, ancla, hoy]);

  const inicioISO = isoDeFecha(rango.inicio);
  const finISO = isoDeFecha(rango.fin);

  // El callback se guarda en una `ref` para que cambiar de rango no vuelva a
  // disparar la carga cada vez que la pantalla padre se re-renderiza.
  const rangoCallbackRef = useRef(onRangoCambio);
  useEffect(() => {
    rangoCallbackRef.current = onRangoCambio;
  }, [onRangoCambio]);

  useEffect(() => {
    rangoCallbackRef.current?.(inicioISO, finISO);
  }, [inicioISO, finISO]);

  const mover = useCallback(
    (direccion: -1 | 1) => {
      const base = diaLocal(ancla ?? hoy ?? fechaHoyISO());
      if (alcance === "dia") {
        setAncla(isoDeFecha(sumarDias(base, direccion)));
        return;
      }
      if (alcance === "semana") {
        setAncla(isoDeFecha(sumarDias(base, 7 * direccion)));
        return;
      }
      setAncla(isoDeFecha(new Date(base.getFullYear(), base.getMonth() + direccion, 1)));
    },
    [alcance, ancla, hoy]
  );

  const irAHoy = useCallback(() => {
    setAncla(fechaHoyISO());
  }, []);

  useEffect(() => {
    if (!eventoAbierto) return;
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key === "Escape") setEventoAbierto(null);
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [eventoAbierto]);

  const titulo = useMemo(() => {
    const base = diaLocal(ancla ?? hoy ?? "2026-01-01");

    if (alcance === "dia") return tituloFecha(isoDeFecha(base));

    if (alcance === "semana") {
      const inicio = sumarDias(base, -indiceLunes(base));
      const fin = sumarDias(inicio, 6);
      const mismoMes = inicio.getMonth() === fin.getMonth();
      const inicioTexto =
        inicio.getDate() + (mismoMes ? "" : ` ${MESES[inicio.getMonth()].slice(0, 3)}`);
      return `${inicioTexto} – ${fin.getDate()} ${MESES[fin.getMonth()]} ${fin.getFullYear()}`;
    }

    return `${MESES[base.getMonth()]} ${base.getFullYear()}`;
  }, [alcance, ancla, hoy]);

  const eventosDelRango = useMemo(
    () => eventosFiltrados.filter((evento) => evento.fecha >= inicioISO && evento.fecha <= finISO),
    [eventosFiltrados, inicioISO, finISO]
  );

  if (!hoy) {
    return (
      <div
        data-tour={tourId}
        className="surface flex items-center justify-center gap-2 p-10 text-sm text-slate-500"
      >
        <LoaderCircle size={16} className="animate-spin" /> Preparando el itinerario…
      </div>
    );
  }

  const baseAncla = diaLocal(ancla ?? hoy);

  return (
    <section data-tour={tourId} className="surface min-w-0 overflow-x-clip">
      {/* Cabecera: título, navegación y alcance Mes / Semana */}
      <header className="flex flex-col gap-3 border-b border-slate-900/8 bg-white/80 p-4 sm:flex-row sm:items-center sm:justify-between md:p-5">
        <div className="min-w-0">
          <p className="lux-eyebrow">Itinerario</p>
          <h2 className="truncate font-display text-xl font-semibold capitalize tracking-tight text-lux-ink">
            {titulo}
          </h2>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white">
            <button
              type="button"
              onClick={() => mover(-1)}
              aria-label={alcance === "dia" ? "Día anterior" : alcance === "semana" ? "Semana anterior" : "Mes anterior"}
              className="rounded-l-xl p-2 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={irAHoy}
              className="px-3 py-2 text-xs font-semibold text-lux-sea transition-colors hover:text-lux-navy"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={() => mover(1)}
              aria-label={alcance === "dia" ? "Día siguiente" : alcance === "semana" ? "Semana siguiente" : "Mes siguiente"}
              className="rounded-r-xl p-2 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div
            role="group"
            aria-label="Alcance del calendario"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white p-1"
          >
            {(
              [
                { valor: "dia", etiqueta: "Día", icono: LayoutList },
                { valor: "semana", etiqueta: "Semana", icono: CalendarRange },
                { valor: "mes", etiqueta: "Mes", icono: CalendarDays },
              ] as const
            ).map((opcion) => {
              const Icono = opcion.icono;
              const activa = alcance === opcion.valor;
              return (
                <button
                  key={opcion.valor}
                  type="button"
                  onClick={() => setAlcance(opcion.valor)}
                  aria-pressed={activa}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activa
                      ? "bg-lux-turquoise/10 text-lux-sea"
                      : "text-slate-500 hover:text-lux-ink"
                  }`}
                >
                  <Icono size={13} />
                  {opcion.etiqueta}
                </button>
              );
            })}
          </div>

          <div
            role="group"
            aria-label="Filtro por estado"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-xl border border-slate-900/10 bg-white p-1"
          >
            {(
              [
                { valor: "todas", etiqueta: "Todas" },
                { valor: "pendientes", etiqueta: "Pendientes" },
                { valor: "completadas", etiqueta: "Completadas" },
              ] as const
            ).map((opcion) => {
              const activa = filtroEstado === opcion.valor;
              return (
                <button
                  key={opcion.valor}
                  type="button"
                  onClick={() => setFiltroEstado(opcion.valor)}
                  aria-pressed={activa}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activa
                      ? "bg-lux-turquoise/10 text-lux-sea"
                      : "text-slate-500 hover:text-lux-ink"
                  }`}
                >
                  {opcion.etiqueta}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {cargando ? (
        <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
          <LoaderCircle size={16} className="animate-spin" /> Cargando salidas…
        </div>
      ) : alcance === "dia" ? (
        <div className="space-y-2 p-3 md:p-4">
          {(eventosPorDia.get(isoDeFecha(baseAncla)) ?? []).length === 0 ? (
            <p className="px-1 py-8 text-center text-sm text-slate-400">{vacio}</p>
          ) : (
            (eventosPorDia.get(isoDeFecha(baseAncla)) ?? []).map((evento) => {
              const estilo = estiloEstado(evento.estado);
              return (
                <button
                  key={evento.id}
                  type="button"
                  onClick={() => setEventoAbierto(evento)}
                  className={`flex min-h-11 w-full items-center gap-3 rounded-xl border p-3 text-left transition-transform hover:-translate-y-0.5 ${estilo.chip}`}
                >
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${estilo.punto}`} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 text-sm font-bold">
                      <Clock size={13} />
                      {evento.horaInicio ?? "—"}
                      {evento.horaFin ? `–${evento.horaFin}` : ""}
                      <span className="ml-1 font-semibold">{evento.barco}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs opacity-80">
                      {evento.cliente ?? "Sin titular"}
                      {evento.pasajeros ? ` · ${evento.pasajeros} pax` : ""}
                      {evento.empresa ? ` · ${evento.empresa}` : ""}
                    </span>
                  </span>
                  <span className="lux-pill border border-current/20 bg-white/60 text-[10px] font-bold uppercase">
                    {estilo.etiqueta}
                  </span>
                </button>
              );
            })
          )}
        </div>
      ) : alcance === "mes" ? (
        <div className="overflow-x-auto">
          <div className="min-w-[640px] max-w-full">
            <div className="grid grid-cols-7 border-b border-slate-900/8 bg-slate-50/80">
              {DIAS_CORTOS.map((dia) => (
                <div
                  key={dia}
                  className="px-2 py-2.5 text-center text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500"
                >
                  {dia}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7">
              {rango.dias.map((dia) => {
                const fechaISO = isoDeFecha(dia);
                const delMes = dia.getMonth() === baseAncla.getMonth();
                const esHoy = fechaISO === hoy;
                const eventosDia = eventosPorDia.get(fechaISO) ?? [];
                const visibles = eventosDia.slice(0, 2);
                const resto = eventosDia.length - visibles.length;

                return (
                  <div
                    key={fechaISO}
                    className={`min-h-[104px] border-b border-r border-slate-900/6 p-1.5 transition-colors md:min-h-[116px] ${
                      delMes ? "bg-white" : "bg-slate-50/60"
                    } ${esHoy ? "ring-1 ring-inset ring-lux-turquoise/45" : ""}`}
                  >
                    <div className="mb-1 flex items-center justify-between">
                      <span
                        className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${
                          esHoy
                            ? "bg-gradient-to-br from-lux-sea to-lux-turquoise text-white"
                            : delMes
                              ? "text-lux-ink"
                              : "text-slate-400"
                        }`}
                      >
                        {dia.getDate()}
                      </span>
                      {eventosDia.length > 0 && (
                        <span className="text-[10px] font-semibold text-slate-400">
                          {eventosDia.length}
                        </span>
                      )}
                    </div>

                    <div className="space-y-1">
                      {visibles.map((evento) => {
                        const estilo = estiloEstado(evento.estado);
                        return (
                          <button
                            key={evento.id}
                            type="button"
                            onClick={() => setEventoAbierto(evento)}
                            className={`flex w-full items-center gap-1 rounded-md border px-1.5 py-1 text-left text-[10px] font-semibold leading-tight transition-transform hover:-translate-y-0.5 ${estilo.chip}`}
                          >
                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${estilo.punto}`} />
                            <span className="truncate">
                              {evento.horaInicio ?? "—"} {evento.barco}
                            </span>
                          </button>
                        );
                      })}

                      {resto > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setAncla(fechaISO);
                            setAlcance("semana");
                          }}
                          className="w-full rounded-md px-1.5 py-0.5 text-left text-[10px] font-semibold text-lux-sea transition-colors hover:bg-lux-turquoise/10"
                        >
                          +{resto} más
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 lg:grid-cols-7 lg:p-4">
          {rango.dias.map((dia) => {
            const fechaISO = isoDeFecha(dia);
            const esHoy = fechaISO === hoy;
            const eventosDia = eventosPorDia.get(fechaISO) ?? [];

            return (
              <div
                key={fechaISO}
                className={`rounded-xl border p-2.5 ${
                  esHoy
                    ? "border-lux-turquoise/45 bg-lux-turquoise/5"
                    : "border-slate-900/8 bg-white"
                }`}
              >
                <div className="mb-2 flex items-baseline justify-between gap-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-500">
                    {DIAS_LARGOS[indiceLunes(dia)]}
                  </p>
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[11px] font-semibold ${
                      esHoy
                        ? "bg-gradient-to-br from-lux-sea to-lux-turquoise text-white"
                        : "text-lux-ink"
                    }`}
                  >
                    {dia.getDate()}
                  </span>
                </div>

                {eventosDia.length === 0 ? (
                  <p className="px-1 py-3 text-[11px] text-slate-400">Sin salidas</p>
                ) : (
                  <div className="space-y-1.5">
                    {eventosDia.map((evento) => {
                      const estilo = estiloEstado(evento.estado);
                      return (
                        <button
                          key={evento.id}
                          type="button"
                          onClick={() => setEventoAbierto(evento)}
                          className={`w-full rounded-lg border p-2 text-left transition-transform hover:-translate-y-0.5 ${estilo.chip}`}
                        >
                          <p className="flex items-center gap-1 text-[11px] font-bold">
                            <Clock size={11} />
                            {evento.horaInicio ?? "—"}
                            {evento.horaFin ? `–${evento.horaFin}` : ""}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] font-semibold">
                            {evento.barco}
                          </p>
                          {evento.cliente && (
                            <p className="truncate text-[10px] opacity-80">{evento.cliente}</p>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {!cargando && eventosDelRango.length === 0 && (
        <p className="border-t border-slate-900/8 bg-slate-50/60 px-3 py-3 text-center text-xs text-slate-500">
          {vacio}
        </p>
      )}

      {/* Leyenda de estados */}
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-slate-900/8 bg-white px-3 py-2.5">
        {["confirmada", "en_curso", "completada", "cancelada"].map((estado) => {
          const estilo = estiloEstado(estado);
          return (
            <span
              key={estado}
              className="inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500"
            >
              <span className={`h-2 w-2 rounded-full ${estilo.punto}`} />
              {estilo.etiqueta}
            </span>
          );
        })}
      </footer>

      {/* Panel / modal de resumen rápido del evento */}
      <AnimatePresence>
        {eventoAbierto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[90] flex items-end justify-center bg-lux-navy/45 p-0 backdrop-blur-sm sm:items-center sm:p-4"
            onClick={() => setEventoAbierto(null)}
          >
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={`Resumen de la salida ${eventoAbierto.barco}`}
              initial={{ opacity: 0, y: 24, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 16, scale: 0.98 }}
              transition={{ duration: 0.2 }}
              onClick={(evento) => evento.stopPropagation()}
              className="w-full max-w-md overflow-x-clip rounded-t-2xl border border-slate-900/10 bg-white shadow-2xl sm:rounded-2xl"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-900/8 bg-slate-50/70 p-4">
                <div className="min-w-0">
                  <p className="lux-eyebrow">Resumen de la salida</p>
                  <h3 className="mt-1 flex items-center gap-2 truncate font-display text-lg font-semibold text-lux-ink">
                    <Anchor size={16} className="shrink-0 text-lux-sea" />
                    {eventoAbierto.barco}
                  </h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {tituloFecha(eventoAbierto.fecha)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEventoAbierto(null)}
                  aria-label="Cerrar resumen"
                  className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="space-y-3 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`lux-pill border ${estiloEstado(eventoAbierto.estado).chip}`}>
                    {estiloEstado(eventoAbierto.estado).etiqueta}
                  </span>
                  <span className="lux-pill border border-slate-200 bg-slate-50 text-slate-600">
                    <Clock size={11} />
                    {eventoAbierto.horaInicio ?? "—"}
                    {eventoAbierto.horaFin ? `–${eventoAbierto.horaFin}` : ""}
                  </span>
                  {eventoAbierto.franja && (
                    <span className="lux-pill border border-slate-200 bg-slate-50 text-slate-600">
                      {eventoAbierto.franja}
                    </span>
                  )}
                </div>

                <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  <div className="rounded-xl border border-slate-900/8 bg-white p-3">
                    <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      Cliente
                    </dt>
                    <dd className="mt-0.5 font-medium text-lux-ink">
                      {eventoAbierto.cliente ?? "Sin titular"}
                    </dd>
                  </div>
                  <div className="rounded-xl border border-slate-900/8 bg-white p-3">
                    <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                      <Users size={11} /> Pasajeros
                    </dt>
                    <dd className="mt-0.5 font-medium text-lux-ink">
                      {eventoAbierto.pasajeros ?? 0}
                    </dd>
                  </div>
                  {eventoAbierto.empresa && (
                    <div className="rounded-xl border border-slate-900/8 bg-white p-3">
                      <dt className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        <MapPin size={11} /> Empresa
                      </dt>
                      <dd className="mt-0.5 font-medium text-lux-ink">{eventoAbierto.empresa}</dd>
                    </div>
                  )}
                  {eventoAbierto.detalle && (
                    <div className="rounded-xl border border-slate-900/8 bg-white p-3 sm:col-span-2">
                      <dt className="text-[10px] font-bold uppercase tracking-widest text-slate-400">
                        Extras y notas
                      </dt>
                      <dd className="mt-0.5 font-medium text-lux-ink">{eventoAbierto.detalle}</dd>
                    </div>
                  )}
                  {permitirImportes && eventoAbierto.importe !== null && (
                    <div className="rounded-xl border border-lux-champagne/30 bg-lux-champagne/5 p-3 sm:col-span-2">
                      <dt className="text-[10px] font-bold uppercase tracking-widest text-lux-champagne">
                        Importe de la reserva
                      </dt>
                      <dd className="mt-0.5 font-display text-lg font-semibold text-lux-ink">
                        {Number(eventoAbierto.importe).toFixed(2)} €
                      </dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-900/8 bg-slate-50/70 p-4">
                <button
                  type="button"
                  onClick={() => setEventoAbierto(null)}
                  className="min-h-11 rounded-xl border border-slate-900/10 bg-white px-4 text-sm font-medium text-slate-600 transition-colors hover:border-lux-sea/30 hover:text-lux-ink"
                >
                  Cerrar
                </button>
                {onVerDia && (
                  <button
                    type="button"
                    onClick={() => {
                      const fecha = eventoAbierto.fecha;
                      setEventoAbierto(null);
                      onVerDia(fecha);
                    }}
                    className="min-h-11 rounded-xl bg-lux-navy px-4 text-sm font-semibold text-white transition-colors hover:bg-lux-navy-soft"
                  >
                    Ver el día completo
                  </button>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

