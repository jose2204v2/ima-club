"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { Banknote, Check, LoaderCircle, Lock, Send } from "lucide-react";
import { registrarDepositoBroker } from "@/app/actions/brief-v1";
import { consultarPermisoDepositoBroker } from "@/app/actions/acuerdos";
import { fechaHoyISO } from "@/utils/operacion";
import { useIdioma } from "../components/IdiomaProvider";

/**
 * Brief Técnico v1.0 (0044) · «Cobré el depósito» del broker (agencia).
 *
 * Declara el depósito cobrado en efectivo/transferencia para una reserva. Nace
 * como `pendiente_verificacion_admin`: solo el administrador de plataforma lo
 * aprueba (y recalcula el saldo) o lo rechaza, desde el panel admin.
 *
 * Desde la migración 0047 el broker solo puede declarar depósitos si tiene un
 * acuerdo **firmado por ambas partes** con `puede_cobrar_deposito = true`
 * (`consultarPermisoDepositoBroker`). Si no, se muestra el motivo y el enlace a
 * «Acuerdos».
 */
type SolicitudDeposito = {
  id: string;
  cliente_nombre: string | null;
  importe: number;
  metodo: string;
  estado: string;
  fecha_cobro: string;
  motivo_rechazo: string | null;
};

const METODOS = ["transferencia", "efectivo", "tarjeta", "bizum"] as const;

const INPUT =
  "w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none transition focus:border-lux-sea/50";
const LABEL = "mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500";

function etiquetaEstadoDeposito(estado: string): { texto: string; clase: string } {
  switch (estado) {
    case "aprobada":
      return { texto: "Verificado", clase: "border-emerald-200 bg-emerald-50 text-emerald-700" };
    case "rechazada":
      return { texto: "Rechazado", clase: "border-rose-200 bg-rose-50 text-rose-700" };
    default:
      return {
        texto: "Pendiente de admin",
        clase: "border-amber-200 bg-amber-50 text-amber-700",
      };
  }
}

