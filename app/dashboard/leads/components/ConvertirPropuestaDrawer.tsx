'use client';

import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Bot, Copy, LoaderCircle, Ship, Sparkles, Wand2, X } from 'lucide-react';
import { createClient } from '@/utils/client';
import { consultarBarcosDisponibles } from '@/app/actions/disponibilidad';
import { consultarFranjasDisponibles } from '@/app/actions/franjas';
import {
  convertirLeadAPropuesta,
  sugerirPropuestaParaLead,
} from '@/app/actions/leads';
import { FRANJAS_POR_DEFECTO, formatearClaveFranja, ordenarFranjasPorHora, type FranjaHoraria } from '@/utils/franjas';
import { franjaDePreferencia, type ConversionLeadResultado } from '@/utils/leads';
import { calculateFinalPrice, findApplicableRate, type Rate } from '@/utils/pricing';
import type { Database } from '@/utils/database.types';

/**
 * Conversión asistida Lead → Propuesta (v3 §3.3 y §5.2 pasos 2–3).
 *
 * El agente puede hacerlo **a mano** en cualquier momento o pedir una
 * **sugerencia** que solo rellena los campos: nada se guarda hasta pulsar
 * “Crear propuesta y bloquear TBC”.
 */

type Lead = Database['public']['Tables']['leads']['Row'];
type BarcoOpcion = { id: string; nombre: string; capacidad: number; precioBase: number };

const LABEL = 'mb-1.5 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500';
const CAMPO =
  'min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea';

