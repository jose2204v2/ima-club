"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import {
  CalendarSync,
  Copy,
  KeyRound,
  Link2,
  LoaderCircle,
  RefreshCw,
  Rss,
  Ship,
  X,
} from "lucide-react";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import {
  crearApiKeyCanales,
  regenerarTokenIcalBarco,
  revocarApiKeyCanales,
} from "@/app/actions/canales";
import { puedeVerCanales, type ContextoSesion } from "@/utils/sesion";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { StaggerGrid, StaggerItem, InteractiveCard } from "../components/MotionPrimitives";

/**
 * Centro de Canales Externos (THE TRIBE Bloque E, 0039).
 * Solo Marc (empresa armadora activa) y el admin de plataforma: lo cierran
 * la RLS, el guard de ruta y las Server Actions.
 */
type ApiKey = Database["public"]["Tables"]["canales_api_keys"]["Row"];
type Barco = Database["public"]["Tables"]["barcos"]["Row"];

function fechaLegible(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function CanalesPage() {
  const supabase = useMemo(() => createClient(), []);
  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [autorizado, setAutorizado] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [barcos, setBarcos] = useState<Barco[]>([]);
  const [nombreKey, setNombreKey] = useState("");
  const [claveNueva, setClaveNueva] = useState<string | null>(null);
  const [procesando, setProcesando] = useState<string | null>(null);
  const origen = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => ""
  );

  const cargar = useCallback(async () => {
    const contextoActual = await obtenerContextoSesion();
    setContexto(contextoActual);
    const puede = contextoActual ? puedeVerCanales(contextoActual) : false;
    setAutorizado(puede);
    const empresaId = contextoActual?.empresaActivaId ?? null;
    if (!puede || !empresaId) {
      setCargando(false);
      return;
    }
    const [{ data: keys, error: keysError }, { data: listaBarcos, error: barcosError }] = await Promise.all([
      supabase
        .from("canales_api_keys")
        .select("*")
        .eq("empresa_id", empresaId)
        .order("created_at", { ascending: false }),
      supabase
        .from("barcos")
        .select("*")
        .eq("empresa_id", empresaId)
        .order("nombre", { ascending: true }),
    ]);
    if (keysError) setError(keysError.message);
    else if (barcosError) setError(barcosError.message);
    setApiKeys((keys ?? []) as ApiKey[]);
    setBarcos((listaBarcos ?? []) as Barco[]);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const copiar = async (texto: string, mensaje = "Copiado al portapapeles.") => {
    try {
      await navigator.clipboard.writeText(texto);
      toast.success(mensaje);
    } catch {
      toast.error("No se pudo copiar automáticamente: cópialo a mano.");
    }
  };

  const crearKey = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!nombreKey.trim()) return;
    setProcesando("crear-key");
    const resultado = await crearApiKeyCanales({ nombre: nombreKey.trim() });
    setProcesando(null);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    setClaveNueva(resultado.data.clave);
    setNombreKey("");
    toast.success("API key creada. Cópiala ahora: no se mostrará otra vez.");
    await cargar();
  };

  const revocarKey = async (key: ApiKey) => {
    if (!window.confirm(`¿Revocar la API key «${key.nombre}»? Dejará de funcionar al instante.`)) return;
    setProcesando(key.id);
    const resultado = await revocarApiKeyCanales({ keyId: key.id });
    setProcesando(null);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("API key revocada.");
    await cargar();
  };

  const regenerarIcal = async (barco: Barco) => {
    if (!window.confirm(`¿Regenerar la URL iCal de «${barco.nombre}»? La anterior dejará de funcionar.`)) return;
    setProcesando(barco.id);
    const resultado = await regenerarTokenIcalBarco({ barcoId: barco.id });
    setProcesando(null);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("URL iCal regenerada.");
    await cargar();
  };

  const claseInput =
    "min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea";


  if (cargando) {
    return (
      <div className="surface rounded-2xl p-8 text-center text-slate-500">
        <LoaderCircle className="mx-auto mb-2 animate-spin" size={22} /> Cargando centro de canales…
      </div>
    );
  }

  if (!autorizado) {
    return (
      <div className="surface rounded-2xl p-8 text-center text-slate-500">
        El Centro de Canales Externos es exclusivo de Marc (armador) y del administrador de plataforma.
      </div>
    );
  }

  const urlFlota = origen ? `${origen}/api/canales/flota` : "/api/canales/flota";
  const urlIcalDe = (barco: Barco) =>
    barco.ical_token ? `${origen ?? ""}/api/canales/ical/${barco.ical_token}.ics` : null;

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="THE TRIBE · Bloque E"
        titulo="Centro de Canales Externos"
        subtitulo={`Conecta tu flota con Click&Boat y Viator sin tocar código: una API key por canal y una URL iCal por barco con tus reservas y TBC en tiempo real. Solo Marc (armador) y el administrador${contexto?.empresaActiva?.empresaNombre ? ` · ${contexto.empresaActiva.empresaNombre}` : ""}.`}
        icono={CalendarSync}
        pills={[
          { texto: `${barcos.length} barcos`, tono: "oro" },
          { texto: `${apiKeys.filter((k) => k.activa).length} keys activas`, tono: "cristal" },
        ]}
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-700">
          Error: {error}
        </div>
      )}

      {claveNueva && (
        <section data-seccion-tour="clave-nueva" className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 md:p-5">
          <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-emerald-700">
            <KeyRound size={13} /> API key creada · cópiala ahora
          </p>
          <p className="mt-2 break-all rounded-lg bg-white px-3 py-2 font-mono text-sm text-lux-ink">{claveNueva}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copiar(claveNueva, "API key copiada.")}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
            >
              <Copy size={13} /> Copiar clave
            </button>
            <button
              type="button"
              onClick={() => setClaveNueva(null)}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
            >
              <X size={13} /> Ya la he guardado
            </button>
          </div>
          <p className="mt-2 text-[11px] text-emerald-800">
            Por seguridad solo se guarda su huella SHA-256: si la pierdes, revoca la clave y crea otra.
          </p>
        </section>
      )}

      <section data-seccion-tour="crear-api-key" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <KeyRound size={13} className="text-lux-sea" /> Nueva API key para un canal
        </p>
        <form onSubmit={crearKey} className="mt-3 flex flex-wrap items-end gap-2">
          <label className="min-w-56 flex-1">
            <span className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Nombre del canal
            </span>
            <input
              value={nombreKey}
              onChange={(e) => setNombreKey(e.target.value)}
              required
              maxLength={80}
              placeholder="Ej. Click&Boat, Viator…"
              className={`${claseInput} w-full`}
            />
          </label>
          <button
            type="submit"
            disabled={procesando === "crear-key" || !nombreKey.trim()}
            className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-lux-sea px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
          >
            {procesando === "crear-key" ? <LoaderCircle className="animate-spin" size={15} /> : <KeyRound size={15} />}
            Crear clave
          </button>
        </form>
        <p className="mt-2 text-[11px] text-slate-500">
          Endpoint de flota: <code className="rounded bg-slate-100 px-1">{urlFlota}</code> con cabecera{" "}
          <code className="rounded bg-slate-100 px-1">Authorization: Bearer &lt;tu clave&gt;</code> o{" "}
          <code className="rounded bg-slate-100 px-1">x-api-key</code>.
        </p>
      </section>

      <section data-seccion-tour="lista-api-keys" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <KeyRound size={13} className="text-lux-sea" /> Tus API keys ({apiKeys.length})
        </p>
        {apiKeys.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Sin API keys todavía. Crea la primera arriba para conectar Click&Boat o Viator.</p>
        ) : (
          <div className="mt-3 space-y-2">
            {apiKeys.map((key) => (
              <div key={key.id} className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-slate-900/10 bg-white p-3">
                <div className="min-w-0">
                  <p className="truncate font-bold text-lux-ink">
                    {key.nombre}{" "}
                    <span className={key.activa ? "ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700" : "ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500"}>
                      {key.activa ? "Activa" : "Revocada"}
                    </span>
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Prefijo <code className="rounded bg-slate-100 px-1">{key.key_prefijo}…</code> · creada {fechaLegible(key.created_at)}
                    {key.ultimo_uso_el ? ` · último uso ${fechaLegible(key.ultimo_uso_el)}` : " · sin uso todavía"}
                  </p>
                </div>
                {key.activa && (
                  <button type="button" onClick={() => void revocarKey(key)} disabled={procesando === key.id} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-50 disabled:opacity-60">
                    {procesando === key.id ? <LoaderCircle className="animate-spin" size={13} /> : <X size={13} />} Revocar
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section data-seccion-tour="feeds-ical" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <Rss size={13} className="text-lux-sea" /> URLs iCal por barco (Click&Boat / Viator)
        </p>
        {barcos.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">Sin barcos en la empresa activa.</p>
        ) : (
          <StaggerGrid className="mt-3 grid grid-cols-1 gap-2 xl:grid-cols-2">
            {barcos.map((barco) => {
              const urlIcal = urlIcalDe(barco);
              return (
                <StaggerItem key={barco.id}>
                  <InteractiveCard className="card-luxury rounded-xl p-3">
                    <p className="flex items-center gap-1.5 font-bold text-lux-ink">
                      <Ship size={13} className="text-lux-sea" /> {barco.nombre}
                      {!barco.activo ? (
                        <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">Inactivo</span>
                      ) : null}
                    </p>
                    {urlIcal ? (
                      <p className="mt-1 break-all rounded-lg bg-slate-50 px-2 py-1.5 font-mono text-[11px] text-slate-600">{urlIcal}</p>
                    ) : (
                      <p className="mt-1 text-xs text-slate-400">Sin URL iCal asignada.</p>
                    )}
                    <div className="mt-2 flex flex-wrap gap-2">
                      {urlIcal && (
                        <button type="button" onClick={() => void copiar(urlIcal, "URL iCal copiada.")} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-lux-sea px-3 py-1.5 text-xs font-bold text-white">
                          <Copy size={13} /> Copiar .ics
                        </button>
                      )}
                      <button type="button" onClick={() => void regenerarIcal(barco)} disabled={procesando === barco.id} className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 disabled:opacity-60">
                        {procesando === barco.id ? <LoaderCircle className="animate-spin" size={13} /> : <RefreshCw size={13} />} Regenerar token
                      </button>
                    </div>
                  </InteractiveCard>
                </StaggerItem>
              );
            })}
          </StaggerGrid>
        )}
        <p className="mt-3 text-[11px] text-slate-500">
          Pega cada URL en Click&Boat/Viator como calendario externo: verán tus reservas confirmadas y los TBC activos como días ocupados, sin doble reserva.
        </p>
      </section>

      <section data-seccion-tour="guia-conexion" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <Link2 size={13} className="text-lux-sea" /> Cómo conectar Click&Boat y Viator
        </p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-600">
          <li><strong className="text-lux-ink">Click&Boat:</strong> crea una API key arriba, pásasela a su equipo de conectividad y comparte la URL <code className="rounded bg-slate-100 px-1">.ics</code> de cada barco como calendario de disponibilidad.</li>
          <li><strong className="text-lux-ink">Viator:</strong> crea otra API key (o reutiliza una) y entrega el endpoint <code className="rounded bg-slate-100 px-1">{urlFlota}</code> con la clave en <code className="rounded bg-slate-100 px-1">Authorization: Bearer</code> o <code className="rounded bg-slate-100 px-1">x-api-key</code>.</li>
          <li>La flota se lee en tiempo real (barcos activos, descripciones, fotos, modalidad de tarifa, incluidos gratuitos y tarifas), y las ocupaciones salen de tus reservas confirmadas/en curso y TBC vigentes.</li>
          <li>Si una URL se filtra, <strong className="text-lux-ink">regenera el token</strong>; si una clave se compromete, <strong className="text-lux-ink">revócala</strong> y crea una nueva.</li>
        </ol>
      </section>
    </div>
  );
}
