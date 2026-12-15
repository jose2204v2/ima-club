"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Anchor,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  ClipboardCheck,
  Clock,
  Coins,
  CreditCard,
  LoaderCircle,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { asignarTrabajadorReserva, asignarTripulacionReserva, cobrarSaldoManual, quitarTripulacionReserva } from "@/app/actions/operacion";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { useIdioma } from "../components/IdiomaProvider";
import CheckInModal from "@/app/dashboard/components/CheckInModal";
import ReportarIncidenciaModal from "@/app/dashboard/components/ReportarIncidenciaModal";
import EscanerQrEmbarque from "@/app/dashboard/components/EscanerQrEmbarque";
import ItinerarioCalendar, {
  ToggleVistaItinerario,
  type EventoItinerario,
  type VistaItinerario,
} from "@/app/dashboard/components/ItinerarioCalendar";
import {
  METODOS_COBRO_SALDO,
  PUESTOS_OPERACION,
  ROLES_TRIPULACION_SALIDA,
  desplazarFechaISO,
  fechaHoyISO,
  formatearEuros,
  formatearFranja,
  type MetodoCobroSaldo,
  type PuestoOperacion,
  type RolTripulacionSalida,
  type SalidaOperacion,
  type TrabajadorOperacion,
} from "@/utils/operacion";

/**
 * Vista diaria de operación (v3 §10): salidas del día con barco, franja, titular,
 * pasajeros, extras, equipo asignado y pendiente de cobro. No muestra precios,
 * comisiones ni márgenes: solo el pendiente de la salida (v3 §3.2).
 */

type SeleccionAsignacion = { usuarioId: string; puesto: PuestoOperacion };

type SeleccionTripulacion = { usuarioId: string; rol: RolTripulacionSalida };

function colorEstado(estado: string): string {
  switch (estado) {
    case 'confirmada':
      return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
    case 'en_curso':
      return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
    case 'completada':
    case 'pagada':
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    case 'pendiente_pago':
      return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
    default:
      return 'bg-slate-500/10 text-slate-300 border-slate-500/20';
  }
}

