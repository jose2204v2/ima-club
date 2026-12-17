"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { guardarConfigArmador } from "@/app/actions/empresa";
import { tieneTipo } from "@/utils/sesion";
import { formatearEuros } from "@/utils/operacion";
import { TBC_MINUTOS_DEFECTO } from "@/utils/brief-v1";
import { toast } from "sonner";
import { Anchor, CheckCircle2, Clock, FileText, LoaderCircle, Save, Wallet } from "lucide-react";

/**
 * «Condiciones de Reserva y Enganche» del armador (Bloque 2, v3 §5 y §6).
 *
 * Lee y edita `config_armador`:
 *   * `pct_deposito` → **enganche** que paga el cliente en la página de pago
 *     única. Se cobra en el **Stripe del armador**; la plataforma solo retiene
 *     su tasa de servicio como *application fee*.
 *   * `minutos_tbc` → minutos que la franja queda retenida para la agencia.
 *
 * Ningún valor está fijo en el código: `private.lineas_propuesta` y
 * `public.reservar_tbc` leen esta fila.
 */

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

const PRESETS_ENGANCHE = [30, 50, 100] as const;
const IMPORTE_EJEMPLO = 1000;

export default function ConfigArmador() {
  const supabase = useMemo(() => createClient(), []);

  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [pctDeposito, setPctDeposito] = useState("30");
  const [minutosTbc, setMinutosTbc] = useState("30");
  // Texto del contrato a nombre del capitán (Bloque D, `0038`).
  const [plantillaContrato, setPlantillaContrato] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [guardado, setGuardado] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const contexto = await obtenerContextoSesion();
    const empresa = contexto?.empresaActiva ?? null;
    const autorizado = Boolean(contexto?.esAdminPlataforma) || tieneTipo(empresa, "armador");

    setPuedeGestionar(autorizado);
    if (!autorizado || !empresa) {
      setCargando(false);
      return;
    }

    setEmpresaId(empresa.empresaId);

    const { data } = await supabase
      .from("config_armador")
      .select("pct_deposito, minutos_tbc, plantilla_contrato")
      .eq("empresa_id", empresa.empresaId)
      .maybeSingle();

    setPctDeposito(String(Number(data?.pct_deposito ?? 30)));
    // Brief v1.0 (0044/0045): 4320 min = 72 h es el valor por defecto del brief.
    setMinutosTbc(String(Number(data?.minutos_tbc ?? TBC_MINUTOS_DEFECTO)));
    setPlantillaContrato(data?.plantilla_contrato ?? "");
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const pctNumero = Number(pctDeposito);
  const pctValido = Number.isFinite(pctNumero) && pctNumero >= 1 && pctNumero <= 100;
  const engancheEjemplo = pctValido ? (IMPORTE_EJEMPLO * pctNumero) / 100 : 0;

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando || !empresaId) return;

    setGuardando(true);
    setError(null);
    setGuardado(false);

    const resultado = await guardarConfigArmador({
      pctDeposito: Number(pctDeposito),
      minutosTbc: Number(minutosTbc),
      plantillaContrato: plantillaContrato.trim() ? plantillaContrato : undefined,
    });

    setGuardando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      toast.error(resultado.error);
      return;
    }

    setPctDeposito(String(resultado.data.pctDeposito));
    setMinutosTbc(String(resultado.data.minutosTbc));
    setGuardado(true);
    toast.success("Condiciones de reserva actualizadas");
  };

  if (cargando || !puedeGestionar) return null;

  return (
    <section data-seccion-tour="enganche-config" className="card-luxury relative min-w-0 overflow-x-clip rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-champagne via-lux-sea to-transparent" />

      <div className="border-b border-slate-900/8 p-5 md:p-6">
        <p className="lux-eyebrow text-lux-champagne">Condiciones de reserva</p>
        <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
          <Wallet size={18} className="text-lux-champagne" /> Enganche y retención TBC
        </h2>
        <p className="mt-1 text-xs text-slate-500 md:text-sm">
          Define qué porcentaje paga el cliente al confirmar y cuántos minutos se retiene la franja
          para la agencia antes de liberarla.
        </p>
      </div>

      <form onSubmit={guardar} className="space-y-5 p-5 md:p-6">
        <div>
          <label className={ETIQUETA} htmlFor="pct-enganche">
            Porcentaje de enganche / depósito
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-32">
              <input
                id="pct-enganche"
                type="number"
                min={1}
                max={100}
                step="0.5"
                required
                value={pctDeposito}
                onChange={(evento) => setPctDeposito(evento.target.value)}
                className={`${CAMPO} pr-8`}
              />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                %
              </span>
            </div>
            <div className="flex gap-1.5">
              {PRESETS_ENGANCHE.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setPctDeposito(String(preset))}
                  className={`min-h-9 rounded-lg border px-3 text-xs font-semibold transition-colors ${
                    Number(pctDeposito) === preset
                      ? "border-lux-champagne/60 bg-lux-champagne/15 text-lux-ink"
                      : "border-slate-900/12 bg-white text-slate-600 hover:border-lux-turquoise/40 hover:text-lux-sea"
                  }`}
                >
                  {preset} %
                </button>
              ))}
            </div>
          </div>
          <p className="mt-2 rounded-xl border border-slate-900/8 bg-lux-ivory/70 px-3 py-2 text-[11px] leading-relaxed text-slate-600">
            <strong className="text-lux-ink">El enganche se cobra directamente en tu Stripe.</strong>{" "}
            La plataforma solo retiene su tasa de servicio como <em>application fee</em>; el resto del
            importe va íntegro a tu cuenta conectada.
          </p>
        </div>

        <div>
          <label className={ETIQUETA} htmlFor="minutos-tbc">
            Retención de la franja (TBC)
          </label>
          <div className="relative w-40">
            <input
              id="minutos-tbc"
              type="number"
              min={5}
              max={1440}
              step={5}
              required
              value={minutosTbc}
              onChange={(evento) => setMinutosTbc(evento.target.value)}
              className={`${CAMPO} pr-20`}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400">
              minutos
            </span>
          </div>
          <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
            <Clock size={11} /> Si la agencia no cierra la reserva en ese plazo, la franja se libera
            sola y se avisa a la agencia.
          </p>
        </div>

        <div className="grid gap-3 rounded-2xl border border-slate-900/8 bg-lux-ivory/60 p-4 sm:grid-cols-[1fr_1fr]">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-500">
              Ejemplo con un barco de {formatearEuros(IMPORTE_EJEMPLO)}
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-700">
              <Anchor size={13} className="text-lux-sea" /> Hoy cobras{" "}
              <strong className="text-lux-ink">{formatearEuros(engancheEjemplo)}</strong>
            </p>
            <p className="text-sm text-slate-700">
              El día del charter,{" "}
              <strong className="text-lux-ink">
                {formatearEuros(Math.max(IMPORTE_EJEMPLO - engancheEjemplo, 0))}
              </strong>
            </p>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-500 sm:text-right">
            El saldo se cobra en puerto (efectivo o TPV) desde la operación diaria. Con un enganche
            del 100 % el cliente paga todo al reservar.
          </p>
        </div>

        <div data-seccion-tour="config-armador">
          <label className={ETIQUETA} htmlFor="plantilla-contrato">
            <FileText size={12} className="mr-1 inline text-lux-champagne" />
            Contrato a nombre del capitán (Bloque D)
          </label>
          <textarea
            id="plantilla-contrato"
            value={plantillaContrato}
            onChange={(evento) => setPlantillaContrato(evento.target.value)}
            rows={8}
            maxLength={20000}
            placeholder="Texto que firmará el cliente en su portal antes de recibir el QR de embarque…"
            className={`${CAMPO} resize-y`}
          />
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
            Este texto se guarda como foto fija junto a la firma, el nombre del capitán y los
            acompañantes. Si lo dejas vacío, se conserva la plantilla vigente.
          </p>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
            {guardado ? (
              <>
                <CheckCircle2 size={13} className="text-emerald-600" /> Condiciones guardadas
              </>
            ) : (
              "Se aplica a las nuevas propuestas que envíes."
            )}
          </p>
          <button type="submit" disabled={guardando} className="btn-lux sm:w-auto">
            {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
            Guardar condiciones
          </button>
        </div>
      </form>
    </section>
  );
}
