"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import {
  AlertTriangle,
  Anchor,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Coins,
  CreditCard,
  Link2,
  LoaderCircle,
  QrCode,
  Sailboat,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import {
  cobrarSaldoManual,
  guardarMetodoCobroTrabajador,
  registrarPropinaCapitan,
} from "@/app/actions/operacion";
import CheckInModal from "@/app/dashboard/components/CheckInModal";
import ReportarIncidenciaModal from "@/app/dashboard/components/ReportarIncidenciaModal";
import EscanerQrEmbarque from "@/app/dashboard/components/EscanerQrEmbarque";
import PageHeaderNautico from "@/app/dashboard/components/PageHeaderNautico";
import ChecklistReserva from "@/app/dashboard/components/ChecklistReserva";
import CierreInventarioCapitan, {
  type SalidaInventario,
} from "@/app/dashboard/capitan/CierreInventarioCapitan";
import { useIdioma } from "@/app/dashboard/components/IdiomaProvider";
import ItinerarioCalendar, {
  ToggleVistaItinerario,
  type EventoItinerario,
  type VistaItinerario,
} from "@/app/dashboard/components/ItinerarioCalendar";
import {
  METODOS_COBRO_SALDO,
  desplazarFechaISO,
  fechaHoyISO,
  formatearEuros,
  formatearFranja,
  type MetodoCobroSaldo,
  type SalidaOperacion,
} from "@/utils/operacion";

/**
 * Vista capitán móvil-first (v3 §3.2 y §10).
 *
 * Muestra solo lo que necesita el trabajador: sus salidas asignadas, el pendiente
 * de cobro de la salida, el check-in con firma, su registro privado de propinas y
 * el QR/link de propinas con su propio método de cobro. Nunca precios, comisiones
 * ni márgenes (v3 §3.2).
 */

type MetodoCobro = { id: string; tipo: string; url: string | null };

function colorEstado(estado: string): string {
  switch (estado) {
    case 'confirmada':
      return 'bg-blue-500/10 text-blue-400 border-blue-500/20';
    case 'en_curso':
      return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
    case 'completada':
    case 'pagada':
      return 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20';
    default:
      return 'bg-slate-500/10 text-slate-300 border-slate-500/20';
  }
}