export default function ConvertirPropuestaDrawer({
  lead,
  onClose,
  onConverted,
}: {
  lead: Lead;
  onClose: () => void;
  onConverted: () => void | Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);

  const [fecha, setFecha] = useState(lead.fecha ?? '');
  const [franja, setFranja] = useState(() =>
    franjaDePreferencia(lead.duracion, FRANJAS_POR_DEFECTO)
  );
  const [barcoId, setBarcoId] = useState('');
  const [precioBase, setPrecioBase] = useState('');
  const [margen, setMargen] = useState('');
  const [mensaje, setMensaje] = useState('');

  const [franjas, setFranjas] = useState<FranjaHoraria[]>(FRANJAS_POR_DEFECTO);
  const [barcos, setBarcos] = useState<BarcoOpcion[]>([]);
  // Portadas reales de la flota (bucket `barcos-media`) para el selector visual.
  const [portadas, setPortadas] = useState<Record<string, string | null>>({});
  const [tarifas, setTarifas] = useState<Rate[]>([]);
  const [cargandoBarcos, setCargandoBarcos] = useState(false);
  const [sugiriendo, setSugiriendo] = useState(false);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [exito, setExito] = useState<ConversionLeadResultado | null>(null);

  useEffect(() => {
    let activo = true;
    void (async () => {
      const { data } = await supabase
        .from('tarifas')
        .select('*, temporadas (name, start_date, end_date)');
      if (activo) setTarifas((data ?? []) as Rate[]);
    })();
    return () => {
      activo = false;
    };
  }, [supabase]);

  // Portada de cada barco visible bajo RLS (galería del armador, Fase 5).
  useEffect(() => {
    let activo = true;
    const cargarPortadas = async () => {
      const { data } = await supabase.from("barcos").select("id, imagenes");
      if (!activo || !data) return;
      const mapa: Record<string, string | null> = {};
      data.forEach((barco) => {
        mapa[barco.id] = barco.imagenes?.[0] ?? null;
      });
      setPortadas(mapa);
    };
    cargarPortadas();
    return () => {
      activo = false;
    };
  }, [supabase]);

  // Sin fecha o franja no hay flota que consultar: la lista se vacía en el
  // render derivando desde el estado (sin reset síncrono en el efecto).
  const barcosVisibles = useMemo(
    () => (fecha && franja ? barcos : []),
    [fecha, franja, barcos]
  );
  const cargandoBarcosVisible = fecha && franja ? cargandoBarcos : false;

  // Flota autorizada por los acuerdos y libre en esa fecha + franja.
  useEffect(() => {
    let activo = true;
    if (!fecha || !franja) {
      return () => {
        activo = false;
      };
    }

    const cargar = async () => {
      setCargandoBarcos(true);
      setAviso(null);
      const resultado = await consultarBarcosDisponibles({ fecha, claveFranja: franja });
      if (!activo) return;

      if (resultado.ok) {
        setBarcos(
          resultado.data.map((barco) => ({
            id: barco.barco_id,
            nombre: barco.nombre,
            capacidad: Number(barco.capacidad) || 0,
            precioBase: Number(barco.precio_base) || 0,
          }))
        );
      } else {
        // Sin motor de disponibilidad se ofrece la flota visible bajo RLS; el
        // TBC real se comprueba al crear la propuesta.
        const { data } = await supabase
          .from('barcos')
          .select('id, nombre, capacidad, precio_base')
          .eq('activo', true)
          .order('capacidad', { ascending: true });
        if (!activo) return;
        setBarcos(
          (data ?? []).map((barco) => ({
            id: barco.id,
            nombre: barco.nombre,
            capacidad: Number(barco.capacidad) || 0,
            precioBase: Number(barco.precio_base) || 0,
          }))
        );
        setAviso(
          'No se pudo verificar la disponibilidad: revisa la franja. El bloqueo TBC se intentará al crear la propuesta.'
        );
      }
      setCargandoBarcos(false);
    };

    cargar();
    return () => {
      activo = false;
    };
  }, [fecha, franja, supabase]);

  // Sin barco elegido mandan las franjas por defecto (derivado en el render).
  const franjasVisibles = barcoId ? franjas : FRANJAS_POR_DEFECTO;

  // Franjas reales del armador del barco elegido (catálogo como respaldo).
  useEffect(() => {
    let activo = true;
    if (!barcoId) {
      return () => {
        activo = false;
      };
    }

    const cargar = async () => {
      // La fecha resuelve el tramo de temporada vigente (temporada_tramos 2027)
      // en lugar del catálogo general de franjas.
      const resultado = await consultarFranjasDisponibles({ barcoId, fecha });
      if (!activo) return;
      const lista = resultado.ok && resultado.data.length > 0 ? resultado.data : FRANJAS_POR_DEFECTO;
      const ordenadas = ordenarFranjasPorHora(lista);
      setFranjas(ordenadas);
      // La franja elegida puede venir del catálogo o de una fecha anterior: si
      // no existe en el tramo/franjas reales del barco, se mueve a la primera
      // disponible para no crear la propuesta con una franja obsoleta.
      setFranja((actual) =>
        actual && ordenadas.some((opcion) => opcion.clave === actual)
          ? actual
          : (ordenadas[0]?.clave ?? actual)
      );
    };

    cargar();
    return () => {
      activo = false;
    };
  }, [barcoId, fecha]);

  // Precio base sugerido desde la tarifa de temporada real del armador.
  const precioSugerido = useMemo(() => {
    if (!barcoId || !fecha || !franja) return null;
    const tarifa = findApplicableRate(tarifas, barcoId, fecha, franja);
    if (tarifa) {
      return (
        Math.round(
          calculateFinalPrice(Number(tarifa.price), Number(tarifa.discount_pct ?? 0)) * 100
        ) / 100
      );
    }
    return barcosVisibles.find((barco) => barco.id === barcoId)?.precioBase ?? null;
  }, [barcoId, fecha, franja, tarifas, barcosVisibles]);

  const elegirBarco = (id: string) => {
    setBarcoId(id);
    if (precioBase) return;
    const tarifa = findApplicableRate(tarifas, id, fecha, franja);
    const precio = tarifa
      ? Math.round(calculateFinalPrice(Number(tarifa.price), Number(tarifa.discount_pct ?? 0)) * 100) /
        100
      : barcosVisibles.find((barco) => barco.id === id)?.precioBase;
    if (precio) setPrecioBase(String(precio));
  };

  const sugerirConIA = async () => {
    setSugiriendo(true);
    setError(null);
    setAviso(null);

    const resultado = await sugerirPropuestaParaLead({ leadId: lead.id });
    if (!resultado.ok) {
      setError(resultado.error);
      setSugiriendo(false);
      return;
    }

    const sugerencia = resultado.data;
    setFecha(sugerencia.fecha);
    setFranja(sugerencia.claveFranja);
    setBarcoId(sugerencia.barcoId);
    setBarcos((prev) =>
      prev.some((barco) => barco.id === sugerencia.barcoId)
        ? prev
        : [
            ...prev,
            {
              id: sugerencia.barcoId,
              nombre: sugerencia.barcoNombre,
              capacidad: sugerencia.capacidad ?? 0,
              precioBase: sugerencia.precioBase,
            },
          ]
    );
    setPrecioBase(String(sugerencia.precioBase));
    setMargen(sugerencia.margen ? String(sugerencia.margen) : '');
    setMensaje(sugerencia.mensaje);
    setAviso(
      `Sugerencia ${sugerencia.origen === 'ia' ? 'de IA' : 'automática'} · ${sugerencia.motivo}. Revísala antes de crear la propuesta.`
    );
    setSugiriendo(false);
    toast.success('Sugerencia cargada', {
      description: 'Edita barco, margen y mensaje: todavía no se ha guardado nada.',
    });
  };

  const crear = async () => {
    setError(null);

    const precio = Number(precioBase);
    const margenNumero = Number(margen) || 0;

    if (!fecha) return setError('Indica la fecha del charter.');
    if (!franja) return setError('Elige una franja horaria.');
    if (!barcoId) return setError('Elige un barco de la lista.');
    if (!Number.isFinite(precio) || precio <= 0) {
      return setError('El precio base debe ser mayor que 0.');
    }
    if (!Number.isFinite(margenNumero) || margenNumero < 0) {
      return setError('El margen de agencia no puede ser negativo.');
    }

    setCreando(true);
    const resultado = await convertirLeadAPropuesta({
      leadId: lead.id,
      barcoId,
      fecha,
      claveFranja: franja,
      precioBase: precio,
      margen: margenNumero,
      mensaje,
    });
    setCreando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      return;
    }

    setExito(resultado.data);
    if (resultado.data.aviso) toast.warning(resultado.data.aviso);
    toast.success('Propuesta creada y franja bloqueada en TBC');
    await onConverted();
  };

  const copiar = async (texto: string, mensajeToast: string) => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success(mensajeToast);
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto a mano.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      <button
        type="button"
        aria-label="Cerrar"
        onClick={onClose}
        className="absolute inset-0 bg-lux-navy/40 backdrop-blur-sm"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="convertir-lead-titulo"
        className="relative ml-auto flex h-full w-full max-w-xl flex-col overflow-y-auto bg-white shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-slate-900/8 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="lux-eyebrow text-lux-champagne">Conversión asistida</p>
            <h2
              id="convertir-lead-titulo"
              className="mt-1 font-display text-xl font-semibold tracking-tight text-lux-ink"
            >
              Convertir a propuesta
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              {[lead.first_name, lead.last_name].filter(Boolean).join(' ') || 'Lead'}
              {lead.personas ? ` · ${lead.personas} pax` : ''}
              {lead.duracion ? ` · ${lead.duracion}` : ''}
              {lead.fecha ? ` · ${lead.fecha}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-900/5 hover:text-lux-ink"
            aria-label="Cerrar"
          >
            <X size={18} />
          </button>
        </header>

        {exito ? (
          <div className="space-y-4 px-5 py-5">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-sm font-bold text-emerald-800">
                Propuesta creada · {exito.barcoNombre}
              </p>
              <p className="mt-1 text-xs text-emerald-700">
                {exito.tbcExpiraEl
                  ? `Franja bloqueada en TBC hasta las ${new Date(exito.tbcExpiraEl).toLocaleTimeString(
                      'es-ES',
                      { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }
                    )}.`
                  : 'Franja bloqueada en TBC.'}{' '}
                El cliente ya puede verla y pagar en su portal.
              </p>
            </div>

            <div>
              <p className={LABEL}>Mensaje para el cliente (incluye el enlace)</p>
              <textarea
                readOnly
                rows={8}
                value={exito.mensaje}
                className={`${CAMPO} resize-none bg-slate-50`}
              />
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => copiar(exito.mensaje, 'Mensaje copiado')}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5"
              >
                <Copy size={16} /> Copiar mensaje
              </button>
              <button
                type="button"
                onClick={() => copiar(exito.portalUrl, 'Enlace del portal copiado')}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-lux-ink transition-colors hover:bg-slate-50"
              >
                <Sparkles size={16} /> Copiar enlace
              </button>
            </div>

            <div className="flex flex-col gap-2 border-t border-slate-900/8 pt-4 sm:flex-row">
              <a
                href={`/client/${exito.propuestaId}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-900/12 px-4 py-2.5 text-sm font-semibold text-lux-sea transition-colors hover:bg-lux-turquoise/5"
              >
                Abrir portal del cliente
              </a>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
              >
                Cerrar
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5 px-5 py-5">
            <div className="rounded-2xl border border-slate-900/8 bg-slate-50/70 p-4">
              <p className="flex items-center gap-2 text-xs font-semibold text-lux-ink">
                <Wand2 size={14} className="text-lux-sea" /> Sugerencia opcional
              </p>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
                La IA propone barco disponible, franja, precio real y mensaje. No guarda nada:
                cambia lo que quieras antes de crear.
              </p>
              <button
                type="button"
                onClick={sugerirConIA}
                disabled={sugiriendo || creando}
                className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-lux-turquoise/30 bg-white px-4 py-2.5 text-sm font-semibold text-lux-sea transition-colors hover:bg-lux-turquoise/5 disabled:opacity-50"
              >
                {sugiriendo ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" /> Analizando lead…
                  </>
                ) : (
                  <>
                    <Bot size={16} /> Sugerir con IA
                  </>
                )}
              </button>
            </div>

            {aviso && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-800">
                {aviso}
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="conv-fecha">
                  Fecha del charter
                </label>
                <input
                  id="conv-fecha"
                  type="date"
                  value={fecha}
                  onChange={(e) => setFecha(e.target.value)}
                  className={CAMPO}
                />
              </div>
              <div>
                <label className={LABEL} htmlFor="conv-franja">
                  Franja
                </label>
                <select
                  id="conv-franja"
                  value={franja}
                  onChange={(e) => setFranja(e.target.value)}
                  className={CAMPO}
                >
                  {franjas.every((opcion) => opcion.clave !== franja) && (
                    <option value={franja}>{formatearClaveFranja(franja).horas}</option>
                  )}
                  {franjasVisibles.map((opcion) => {
                    const detalle = formatearClaveFranja(opcion.clave);
                    return (
                      <option key={opcion.id} value={opcion.clave}>
                        {detalle.horas}
                        {detalle.etiqueta ? ` · ${detalle.etiqueta}` : ''}
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            <div>
              <label className={LABEL} htmlFor="conv-barco">
                Barco disponible
              </label>
              <select
                id="conv-barco"
                value={barcoId}
                onChange={(e) => elegirBarco(e.target.value)}
                className={CAMPO}
              >
                <option value="">{cargandoBarcosVisible ? 'Buscando barcos…' : 'Elige un barco'}</option>
                {barcosVisibles.map((barco) => (
                  <option key={barco.id} value={barco.id}>
                    {barco.nombre} · {barco.capacidad} pax · {barco.precioBase} €
                  </option>
                ))}
              </select>

              {barcosVisibles.length > 0 && (
                <div className="custom-scrollbar mt-2 flex gap-2 overflow-x-auto pb-1">
                  {barcosVisibles.map((barco) => {
                    const foto = portadas[barco.id];
                    const activo = barcoId === barco.id;
                    return (
                      <button
                        key={barco.id}
                        type="button"
                        onClick={() => elegirBarco(barco.id)}
                        title={barco.nombre}
                        className={`relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                          activo
                            ? "border-lux-turquoise ring-2 ring-lux-turquoise/30"
                            : "border-slate-900/10 hover:border-lux-champagne/70"
                        }`}
                      >
                        {foto ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={foto}
                            alt={`Portada de ${barco.nombre}`}
                            className="h-full w-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <span className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400">
                            <Ship size={16} />
                          </span>
                        )}
                        <span className="absolute inset-x-0 bottom-0 truncate bg-black/55 px-1 py-0.5 text-[9px] font-semibold text-white">
                          {barco.nombre}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={LABEL} htmlFor="conv-precio">
                  Precio base del barco (€)
                </label>
                <input
                  id="conv-precio"
                  type="number"
                  min={0}
                  step="0.01"
                  value={precioBase}
                  onChange={(e) => setPrecioBase(e.target.value)}
                  className={CAMPO}
                />
                {precioSugerido !== null && Number(precioSugerido) !== Number(precioBase) && (
                  <button
                    type="button"
                    onClick={() => setPrecioBase(String(precioSugerido))}
                    className="mt-1 text-[11px] font-medium text-lux-sea hover:underline"
                  >
                    Usar tarifa del armador: {precioSugerido} €
                  </button>
                )}
              </div>
              <div>
                <label className={LABEL} htmlFor="conv-margen">
                  Margen de agencia (€)
                </label>
                <input
                  id="conv-margen"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="0"
                  value={margen}
                  onChange={(e) => setMargen(e.target.value)}
                  className={CAMPO}
                />
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl border border-slate-900/8 bg-slate-50 px-3 py-2.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
                Total propuesta
              </span>
              <span className="font-display text-2xl font-semibold text-lux-navy">
                {Number(((Number(precioBase) || 0) + (Number(margen) || 0)).toFixed(2))} €
              </span>
            </div>

            <div>
              <label className={LABEL} htmlFor="conv-mensaje">
                Mensaje para el cliente
              </label>
              <textarea
                id="conv-mensaje"
                rows={6}
                value={mensaje}
                onChange={(e) => setMensaje(e.target.value)}
                placeholder="Se enviará por WhatsApp o email. Al crear la propuesta se añade el enlace del portal."
                className={`${CAMPO} resize-none`}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
              >
                {error}
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-slate-900/8 pt-4 sm:flex-row-reverse">
              <button
                type="button"
                onClick={crear}
                disabled={creando}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-3 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:opacity-50"
              >
                {creando ? (
                  <>
                    <LoaderCircle size={16} className="animate-spin" /> Creando propuesta…
                  </>
                ) : (
                  'Crear propuesta y bloquear TBC'
                )}
              </button>
              <button
                type="button"
                onClick={onClose}
                disabled={creando}
                className="inline-flex min-h-11 flex-1 items-center justify-center rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm font-semibold text-lux-ink transition-colors hover:bg-slate-50 disabled:opacity-50"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
