"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowUpRight, LoaderCircle, MessageSquare, Send } from "lucide-react";
import {
  cargarHiloWhatsappPropuesta,
  enviarWhatsappPropuesta,
  type HiloWhatsappPropuesta,
} from "@/app/actions/whatsapp-inbox";
import { desplazarAlFinalVertical } from "@/utils/scroll-seguro";
import { useIdioma } from "../../components/IdiomaProvider";

/**
 * Chat de una propuesta conectado al hilo real de WhatsApp (Bloque E):
 * resuelve el telefono del cliente, lee `whatsapp_conversaciones` y
 * `whatsapp_mensajes` de la empresa activa y responde por Meta Cloud API a
 * traves de las Server Actions de `whatsapp-inbox.ts`. Solo se monta si el
 * servidor confirma `obtenerAccesoWhatsapp().puedeVer`.
 */
export default function ChatModal({
  isOpen,
  onClose,
  proposalId,
  clientName,
  onRead,
}: {
  isOpen: boolean;
  onClose: () => void;
  proposalId: string;
  clientName: string;
  onRead?: () => void;
}) {
  const { t } = useIdioma();
  const [hilo, setHilo] = useState<HiloWhatsappPropuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);

  const contenedorMensajesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    let activo = true;
    const cargar = async () => {
      setCargando(true);
      setErrorCarga(null);
      const resultado = await cargarHiloWhatsappPropuesta({ propuestaId: proposalId });
      if (!activo) return;
      setCargando(false);
      if (!resultado.ok) {
        setHilo(null);
        setErrorCarga(resultado.error);
        return;
      }
      setHilo(resultado.data);
    };
    cargar();
    return () => {
      activo = false;
    };
  }, [isOpen, proposalId]);

  useEffect(() => {
    // Solo vertical sobre el contenedor de mensajes: sin scroll nativo
    // (que también desplazaría ancestros horizontales) ni sobre `window`.
    desplazarAlFinalVertical(contenedorMensajesRef.current);
  }, [hilo]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const mensaje = texto.trim();
    if (!mensaje || enviando) return;

    setEnviando(true);
    const resultado = await enviarWhatsappPropuesta({ propuestaId: proposalId, texto: mensaje });
    if (!resultado.ok) {
      setEnviando(false);
      toast.error(resultado.error);
      return;
    }
    setTexto("");
    toast.success(t("propuestas.chat.enviado"));
    const recargado = await cargarHiloWhatsappPropuesta({ propuestaId: proposalId });
    setEnviando(false);
    if (recargado.ok) setHilo(recargado.data);
    onRead?.();
  };

  if (!isOpen) return null;

  const telefono = hilo?.telefono ?? null;
  const nombreCliente = hilo?.nombreCliente || clientName;
  const mensajes = hilo?.mensajes ?? [];

  return (
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
      <div className="bg-slate-800 rounded-xl border border-slate-900/8 shadow-2xl w-full max-w-lg overflow-hidden flex flex-col h-[600px]">
        <div className="flex justify-between items-center gap-3 p-4 border-b border-slate-900/8 bg-slate-900 shrink-0">
          <div className="min-w-0">
            <h3 className="font-bold text-white flex items-center gap-2">
              <MessageSquare size={18} className="text-emerald-400 shrink-0" />
              {t("propuestas.chat.titulo")}
            </h3>
            <p className="text-xs text-slate-400 mt-1 truncate">
              {t("propuestas.chat.propuesta")} {clientName}
              {telefono ? ` · +${telefono}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("propuestas.chat.cerrar")}
            className="text-slate-400 hover:text-white text-2xl leading-none shrink-0"
          >
            &times;
          </button>
        </div>

        <div
          ref={contenedorMensajesRef}
          className="flex-1 overflow-y-auto overflow-x-clip p-4 space-y-4 bg-slate-800"
        >
          {cargando ? (
            <p className="text-center text-slate-400 mt-10 text-sm flex items-center justify-center gap-2">
              <LoaderCircle size={16} className="animate-spin" />
              {t("propuestas.chat.cargando")}
            </p>
          ) : errorCarga ? (
            <p role="alert" className="text-center text-red-300 mt-10 text-sm px-4">
              {errorCarga}
            </p>
          ) : hilo && !telefono ? (
            <div className="text-center text-slate-300 mt-10 text-sm px-4 space-y-2">
              <p>{t("propuestas.chat.sin-telefono")}</p>
              {nombreCliente ? <p className="text-xs text-slate-500">{nombreCliente}</p> : null}
            </div>
          ) : mensajes.length === 0 ? (
            <p className="text-center text-slate-400 mt-10 text-sm px-4">
              {t("propuestas.chat.sin-mensajes")}
            </p>
          ) : (
            mensajes.map((msg) => {
              const saliente = msg.direccion === "saliente";
              return (
                <div key={msg.id} className={`flex ${saliente ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[80%] p-3 rounded-lg text-sm whitespace-pre-wrap break-words ${
                      saliente
                        ? "bg-emerald-600 text-white rounded-br-none"
                        : "bg-slate-700 text-slate-200 rounded-bl-none"
                    }`}
                  >
                    <p>{msg.cuerpo}</p>
                    <span className="text-[10px] opacity-70 block mt-1 text-right">
                      {msg.created_at
                        ? new Date(msg.created_at).toLocaleString([], {
                            day: "2-digit",
                            month: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : ""}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {hilo && (
          <div className="px-4 py-2 bg-slate-900 border-t border-slate-900/8 shrink-0">
            <Link
              href="/dashboard/whatsapp"
              className="inline-flex items-center gap-1 text-xs text-emerald-300 hover:text-emerald-200"
            >
              {t("propuestas.chat.bandeja")}
              <ArrowUpRight size={13} />
            </Link>
          </div>
        )}

        {telefono ? (
          <form onSubmit={handleSend} className="p-4 border-t border-slate-900/8 bg-slate-900 flex gap-2 shrink-0">
            <input
              type="text"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder={t("propuestas.chat.placeholder")}
              maxLength={4096}
              disabled={enviando}
              className="flex-1 bg-slate-800 text-white px-4 py-2 rounded-lg border border-slate-900/8 focus:outline-none focus:border-emerald-500 disabled:opacity-60"
            />
            <button
              type="submit"
              disabled={enviando || texto.trim() === ""}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-medium transition-colors disabled:opacity-50 inline-flex items-center gap-2"
            >
              {enviando ? <LoaderCircle size={16} className="animate-spin" /> : <Send size={16} />}
              {t("propuestas.chat.enviar")}
            </button>
          </form>
        ) : null}
      </div>
    </div>
  );
}