export default function OperacionPage() {
  const { t, tTexto } = useIdioma();
  const etiquetaEstadoOperacion = (estado: string): string => {
    switch (estado) {
      case "confirmada": return t("estado.confirmada");
      case "en_curso": return t("estado.en_curso");
      case "completada": return t("estado.completada");
      case "pagada": return t("estado.pagada");
      case "pendiente_pago": return t("estado.pendiente-pago");
      default: return tTexto(estado.replace("_", " "));
    }
  };
  const supabase = useMemo(() => createClient(), []);

  const [fecha, setFecha] = useState(() => fechaHoyISO());
  const [salidas, setSalidas] = useState<SalidaOperacion[]>([]);
  const [trabajadores, setTrabajadores] = useState<TrabajadorOperacion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [seleccion, setSeleccion] = useState<Record<string, SeleccionAsignacion>>({});
  const [seleccionTripulacion, setSeleccionTripulacion] = useState<Record<string, SeleccionTripulacion>>({});
  const [tripulacionAsignando, setTripulacionAsignando] = useState<string | null>(null);
  const [tripulacionQuitando, setTripulacionQuitando] = useState<string | null>(null);
  const [asignando, setAsignando] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState<SalidaOperacion | null>(null);
  const [incidenciaPara, setIncidenciaPara] = useState<SalidaOperacion | null>(null);

  // Vista del itinerario: lista del día o calendario mes/semana (Fase 4).
  const [vista, setVista] = useState<VistaItinerario>("lista");
  const [salidasCalendario, setSalidasCalendario] = useState<SalidaOperacion[]>([]);
  const [cargandoCalendario, setCargandoCalendario] = useState(false);

  // Sin `setCargando(true)` al inicio (ver capitan): la carga inicial nace en
  // `true` y al cambiar de fecha no hay setState síncrono en el efecto.
  const cargarSalidas = useCallback(async () => {
    setError(null);

    const { data, error: rpcError } = await supabase.rpc('operacion_salidas', {
      p_fecha: fecha,
      p_solo_asignadas: false,
    });

    if (rpcError) {
      setError(rpcError.message);
      setSalidas([]);
    } else {
      setSalidas(data ?? []);
    }

    setCargando(false);
  }, [supabase, fecha]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargarSalidas();
    };
    void cargarInicial();
  }, [cargarSalidas]);

  /**
   * Carga las salidas de todo el rango visible del calendario (mes o semana).
   * `operacion_salidas` es diaria, así que se piden las fechas del rango en
   * lotes de 7 llamadas en paralelo.
   */
  const cargarRangoCalendario = useCallback(
    async (inicio: string, fin: string) => {
      setCargandoCalendario(true);

      const fechas: string[] = [];
      let cursor = inicio;
      while (cursor <= fin && fechas.length < 62) {
        fechas.push(cursor);
        cursor = desplazarFechaISO(cursor, 1);
      }

      const acumuladas: SalidaOperacion[] = [];
      try {
        for (let indice = 0; indice < fechas.length; indice += 7) {
          const lote = fechas.slice(indice, indice + 7);
          const respuestas = await Promise.all(
            lote.map((dia) =>
              supabase.rpc('operacion_salidas', { p_fecha: dia, p_solo_asignadas: false })
            )
          );

          for (const respuesta of respuestas) {
            if (!respuesta.error && respuesta.data) acumuladas.push(...respuesta.data);
          }
        }

        setSalidasCalendario(acumuladas);
      } finally {
        setCargandoCalendario(false);
      }
    },
    [supabase]
  );

  // Eventos del itinerario del armador: sin precios ni comisiones.
  const eventosItinerario: EventoItinerario[] = useMemo(
    () =>
      salidasCalendario.map((salida) => ({
        id: `${salida.reserva_id}-${salida.fecha}`,
        fecha: salida.fecha,
        horaInicio: salida.hora_inicio ? salida.hora_inicio.slice(0, 5) : null,
        horaFin: salida.hora_fin ? salida.hora_fin.slice(0, 5) : null,
        franja: salida.clave_franja,
        barco: salida.barco_nombre ?? 'Barco',
        cliente: salida.titular ?? null,
        pasajeros: salida.pasajeros ?? null,
        estado: salida.estado ?? 'confirmada',
        empresa: salida.barco_empresa ?? null,
        detalle: salida.extras ?? null,
        importe: null,
      })),
    [salidasCalendario]
  );

  useEffect(() => {
    const cargarTrabajadores = async () => {
      const { data: membresias, error: membresiasError } = await supabase
        .from('membresias')
        .select('usuario_id, puesto')
        .eq('activo', true);

      if (membresiasError || !membresias) return;

      const ids = [...new Set(membresias.map((m) => m.usuario_id))];
      if (ids.length === 0) {
        setTrabajadores([]);
        return;
      }

      const { data: usuarios } = await supabase
        .from('usuarios')
        .select('id, first_name, last_name, email')
        .in('id', ids);

      const puestoPorUsuario = new Map<string, string | null>();
      membresias.forEach((m) => {
        if (!puestoPorUsuario.has(m.usuario_id)) puestoPorUsuario.set(m.usuario_id, m.puesto);
      });

      setTrabajadores(
        (usuarios ?? []).map((u) => ({
          id: u.id,
          nombre: [u.first_name, u.last_name].filter(Boolean).join(' ') || u.email || 'Trabajador',
          puesto: puestoPorUsuario.get(u.id) ?? null,
          email: u.email,
        }))
      );
    };

    void cargarTrabajadores();
  }, [supabase]);

  const actualizarSeleccion = (reservaId: string, cambios: Partial<SeleccionAsignacion>) => {
    setSeleccion((prev) => ({
      ...prev,
      [reservaId]: {
        usuarioId: prev[reservaId]?.usuarioId ?? '',
        puesto: prev[reservaId]?.puesto ?? 'capitán',
        ...cambios,
      },
    }));
  };

  const handleAsignar = async (salida: SalidaOperacion) => {
    const elegida = seleccion[salida.reserva_id];
    const usuarioId = elegida?.usuarioId ?? '';
    const puesto = elegida?.puesto ?? 'capitán';

    if (!usuarioId) {
      toast.warning('Elige un trabajador antes de asignar.');
      return;
    }

    setAsignando(salida.reserva_id);
    const resultado = await asignarTrabajadorReserva({
      reservaId: salida.reserva_id,
      usuarioId,
      puesto,
    });
    setAsignando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(`Asignación guardada como ${puesto}. El trabajador recibe un aviso.`);
    await cargarSalidas();
  };

  // THE TRIBE: tripulación adicional por salida (reserva_tripulacion, 0033/0035).
  const actualizarSeleccionTripulacion = (reservaId: string, cambios: Partial<SeleccionTripulacion>) => {
    setSeleccionTripulacion((prev) => ({
      ...prev,
      [reservaId]: {
        usuarioId: prev[reservaId]?.usuarioId ?? '',
        rol: prev[reservaId]?.rol ?? 'marinero',
        ...cambios,
      },
    }));
  };

  const handleAsignarTripulacion = async (salida: SalidaOperacion) => {
    const elegida = seleccionTripulacion[salida.reserva_id];
    const usuarioId = elegida?.usuarioId ?? '';
    const rol = elegida?.rol ?? 'marinero';

    if (!usuarioId) {
      toast.warning(t("operacion.elige-tripulante"));
      return;
    }

    setTripulacionAsignando(salida.reserva_id);
    const resultado = await asignarTripulacionReserva(salida.reserva_id, [
      { usuarioId, rolEnSalida: rol },
    ]);
    setTripulacionAsignando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(t("operacion.tripulante-asignado"));
    setSeleccionTripulacion((prev) => ({
      ...prev,
      [salida.reserva_id]: { usuarioId: '', rol: 'marinero' },
    }));
    await cargarSalidas();
  };

  /**
   * Quita un tripulante adicional ya guardado en `reserva_tripulacion`.
   * `salida.tripulacion` llega como "Nombre (rol), …" desde operacion_salidas();
   * el borrado real va por id de trabajador ya resuelto en la lista.
   */
  const handleQuitarTripulacion = async (reservaId: string, usuarioId: string) => {
    setTripulacionQuitando(`${reservaId}:${usuarioId}`);
    const resultado = await quitarTripulacionReserva(reservaId, usuarioId);
    setTripulacionQuitando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    await cargarSalidas();
  };

  const handleCobrar = async (salida: SalidaOperacion, metodo: MetodoCobroSaldo) => {
    const pendiente = Number(salida.pendiente_cobro ?? 0);
    if (pendiente <= 0) {
      toast.info('Esta salida no tiene saldo pendiente.');
      return;
    }

    const etiqueta = metodo === 'efectivo' ? 'efectivo' : 'TPV';
    if (!window.confirm(`¿Cobrar ${formatearEuros(pendiente)} en ${etiqueta}?`)) return;

    setCobrando(salida.reserva_id);
    const resultado = await cobrarSaldoManual({ reservaId: salida.reserva_id, metodo });
    setCobrando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(`Saldo cobrado: ${formatearEuros(resultado.data.importe)} (${etiqueta}).`);
    await cargarSalidas();
  };

  const totalPendiente = salidas.reduce(
    (acc, salida) => acc + Number(salida.pendiente_cobro ?? 0),
    0
  );

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Operación"
        titulo="Operación diaria"
        subtitulo="Salidas del día: barco, franja, titular, pasajeros, extras, equipo asignado y pendiente de cobro."
        icono={ClipboardCheck}
        acciones={
          <>
            <button
              type="button"
              onClick={() => setFecha((f) => desplazarFechaISO(f, -1))}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
              aria-label={t("operacion.dia-anterior")}
            >
              <ChevronLeft size={18} />
            </button>
            <div className="relative">
              <CalendarDays
                size={16}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-white/70"
              />
              <input
                type="date"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="h-11 rounded-xl border border-white/20 bg-white/10 pl-9 pr-3 text-sm text-white outline-none backdrop-blur-sm focus:border-lux-champagne"
              />
            </div>
            <button
              type="button"
              onClick={() => setFecha((f) => desplazarFechaISO(f, 1))}
              className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20"
              aria-label={t("operacion.dia-siguiente")}
            >
              <ChevronRight size={18} />
            </button>
            <button
              type="button"
              onClick={() => setFecha(fechaHoyISO())}
              className="h-11 rounded-xl border border-lux-champagne/50 bg-white/10 px-3 text-xs font-bold uppercase tracking-wider text-lux-champagne-soft backdrop-blur-sm transition-colors hover:bg-white/20"
            >
              {t("comando.hoy")}
            </button>
            <ToggleVistaItinerario
              vista={vista}
              onCambiar={setVista}
              tourId="operacion-toggle-vista"
            />
          </>
        }
      />

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="surface card-luxury-hover rounded-xl px-3 py-2.5 flex items-center gap-3">
          <Anchor size={18} className="text-blue-400" />
          <div>
            <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">{t("comando.salidas")}</p>
            <p className="text-white font-bold">{salidas.length}</p>
          </div>
        </div>
        <div className="surface card-luxury-hover rounded-xl px-3 py-2.5 flex items-center gap-3">
          <CircleDollarSign size={18} className="text-emerald-400" />
          <div>
            <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
              {t("comando.pendiente-cobro")}
            </p>
            <p className="text-white font-bold">{formatearEuros(totalPendiente)}</p>
          </div>
        </div>
      </div>

      <EscanerQrEmbarque onValidado={() => void cargarSalidas()} />

      {vista === "calendario" ? (
        <ItinerarioCalendar
          eventos={eventosItinerario}
          cargando={cargandoCalendario}
          onRangoCambio={(inicio, fin) => void cargarRangoCalendario(inicio, fin)}
          onVerDia={(dia) => {
            setFecha(dia);
            setVista("lista");
          }}
          tourId="itinerario-operacion"
          vacio={t("operacion.sin-salidas-rango")}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {cargando ? (
          <div className="xl:col-span-2 surface rounded-2xl p-8 text-center text-slate-400">
            <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> {t("operacion.cargando-salidas")}
          </div>
        ) : salidas.length === 0 ? (
          <div className="xl:col-span-2 surface rounded-2xl p-8 text-center text-slate-400">
            {t("operacion.sin-salidas-dia")} {fecha}.
          </div>
        ) : (
          salidas.map((salida) => {
            const pendiente = Number(salida.pendiente_cobro ?? 0);
            const elegida = seleccion[salida.reserva_id];
            const usuarioSeleccionado = elegida?.usuarioId ?? '';
            const puestoSeleccionado = elegida?.puesto ?? 'capitán';

            return (
              <motion.article
                key={salida.reserva_id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                className="bg-white/5 backdrop-blur-xl border border-white/10 rounded-2xl p-5 space-y-4 shadow-xl"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-lg font-bold text-white flex items-center gap-2">
                      <Clock size={16} className="text-blue-400" />
                      {formatearFranja(salida)}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">{salida.clave_franja}</p>
                  </div>
                  <span
                    className={`text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border ${colorEstado(salida.estado)}`}
                  >
                    {etiquetaEstadoOperacion(salida.estado)}
                  </span>
                </div>

                <div className="flex items-center gap-2 text-sm">
                  <Anchor size={16} className="text-blue-400 shrink-0" />
                  <span className="text-white font-semibold">{salida.barco_nombre ?? t("comun.barco")}</span>
                  {salida.barco_empresa && (
                    <span className="text-slate-500 text-xs">· {salida.barco_empresa}</span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                  <div className="surface rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
                      {t("operacion.titular")}
                    </p>
                    <p className="text-white font-medium mt-1">{salida.titular ?? t("operacion.sin-titular")}</p>
                  </div>
                  <div className="surface rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold flex items-center gap-1">
                      <Users size={12} /> {t("operacion.pasajeros")}
                    </p>
                    <p className="text-white font-medium mt-1">{salida.pasajeros ?? 0}</p>
                  </div>
                  <div className="surface rounded-xl p-3 sm:col-span-2">
                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold flex items-center gap-1">
                      <Coins size={12} /> {t("operacion.extras")}
                    </p>
                    <p className="text-white font-medium mt-1">{salida.extras ?? t("operacion.sin-extras")}</p>
                  </div>
                </div>

                <div className="surface rounded-xl p-3 text-sm space-y-1">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
                    {t("operacion.equipo-asignado")}
                  </p>
                  <p className="text-white">
                    <span className="text-slate-400">{t("operacion.capitan")}:</span>{' '}
                    {salida.capitan ?? t("operacion.sin-asignar")}
                  </p>
                  <p className="text-white">
                    <span className="text-slate-400">{t("operacion.tripulacion")}:</span>{' '}
                    {salida.tripulacion ?? t("operacion.sin-asignar")}
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 surface rounded-xl p-3">
                  <div>
                    <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">
                      {t("comando.pendiente-cobro")}
                    </p>
                    <p className="text-xl font-bold text-emerald-400">{formatearEuros(pendiente)}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {METODOS_COBRO_SALDO.map((metodo) => (
                      <button
                        key={metodo.valor}
                        type="button"
                        onClick={() => void handleCobrar(salida, metodo.valor)}
                        disabled={cobrando === salida.reserva_id || pendiente <= 0}
                        className="text-xs font-semibold px-3 py-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors disabled:opacity-40 flex items-center gap-1"
                      >
                        {cobrando === salida.reserva_id ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <CreditCard size={14} />
                        )}
                        {metodo.etiqueta}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    data-seccion-tour="checkin-operacion"
                    type="button"
                    onClick={() => setCheckIn(salida)}
                    className="bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                  >
                    <Check size={16} /> {t("operacion.check-in")}
                  </button>
                  <button
                    data-seccion-tour="contratiempos-operacion"
                    type="button"
                    onClick={() => setIncidenciaPara(salida)}
                    className="bg-amber-500/15 text-amber-200 border border-amber-500/30 hover:bg-amber-500 hover:text-[#0f172a] font-semibold py-2.5 rounded-xl transition-colors flex items-center justify-center gap-2"
                  >
                    <AlertTriangle size={16} /> {t("operacion.reportar-incidencia")}
                  </button>
                </div>

                <div data-seccion-tour="asignacion-trabajador" className="pt-3 border-t border-white/10 space-y-2">
                  <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold flex items-center gap-1">
                    <UserPlus size={12} /> {t("operacion.asignar-trabajador")}
                  </p>

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={usuarioSeleccionado}
                      onChange={(e) =>
                        actualizarSeleccion(salida.reserva_id, { usuarioId: e.target.value })
                      }
                      className="flex-1 bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                    >
                      <option value="">{t("operacion.elige-trabajador")}</option>
                      {trabajadores.map((trabajador) => (
                        <option key={trabajador.id} value={trabajador.id}>
                          {trabajador.nombre}
                          {trabajador.puesto ? ` · ${trabajador.puesto}` : ''}
                        </option>
                      ))}
                    </select>
                    <select
                      value={puestoSeleccionado}
                      onChange={(e) =>
                        actualizarSeleccion(salida.reserva_id, {
                          puesto: e.target.value as PuestoOperacion,
                        })
                      }
                      className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                    >
                      {PUESTOS_OPERACION.map((puesto) => (
                        <option key={puesto} value={puesto}>
                          {puesto}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAsignar(salida)}
                      disabled={asignando === salida.reserva_id}
                      className="bg-white/10 hover:bg-white/20 text-white text-sm font-semibold px-4 py-2 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
                    >
                      {asignando === salida.reserva_id ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <UserPlus size={14} />
                      )}
                      {t("operacion.asignar")}
                    </button>
                  </div>

                  {/* Tripulación múltiple THE TRIBE (0033/0035): estado React, sin DOM. */}
                  <div className="mt-3 space-y-2" data-seccion-tour="tripulacion-multiple">
                    <div className="flex items-center justify-between">
                      <p className="text-[10px] uppercase tracking-widest text-slate-500 font-bold">{t("operacion.tripulacion")}</p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
                      <select
                        aria-label={t("operacion.tripulacion-adicional")}
                        value={seleccionTripulacion[salida.reserva_id]?.usuarioId ?? ''}
                        onChange={(e) =>
                          actualizarSeleccionTripulacion(salida.reserva_id, { usuarioId: e.target.value })
                        }
                        className="flex-1 bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                      >
                        <option value="">{t("operacion.tripulacion-adicional")}</option>
                        {trabajadores.map((tr) => (
                          <option key={tr.id} value={tr.id}>{tr.nombre}</option>
                        ))}
                      </select>
                      <select
                        aria-label={t("operacion.tripulacion")}
                        value={seleccionTripulacion[salida.reserva_id]?.rol ?? 'marinero'}
                        onChange={(e) =>
                          actualizarSeleccionTripulacion(salida.reserva_id, {
                            rol: e.target.value as RolTripulacionSalida,
                          })
                        }
                        className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                      >
                        {ROLES_TRIPULACION_SALIDA.map((rol) => (
                          <option key={rol} value={rol}>
                            {t(
                              rol === 'marinero'
                                ? "operacion.rol-marinero"
                                : rol === 'azafata'
                                  ? "operacion.rol-azafata"
                                  : "operacion.rol-otro"
                            )}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleAsignarTripulacion(salida)}
                      disabled={tripulacionAsignando === salida.reserva_id}
                      className="text-xs font-semibold px-3 py-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-600 hover:text-white transition-colors disabled:opacity-50 flex items-center gap-1"
                    >
                      {tripulacionAsignando === salida.reserva_id ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <UserPlus size={14} />
                      )}
                      {t("operacion.anadir-tripulante")}
                    </button>
                    {/*
                      Tripulantes ya guardados: operacion_salidas() devuelve el texto
                      "Nombre (rol)"; aquí se ofrecen accesos de quitar por trabajador
                      cuando está en la lista cargada (evita parsear nombres).
                    */}
                    {salida.tripulacion && (
                      <div className="flex flex-wrap gap-1.5">
                        {trabajadores
                          .filter((tr) => salida.tripulacion?.includes(tr.nombre))
                          .map((tr) => (
                            <button
                              key={tr.id}
                              type="button"
                              disabled={tripulacionQuitando === `${salida.reserva_id}:${tr.id}`}
                              onClick={() => void handleQuitarTripulacion(salida.reserva_id, tr.id)}
                              className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-600 hover:text-white transition-colors disabled:opacity-50"
                              aria-label={`${t("operacion.quitar-tripulante")} ${tr.nombre}`}
                            >
                              {tr.nombre}
                              <X size={12} />
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                </div>
              </motion.article>
            );
          })
        )}
        </div>
      )}

      {checkIn && (
        <CheckInModal
          reservaId={checkIn.reserva_id}
          titulo={`${checkIn.barco_nombre ?? t("comun.barco")} · ${formatearFranja(checkIn)} · ${
            checkIn.titular ?? t("operacion.sin-titular")
          }`}
          onClose={() => setCheckIn(null)}
          onDone={() => void cargarSalidas()}
        />
      )}

      {incidenciaPara && (
        <ReportarIncidenciaModal
          reservaId={incidenciaPara.reserva_id}
          titulo={`${incidenciaPara.barco_nombre ?? t("comun.barco")} · ${formatearFranja(
            incidenciaPara
          )} · ${incidenciaPara.titular ?? t("operacion.sin-titular")}`}
          onClose={() => setIncidenciaPara(null)}
          onDone={() => {
            toast.success('Incidencia reportada: agencia y armador han sido avisados.');
            void cargarSalidas();
          }}
        />
      )}
    </div>
  );
}