export default function CobroDepositoBroker({
  reservas,
  onDeclarado,
}: {
  reservas: { id: string; etiqueta: string }[];
  onDeclarado?: () => void | Promise<void>;
}) {
  const supabase = useMemo(() => createClient(), []);
  const { t } = useIdioma();
  const [esAgencia, setEsAgencia] = useState(false);
  const [permitido, setPermitido] = useState(true);
  const [motivoBloqueo, setMotivoBloqueo] = useState<string | null>(null);
  const [reservaId, setReservaId] = useState("");
  const [clienteNombre, setClienteNombre] = useState("");
  const [importe, setImporte] = useState("");
  const [metodo, setMetodo] = useState<(typeof METODOS)[number]>("transferencia");
  const [referencia, setReferencia] = useState("");
  const [fechaCobro, setFechaCobro] = useState(() => fechaHoyISO());
  const [enviando, setEnviando] = useState(false);
  const [solicitudes, setSolicitudes] = useState<SolicitudDeposito[]>([]);

  const cargarSolicitudes = useCallback(async () => {
    const { data } = await supabase
      .from("solicitudes_deposito_broker")
      .select("id, cliente_nombre, importe, metodo, estado, fecha_cobro, motivo_rechazo")
      .order("created_at", { ascending: false })
      .limit(10);
    setSolicitudes(
      (data ?? []).map((fila) => ({
        id: fila.id,
        cliente_nombre: fila.cliente_nombre,
        importe: Number(fila.importe ?? 0),
        metodo: fila.metodo,
        estado: fila.estado,
        fecha_cobro: fila.fecha_cobro,
        motivo_rechazo: fila.motivo_rechazo,
      }))
    );
  }, [supabase]);

  useEffect(() => {
    let activo = true;
    const cargar = async () => {
      const resultado = await consultarPermisoDepositoBroker();
      if (!activo) return;
      if (!resultado.ok) {
        setEsAgencia(false);
        return;
      }
      setEsAgencia(resultado.data.esAgencia);
      setPermitido(resultado.data.permitido);
      setMotivoBloqueo(resultado.data.motivo);
      if (resultado.data.esAgencia) await cargarSolicitudes();
    };
    void cargar();
    return () => {
      activo = false;
    };
  }, [cargarSolicitudes]);

  if (!esAgencia) return null;

  const declarar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    const importeNumero = Number(importe.replace(",", "."));
    if (!Number.isFinite(importeNumero) || importeNumero <= 0) {
      toast.error("Indica un importe mayor que 0.");
      return;
    }

    setEnviando(true);
    const resultado = await registrarDepositoBroker({
      reservaId: reservaId || null,
      clienteNombre: clienteNombre.trim() || undefined,
      importe: importeNumero,
      metodo,
      referencia: referencia.trim() || undefined,
      fechaCobro: fechaCobro || undefined,
    });
    setEnviando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Depósito declarado", {
      description: "Queda pendiente de verificación por administración.",
    });
    setImporte("");
    setReferencia("");
    setClienteNombre("");
    await cargarSolicitudes();
    if (onDeclarado) await onDeclarado();
  };

  return (
    <section
      data-seccion-tour="cobro-deposito-broker"
      className="card-luxury min-w-0 overflow-x-clip"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
            <Banknote size={18} className="text-lux-sea" /> Cobré el depósito
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            Declara el depósito que has cobrado al cliente. Administración lo verifica y recalcula el
            saldo del charter; hasta entonces queda como pendiente.
          </p>
        </div>
        <span className="lux-pill border-slate-900/10 bg-slate-50 text-slate-700">
          Solo agencia (broker)
        </span>
      </div>

      {!permitido ? (
        <div data-seccion-tour="deposito-bloqueado" className="p-5">
          <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-800">
              <Lock size={16} />
              {t("deposito.bloqueado-titulo")}
            </p>
            <p className="mt-1 text-sm leading-relaxed text-amber-700">
              {motivoBloqueo ?? t("acuerdos.aviso-sin-deposito")}
            </p>
            <Link
              href="/dashboard/acuerdos"
              className="btn-lux mt-3 inline-flex items-center gap-2 text-xs"
            >
              {t("deposito.ir-acuerdos")}
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={declarar} className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="sm:col-span-2 lg:col-span-3">
          <label className={LABEL} htmlFor="deposito-reserva">
            Reserva (opcional)
          </label>
          <select
            id="deposito-reserva"
            value={reservaId}
            onChange={(evento) => setReservaId(evento.target.value)}
            className={INPUT}
          >
            <option value="">Sin reserva asociada</option>
            {reservas.map((reserva) => (
              <option key={reserva.id} value={reserva.id}>
                {reserva.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="deposito-cliente">
            Cliente
          </label>
          <input
            id="deposito-cliente"
            value={clienteNombre}
            onChange={(evento) => setClienteNombre(evento.target.value)}
            placeholder="Nombre del cliente"
            className={INPUT}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="deposito-importe">
            Importe cobrado (€)
          </label>
          <input
            id="deposito-importe"
            value={importe}
            onChange={(evento) => setImporte(evento.target.value)}
            inputMode="decimal"
            required
            placeholder="Ej. 600"
            className={INPUT}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="deposito-metodo">
            Método
          </label>
          <select
            id="deposito-metodo"
            value={metodo}
            onChange={(evento) => setMetodo(evento.target.value as (typeof METODOS)[number])}
            className={INPUT}
          >
            {METODOS.map((opcion) => (
              <option key={opcion} value={opcion}>
                {opcion}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={LABEL} htmlFor="deposito-referencia">
            Referencia
          </label>
          <input
            id="deposito-referencia"
            value={referencia}
            onChange={(evento) => setReferencia(evento.target.value)}
            placeholder="Nº transferencia, recibo…"
            className={INPUT}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="deposito-fecha">
            Fecha del cobro
          </label>
          <input
            id="deposito-fecha"
            type="date"
            value={fechaCobro}
            onChange={(evento) => setFechaCobro(evento.target.value)}
            className={INPUT}
          />
        </div>
        <div className="flex items-end">
          <button
            type="submit"
            disabled={enviando}
            className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-lux-navy px-4 py-2 text-sm font-semibold text-white transition hover:bg-lux-sea disabled:opacity-60"
          >
            {enviando ? (
              <LoaderCircle size={16} className="animate-spin" />
            ) : (
              <Send size={16} />
            )}
            Declarar depósito
          </button>
        </div>
        </form>
      )}

      {solicitudes.length > 0 && (
        <div className="border-t border-slate-900/8 px-5 py-4">
          <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Mis últimos depósitos
          </p>
          <ul className="space-y-2">
            {solicitudes.map((solicitud) => {
              const estado = etiquetaEstadoDeposito(solicitud.estado);
              return (
                <li
                  key={solicitud.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-900/8 px-3 py-2 text-sm"
                >
                  <span className="min-w-0 text-lux-ink">
                    {solicitud.importe.toFixed(2)} € · {solicitud.metodo}
                    {solicitud.cliente_nombre ? ` · ${solicitud.cliente_nombre}` : ""} ·{" "}
                    {solicitud.fecha_cobro}
                    {solicitud.estado === "rechazada" && solicitud.motivo_rechazo ? (
                      <span className="block text-[11px] text-rose-600">
                        Motivo: {solicitud.motivo_rechazo}
                      </span>
                    ) : null}
                  </span>
                  <span className={`lux-pill border ${estado.clase}`}>
                    {solicitud.estado === "aprobada" ? <Check size={12} /> : null}
                    {estado.texto}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
