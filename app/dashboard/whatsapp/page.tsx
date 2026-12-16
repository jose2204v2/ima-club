"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { Check, LoaderCircle, MessageCircle, Send } from "lucide-react";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { marcarConversacionLeida, responderWhatsapp } from "@/app/actions/whatsapp-inbox";
import { puedeVerWhatsapp, type ContextoSesion } from "@/utils/sesion";
import PageHeaderNautico from "../components/PageHeaderNautico";
import { StaggerGrid, StaggerItem, InteractiveCard } from "../components/MotionPrimitives";

/**
 * Bandeja WhatsApp en vivo (THE TRIBE Bloque E, 0039).
 * Solo Joel VIP (agencia VIP), Marc (armador) y el admin de plataforma:
 * lo cierran la RLS, el guard de ruta y las Server Actions.
 */
type Conversacion = Database["public"]["Tables"]["whatsapp_conversaciones"]["Row"];
type Mensaje = Database["public"]["Tables"]["whatsapp_mensajes"]["Row"];

function fechaLegible(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export default function WhatsappPage() {
  const supabase = useMemo(() => createClient(), []);
  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [autorizado, setAutorizado] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [conversaciones, setConversaciones] = useState<Conversacion[]>([]);
  const [seleccionadaId, setSeleccionadaId] = useState<string | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const cargarConversaciones = useCallback(async () => {
    const contextoActual = await obtenerContextoSesion();
    setContexto(contextoActual);
    const puede = contextoActual ? puedeVerWhatsapp(contextoActual) : false;
    setAutorizado(puede);
    const empresaId = contextoActual?.empresaActivaId ?? null;
    if (!puede || !empresaId) {
      setCargando(false);
      return;
    }
    const { data, error: convError } = await supabase
      .from("whatsapp_conversaciones")
      .select("*")
      .eq("empresa_id", empresaId)
      .order("ultimo_mensaje_el", { ascending: false })
      .limit(100);
    if (convError) setError(convError.message);
    setConversaciones((data ?? []) as Conversacion[]);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargarConversaciones();
    };
    void cargarInicial();
  }, [cargarConversaciones]);

  const cargarMensajes = useCallback(
    async (conversacionId: string) => {
      const { data, error: msgError } = await supabase
        .from("whatsapp_mensajes")
        .select("*")
        .eq("conversacion_id", conversacionId)
        .order("created_at", { ascending: true })
        .limit(200);
      if (msgError) {
        toast.error(msgError.message);
        return;
      }
      setMensajes((data ?? []) as Mensaje[]);
    },
    [supabase]
  );

  const abrir = async (conv: Conversacion) => {
    setSeleccionadaId(conv.id);
    await cargarMensajes(conv.id);
    if (conv.no_leidos > 0) {
      const resultado = await marcarConversacionLeida({ conversacionId: conv.id });
      if (resultado.ok) {
        setConversaciones((prev) => prev.map((c) => (c.id === conv.id ? { ...c, no_leidos: 0 } : c)));
      }
    }
  };

  const enviar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!seleccionadaId || !texto.trim()) return;
    setEnviando(true);
    const resultado = await responderWhatsapp({ conversacionId: seleccionadaId, texto: texto.trim() });
    setEnviando(false);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("Mensaje enviado por WhatsApp.");
    setTexto("");
    await cargarMensajes(seleccionadaId);
    await cargarConversaciones();
  };

  const claseInput =
    "min-h-10 rounded-lg border border-slate-900/12 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea";


  if (cargando) {
    return (
      <div className="surface rounded-2xl p-8 text-center text-slate-500">
        <LoaderCircle className="mx-auto mb-2 animate-spin" size={22} /> Cargando bandeja WhatsApp…
      </div>
    );
  }

  if (!autorizado) {
    return (
      <div className="surface rounded-2xl p-8 text-center text-slate-500">
        La bandeja WhatsApp es exclusiva de Joel (agencia VIP), Marc (armador) y el administrador de plataforma.
      </div>
    );
  }

  const seleccionada = conversaciones.find((c) => c.id === seleccionadaId) ?? null;
  const totalNoLeidos = conversaciones.reduce((t, c) => t + (c.no_leidos ?? 0), 0);

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="THE TRIBE · Bloque E"
        titulo="Bandeja WhatsApp"
        subtitulo={`Conversaciones en vivo de ${contexto?.empresaActiva?.empresaNombre ?? ""}: los mensajes de clientes entran por el webhook de Meta y respondes desde aquí. Solo Joel VIP, Marc y el administrador.`}
        icono={MessageCircle}
        pills={[
          { texto: `${totalNoLeidos} sin leer`, tono: "oro" },
          ...(contexto?.empresaActiva ? [{ texto: contexto.empresaActiva.empresaNombre, tono: "cristal" as const }] : []),
        ]}
      />

      {error && (
        <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-700">
          Error: {error}
        </div>
      )}

      <section data-seccion-tour="lista-conversaciones" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <MessageCircle size={13} className="text-lux-sea" /> Conversaciones ({conversaciones.length})
        </p>
        {conversaciones.length === 0 ? (
          <p className="mt-3 text-sm text-slate-400">
            Sin conversaciones todavía. En cuanto un cliente escriba al número Meta de la empresa, aparecerá aquí.
          </p>
        ) : (
          <StaggerGrid className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
            {conversaciones.map((conv) => (
              <StaggerItem key={conv.id}>
                <InteractiveCard className="card-luxury rounded-xl p-3">
                  <button type="button" onClick={() => void abrir(conv)} className="block w-full text-left">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-bold text-lux-ink">
                        {conv.nombre_cliente || conv.telefono_cliente}
                      </span>
                      <span className="shrink-0 text-[11px] text-slate-500">{fechaLegible(conv.ultimo_mensaje_el)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">
                      +{conv.telefono_cliente} · {conv.ultimo_mensaje ?? "—"}
                    </span>
                    {conv.no_leidos > 0 ? (
                      <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                        <Check size={11} /> {conv.no_leidos} sin leer
                      </span>
                    ) : (
                      <span className="mt-2 inline-flex rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Leída
                      </span>
                    )}
                  </button>
                </InteractiveCard>
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </section>

      <section data-seccion-tour="hilo-conversacion" className="card-luxury rounded-2xl p-4 md:p-5">
        <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-slate-500">
          <MessageCircle size={13} className="text-lux-sea" /> Hilo de conversación
        </p>
        {!seleccionada ? (
          <p className="mt-3 text-sm text-slate-400">Elige una conversación de la lista para ver su hilo y responder.</p>
        ) : (
          <>
            <p className="mt-2 text-sm font-bold text-lux-ink">
              {seleccionada.nombre_cliente || seleccionada.telefono_cliente}{" "}
              <span className="font-normal text-slate-500">· +{seleccionada.telefono_cliente}</span>
            </p>
            <div className="mt-3 max-h-96 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3">
              {mensajes.length === 0 ? (
                <p className="text-sm text-slate-400">Sin mensajes en este hilo.</p>
              ) : (
                mensajes.map((m) => (
                  <div key={m.id} className={m.direccion === "saliente" ? "flex justify-end" : "flex justify-start"}>
                    <div
                      className={
                        m.direccion === "saliente"
                          ? "max-w-[80%] rounded-2xl rounded-br-sm bg-lux-sea px-3 py-2 text-sm text-white"
                          : "max-w-[80%] rounded-2xl rounded-bl-sm bg-white px-3 py-2 text-sm text-lux-ink shadow-sm"
                      }
                    >
                      <p className="whitespace-pre-wrap">{m.cuerpo}</p>
                      <p className={m.direccion === "saliente" ? "mt-1 text-right text-[10px] text-white/70" : "mt-1 text-right text-[10px] text-slate-400"}>
                        {fechaLegible(m.created_at)}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
            <form data-seccion-tour="responder-whatsapp" onSubmit={enviar} className="mt-3 flex items-end gap-2">
              <label className="flex-1">
                <span className="sr-only">Tu respuesta por WhatsApp</span>
                <input
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  required
                  maxLength={4096}
                  placeholder="Escribe tu respuesta… (ventana de 24 h de Meta)"
                  className={`${claseInput} w-full`}
                />
              </label>
              <button
                type="submit"
                disabled={enviando || !texto.trim()}
                className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-lux-sea px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
              >
                {enviando ? <LoaderCircle className="animate-spin" size={15} /> : <Send size={15} />} Enviar
              </button>
            </form>
            <p className="mt-2 text-[11px] text-slate-500">
              El envío usa la Cloud API de Meta con las credenciales de la empresa activa (Configuración o globales).
            </p>
          </>
        )}
      </section>
    </div>
  );
}
