"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { guardarContactoAgencia } from "@/app/actions/empresa";
import { tieneTipo } from "@/utils/sesion";
import {
  PREFIJOS_TELEFONO,
  componerTelefono,
  separarTelefono,
  type PrefijoTelefono,
} from "@/utils/telefonos";
import { toast } from "sonner";
import { CheckCircle2, LoaderCircle, MessageCircle, Save } from "lucide-react";

/**
 * WhatsApp comercial y mensaje de bienvenida de la agencia (Bloque 1).
 *
 * `empresas.whatsapp_comercial` alimenta el botón «WhatsApp Directo» del portal
 * `/client/[id]` y `empresas.plantilla_bienvenida_lead` el primer mensaje con el
 * que la agencia abre la conversación con un lead nuevo. Solo se muestra cuando
 * la empresa activa es una agencia (o el admin de plataforma).
 */

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

const PLANTILLA_POR_DEFECTO =
  "¡Hola {nombre}! Soy tu asesor en {agencia}. ¿Te ayudo a preparar tu charter de {fecha}?";

export default function ContactoComercial() {
  const supabase = useMemo(() => createClient(), []);

  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [empresaNombre, setEmpresaNombre] = useState("");
  const [prefijo, setPrefijo] = useState<PrefijoTelefono>("+34");
  const [numero, setNumero] = useState("");
  const [plantilla, setPlantilla] = useState("");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const contexto = await obtenerContextoSesion();
    const empresa = contexto?.empresaActiva ?? null;
    const autorizado = Boolean(contexto?.esAdminPlataforma) || tieneTipo(empresa, "agencia");

    setPuedeGestionar(autorizado);
    if (!autorizado || !empresa) {
      setCargando(false);
      return;
    }

    setEmpresaId(empresa.empresaId);
    setEmpresaNombre(empresa.empresaNombre);

    const { data } = await supabase
      .from("empresas")
      .select("whatsapp_comercial, plantilla_bienvenida_lead")
      .eq("id", empresa.empresaId)
      .maybeSingle();

    const telefono = separarTelefono(data?.whatsapp_comercial ?? "");
    setPrefijo(telefono.prefijo);
    setNumero(telefono.numero);
    setPlantilla(data?.plantilla_bienvenida_lead ?? PLANTILLA_POR_DEFECTO);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const whatsappCompleto = componerTelefono(prefijo, numero);

  const guardar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando || !empresaId) return;

    setGuardando(true);
    setError(null);
    setGuardado(false);

    const resultado = await guardarContactoAgencia({
      whatsappComercial: whatsappCompleto,
      plantillaBienvenida: plantilla,
    });

    setGuardando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      toast.error(resultado.error);
      return;
    }

    setGuardado(true);
    toast.success("Contacto comercial de la agencia actualizado");
  };

  if (cargando || !puedeGestionar) return null;

  return (
    <section className="card-luxury relative overflow-hidden rounded-2xl">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-emerald-500 via-lux-turquoise to-transparent" />

      <div className="border-b border-slate-900/8 p-5 md:p-6">
        <p className="lux-eyebrow text-lux-champagne">Contacto comercial</p>
        <h2 className="mt-1 flex items-center gap-2 font-display text-lg font-semibold tracking-tight text-lux-ink md:text-xl">
          <MessageCircle size={18} className="text-emerald-600" /> WhatsApp Directo de la agencia
        </h2>
        <p className="mt-1 text-xs text-slate-500 md:text-sm">
          Es el número al que escribirán tus clientes desde su propuesta. Sustituye al chat interno
          del portal.
        </p>
      </div>

      <form onSubmit={guardar} className="space-y-4 p-5 md:p-6">
        <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
          <div>
            <label className={ETIQUETA} htmlFor="whatsapp-prefijo">
              Prefijo
            </label>
            <select
              id="whatsapp-prefijo"
              value={prefijo}
              onChange={(evento) => setPrefijo(evento.target.value as PrefijoTelefono)}
              className={CAMPO}
            >
              {PREFIJOS_TELEFONO.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.etiqueta}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={ETIQUETA} htmlFor="whatsapp-numero">
              Número de WhatsApp
            </label>
            <input
              id="whatsapp-numero"
              value={numero}
              onChange={(evento) => setNumero(evento.target.value)}
              className={CAMPO}
              placeholder="600 000 000"
              inputMode="tel"
              autoComplete="tel"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Se guarda en formato internacional:{" "}
              <span className="font-semibold text-lux-ink">{whatsappCompleto || "sin número"}</span>
            </p>
          </div>
        </div>

        <div>
          <label className={ETIQUETA} htmlFor="plantilla-bienvenida">
            Mensaje de bienvenida para leads nuevos
          </label>
          <textarea
            id="plantilla-bienvenida"
            value={plantilla}
            onChange={(evento) => setPlantilla(evento.target.value)}
            rows={3}
            maxLength={600}
            className="w-full resize-none rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
            placeholder={PLANTILLA_POR_DEFECTO}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Puedes usar los marcadores{" "}
            <code className="rounded bg-slate-100 px-1">{"{nombre}"}</code>,{" "}
            <code className="rounded bg-slate-100 px-1">{"{barco}"}</code>,{" "}
            <code className="rounded bg-slate-100 px-1">{"{fecha}"}</code> y{" "}
            <code className="rounded bg-slate-100 px-1">{"{agencia}"}</code>.
          </p>
        </div>

        <div className="rounded-xl border border-slate-900/8 bg-lux-ivory/70 p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
            Vista previa del mensaje
          </p>
          <p className="mt-1 text-sm text-slate-700">
            {(plantilla || PLANTILLA_POR_DEFECTO)
              .replace(/\{nombre\}/g, "María")
              .replace(/\{barco\}/g, "Sunseeker 68")
              .replace(/\{fecha\}/g, "12/07/2027")
              .replace(/\{agencia\}/g, empresaNombre || "tu agencia")}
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
                <CheckCircle2 size={13} className="text-emerald-600" /> Contacto guardado
              </>
            ) : (
              "Este número se muestra en cada propuesta que envíes."
            )}
          </p>
          <button type="submit" disabled={guardando} className="btn-lux sm:w-auto">
            {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
            Guardar contacto
          </button>
        </div>
      </form>
    </section>
  );
}