export default function CapitanPage() {
  const { t, tTexto } = useIdioma();
  const etiquetaEstadoCapitan = (estado: string): string => {
    switch (estado) {
      case "confirmada": return t("estado.confirmada");
      case "en_curso": return t("estado.en_curso");
      case "completada": return t("estado.completada");
      case "pagada": return t("estado.pagada");
      default: return tTexto(estado.replace("_", " "));
    }
  };
  const supabase = useMemo(() => createClient(), []);

  const [fecha, setFecha] = useState(() => fechaHoyISO());
  const [salidas, setSalidas] = useState<SalidaOperacion[]>([]);
  const [metodos, setMetodos] = useState<MetodoCobro[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cobrando, setCobrando] = useState<string | null>(null);
  const [checkIn, setCheckIn] = useState<SalidaOperacion | null>(null);
  const [incidenciaPara, setIncidenciaPara] = useState<SalidaOperacion | null>(null);

  // Vista del itinerario: lista del día o calendario mes/semana (Fase 4).
  const [vista, setVista] = useState<VistaItinerario>("lista");
  const [salidasCalendario, setSalidasCalendario] = useState<SalidaOperacion[]>([]);
  const [cargandoCalendario, setCargandoCalendario] = useState(false);

  const [propinaPara, setPropinaPara] = useState<SalidaOperacion | null>(null);
  const [importePropina, setImportePropina] = useState("");
  const [notasPropina, setNotasPropina] = useState("");
  const [guardandoPropina, setGuardandoPropina] = useState(false);

  const [tipoMetodo, setTipoMetodo] = useState("PayPal");
  const [urlMetodo, setUrlMetodo] = useState("");
  const [guardandoMetodo, setGuardandoMetodo] = useState(false);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true` y al
  // cambiar de fecha el efecto recarga sin setState síncrono en su cuerpo.
  const cargarSalidas = useCallback(async () => {
    setError(null);

    const { data, error: rpcError } = await supabase.rpc('operacion_salidas', {
      p_fecha: fecha,
      p_solo_asignadas: true,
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
   * Salidas asignadas en todo el rango visible del calendario (mes o semana).
   * Se pide `operacion_salidas` día a día en lotes de 7 llamadas en paralelo.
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
              supabase.rpc('operacion_salidas', { p_fecha: dia, p_solo_asignadas: true })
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

  // Itinerario del capitán: sin precios, comisiones ni márgenes (v3 §3.2).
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
        empresa: null,
        detalle: null,
        importe: null,
      })),
    [salidasCalendario]
  );

  useEffect(() => {
    const cargarMetodos = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data: perfil } = await supabase
        .from('usuarios')
        .select('id')
        .eq('auth_id', user.id)
        .maybeSingle();

      if (!perfil) return;

      const { data } = await supabase
        .from('metodos_cobro_trabajador')
        .select('id, tipo, url')
        .eq('usuario_id', perfil.id)
        .order('created_at', { ascending: true });

      setMetodos(data ?? []);
    };

    void cargarMetodos();
  }, [supabase]);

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

  const abrirPropina = (salida: SalidaOperacion) => {
    setPropinaPara(salida);
    setImportePropina('');
    setNotasPropina('');
  };

  const handlePropina = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!propinaPara) return;

    const importe = Number(importePropina.replace(',', '.'));
    if (!Number.isFinite(importe) || importe <= 0) {
      toast.warning('Indica un importe de propina mayor que cero.');
      return;
    }

    setGuardandoPropina(true);
    const resultado = await registrarPropinaCapitan({
      reservaId: propinaPara.reserva_id,
      importe,
      notas: notasPropina,
    });
    setGuardandoPropina(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(
      `Propina de ${formatearEuros(resultado.data.importe)} registrada (solo tú la ves).`
    );
    setPropinaPara(null);
  };

  const handleMetodo = async (evento: React.FormEvent) => {
    evento.preventDefault();

    if (urlMetodo.trim() === '') {
      toast.warning('Pega el enlace de tu método de cobro.');
      return;
    }

    setGuardandoMetodo(true);
    const resultado = await guardarMetodoCobroTrabajador({ tipo: tipoMetodo, url: urlMetodo });
    setGuardandoMetodo(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success('Método de cobro guardado: ya puedes mostrar tu QR de propinas.');
    setUrlMetodo('');
    setMetodos((prev) => {
      const resto = prev.filter((m) => m.tipo !== resultado.data.tipo);
      return [
        ...resto,
        { id: resultado.data.metodoId, tipo: resultado.data.tipo, url: resultado.data.url },
      ];
    });
  };

  // Brief v1.0 (0044): opciones del cierre de inventario (una por salida del día).
  const salidasInventario: SalidaInventario[] = salidas.map((salida) => ({
    reservaId: salida.reserva_id,
    etiqueta: `${formatearFranja(salida)} · ${salida.barco_nombre ?? "Barco"} · ${
      salida.titular ?? "Cliente"
    }`,
    barcoNombre: salida.barco_nombre ?? null,
    pasajeros: Number(salida.pasajeros ?? 0),
  }));

  const totalPendiente = salidas.reduce(
    (acc, salida) => acc + Number(salida.pendiente_cobro ?? 0),
    0
  );

  return (
    <div className="max-w-md mx-auto space-y-5 pb-10">
      <PageHeaderNautico
        eyebrow="Vista capitán"
        titulo="Mi día"
        subtitulo="Tus salidas asignadas. Solo ves el pendiente de cobro de cada salida."
        icono={Sailboat}
        compacto
      />

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setFecha((f) => desplazarFechaISO(f, -1))}
          className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
          aria-label={t("operacion.dia-anterior")}
        >
          <ChevronLeft size={18} />
        </button>
        <div className="relative flex-1">
          <CalendarDays
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none"
          />
          <input
            type="date"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className="w-full bg-white/5 text-white pl-9 pr-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
          />
        </div>
        <button
          type="button"
          onClick={() => setFecha((f) => desplazarFechaISO(f, 1))}
          className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 border border-white/10"
          aria-label={t("operacion.dia-siguiente")}
        >
          <ChevronRight size={18} />
        </button>
        <button
          type="button"
          onClick={() => setFecha(fechaHoyISO())}
          className="px-3 py-2 rounded-lg text-sm font-medium bg-blue-600/20 text-blue-300 border border-blue-500/30"
        >
          {t("comando.hoy")}
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <ToggleVistaItinerario vista={vista} onCambiar={setVista} tourId="capitan-toggle-vista" />
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          {t("capitan.itinerario")}
        </p>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-3 rounded-xl text-sm">
          Error: {error}
        </div>
      )}

      <div data-seccion-tour="cobro-saldo" className="surface rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm text-slate-300">
          <CircleDollarSign size={18} className="text-emerald-400" />
          {t("comando.pendiente-cobro")}
        </div>
        <p className="text-lg font-bold text-emerald-400">{formatearEuros(totalPendiente)}</p>
      </div>

      <EscanerQrEmbarque onValidado={() => void cargarSalidas()} />

      <CierreInventarioCapitan salidas={salidasInventario} />

      {vista === "calendario" ? (
        <ItinerarioCalendar
          eventos={eventosItinerario}
          cargando={cargandoCalendario}
          onRangoCambio={(inicio, fin) => void cargarRangoCalendario(inicio, fin)}
          onVerDia={(dia) => {
            setFecha(dia);
            setVista("lista");
          }}
          tourId="itinerario-capitan"
          vacio={t("capitan.sin-salidas-rango")}
        />
      ) : cargando ? (
        <div className="surface rounded-2xl p-6 text-center text-slate-400 text-sm">
          <LoaderCircle className="animate-spin mx-auto mb-2" size={20} /> {t("capitan.cargando-salidas")}
        </div>
      ) : salidas.length === 0 ? (
        <div className="surface rounded-2xl p-6 text-center text-slate-400 text-sm">
          {t("capitan.sin-salidas-dia")} {fecha}.
        </div>
      ) : (
        salidas.map((salida) => {
          const pendiente = Number(salida.pendiente_cobro ?? 0);

          return (
            <article
              key={salida.reserva_id}
              className="card-luxury card-luxury-hover rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="font-bold text-white text-lg leading-tight">
                    {formatearFranja(salida)}
                  </p>
                  <p className="text-xs text-slate-400">{salida.clave_franja}</p>
                </div>
                <span
                  className={`text-[10px] font-bold uppercase tracking-wider px-2 py-1 rounded-full border ${colorEstado(salida.estado)}`}
                >
                  {etiquetaEstadoCapitan(salida.estado)}
                </span>
              </div>

              <div className="flex items-center gap-2 text-sm">
                <Anchor size={15} className="text-blue-400 shrink-0" />
                <span className="text-white font-semibold">{salida.barco_nombre ?? t("comun.barco")}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                  <p className="text-slate-500 uppercase tracking-wider text-[9px] font-bold">
                    {t("operacion.titular")}
                  </p>
                  <p className="text-white mt-0.5">{salida.titular ?? t("operacion.sin-titular")}</p>
                </div>
                <div className="bg-white/5 border border-white/10 rounded-lg p-2">
                  <p className="text-slate-500 uppercase tracking-wider text-[9px] font-bold flex items-center gap-1">
                    <Users size={10} /> {t("operacion.pasajeros")}
                  </p>
                  <p className="text-white mt-0.5">{salida.pasajeros ?? 0}</p>
                </div>
                <div className="bg-white/5 border border-white/10 rounded-lg p-2 col-span-2">
                  <p className="text-slate-500 uppercase tracking-wider text-[9px] font-bold flex items-center gap-1">
                    <Coins size={10} /> {t("operacion.extras")}
                  </p>
                  <p className="text-white mt-0.5">{salida.extras ?? t("operacion.sin-extras")}</p>
                </div>
              </div>

              {/* THE TRIBE 0036: preparación del día anterior (solo tripulación asignada) */}
              <ChecklistReserva reservaId={salida.reserva_id} oscura tourId="checklist-capitan" />

              <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-3 flex items-center justify-between">
                <span className="text-xs text-slate-300">{t("comando.pendiente-cobro")}</span>
                <span className="font-bold text-emerald-400">{formatearEuros(pendiente)}</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {METODOS_COBRO_SALDO.map((metodo) => (
                  <button
                    key={metodo.valor}
                    type="button"
                    onClick={() => void handleCobrar(salida, metodo.valor)}
                    disabled={cobrando === salida.reserva_id || pendiente <= 0}
                    className="text-xs font-semibold px-3 py-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-300 disabled:opacity-40 flex items-center justify-center gap-1"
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

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCheckIn(salida)}
                  className="text-xs font-semibold px-3 py-2.5 rounded-lg bg-blue-600 text-white flex items-center justify-center gap-1"
                >
                  <Check size={14} /> {t("capitan.check-in")}
                </button>
                <button
                  type="button"
                  onClick={() => abrirPropina(salida)}
                  className="text-xs font-semibold px-3 py-2.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center justify-center gap-1"
                >
                  <Coins size={14} /> {t("capitan.propina")}
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIncidenciaPara(salida)}
                className="w-full text-xs font-semibold px-3 py-2.5 rounded-lg bg-rose-500/10 text-rose-300 border border-rose-500/30 flex items-center justify-center gap-1"
              >
                <AlertTriangle size={14} /> {t("operacion.reportar-incidencia")}
              </button>
            </article>
          );
        })
      )}

      <section data-seccion-tour="propinas-capitan" className="card-luxury card-luxury-hover rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <WalletCards size={18} className="text-amber-300" />
          <h2 className="font-bold text-white text-sm">{t("capitan.propinas-tarjeta")}</h2>
        </div>
        <p className="text-[11px] text-slate-400 leading-snug">
          {t("capitan.propinas-descripcion")}
        </p>

        {metodos.length === 0 ? (
          <p className="text-xs text-slate-500 italic">
            {t("capitan.sin-metodo")}
          </p>
        ) : (
          <div className="space-y-3">
            {metodos.map((metodo) => (
              <div
                key={metodo.id}
                className="bg-[#0b1120] border border-white/10 rounded-xl p-3 flex items-center gap-3"
              >
                {metodo.url ? (
                  <Image
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=120x120&data=${encodeURIComponent(
                      metodo.url
                    )}`}
                    alt={`QR de propinas (${metodo.tipo})`}
                    width={84}
                    height={84}
                    className="rounded-lg bg-white p-1"
                  />
                ) : (
                  <div className="w-[84px] h-[84px] rounded-lg bg-white/5 flex items-center justify-center text-slate-500">
                    <QrCode size={28} />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-white font-semibold text-sm">{metodo.tipo}</p>
                  {metodo.url && (
                    <a
                      href={metodo.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-blue-400 hover:text-blue-300 break-all flex items-center gap-1 mt-1"
                    >
                      <Link2 size={12} className="shrink-0" /> {metodo.url}
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleMetodo} className="space-y-2 pt-2 border-t border-white/10">
          <div className="grid grid-cols-2 gap-2">
            <select
              value={tipoMetodo}
              onChange={(e) => setTipoMetodo(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            >
              {['PayPal', 'Revolut', 'Stripe', 'Bizum', 'Otro'].map((tipo) => (
                <option key={tipo} value={tipo}>
                  {tipo}
                </option>
              ))}
            </select>
            <input
              type="url"
              placeholder="https://..."
              value={urlMetodo}
              onChange={(e) => setUrlMetodo(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            />
          </div>
          <button
            type="submit"
            disabled={guardandoMetodo}
            className="w-full bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 font-semibold py-2 rounded-lg text-xs transition-colors disabled:opacity-50 flex items-center justify-center gap-1"
          >
            {guardandoMetodo ? (
              <LoaderCircle size={14} className="animate-spin" />
            ) : (
              <QrCode size={14} />
            )}
            {t("capitan.guardar-metodo")}
          </button>
        </form>
      </section>

      {checkIn && (
        <CheckInModal
          reservaId={checkIn.reserva_id}
          titulo={`${checkIn.barco_nombre ?? t("comun.barco")} · ${formatearFranja(checkIn)}`}
          onClose={() => setCheckIn(null)}
          onDone={() => void cargarSalidas()}
        />
      )}

      {incidenciaPara && (
        <ReportarIncidenciaModal
          reservaId={incidenciaPara.reserva_id}
          titulo={`${incidenciaPara.barco_nombre ?? t("comun.barco")} · ${formatearFranja(incidenciaPara)}`}
          onClose={() => setIncidenciaPara(null)}
          onDone={() => {
            toast.success('Incidencia reportada: agencia y armador han sido avisados.');
            void cargarSalidas();
          }}
        />
      )}

      {propinaPara && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4">
          <form
            onSubmit={handlePropina}
            className="w-full sm:max-w-sm bg-[#0f172a] border border-white/10 rounded-t-2xl sm:rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Coins size={18} className="text-amber-300" /> {t("capitan.propina-efectivo")}
                </h2>
                <p className="text-xs text-slate-400 mt-1">
                  {propinaPara.barco_nombre ?? t("comun.barco")} · {formatearFranja(propinaPara)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPropinaPara(null)}
                className="text-slate-400 hover:text-white"
                aria-label="Cerrar"
              >
                <X size={22} />
              </button>
            </div>

            <div className="space-y-2">
              <input
                type="number"
                min="0"
                step="0.01"
                required
                placeholder={t("capitan.importe")}
                value={importePropina}
                onChange={(e) => setImportePropina(e.target.value)}
                className="w-full bg-[#0b1120] text-white px-3 py-2.5 rounded-lg text-sm border border-white/10 outline-none focus:border-amber-400"
              />
              <input
                type="text"
                placeholder={t("capitan.nota-opcional")}
                value={notasPropina}
                onChange={(e) => setNotasPropina(e.target.value)}
                className="w-full bg-[#0b1120] text-white px-3 py-2.5 rounded-lg text-sm border border-white/10 outline-none focus:border-amber-400"
              />
              <p className="text-[11px] text-slate-500 leading-snug">
                {t("capitan.propinas-privadas-nota")}
              </p>
            </div>

            <button
              type="submit"
              disabled={guardandoPropina}
              className="w-full bg-amber-500 hover:bg-amber-400 text-slate-900 font-bold py-2.5 rounded-lg transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {guardandoPropina ? (
                <LoaderCircle size={16} className="animate-spin" />
              ) : (
                <Coins size={16} />
              )}
              {t("capitan.registrar-propina")}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
