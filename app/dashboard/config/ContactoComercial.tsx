"use client";

import { useCallback, useEffect, useState } from "react";
import { obtenerContactoAgencia, guardarContactoAgencia } from "@/app/actions/empresa";
import { PLANTILLA_BIENVENIDA_POR_DEFECTO, renderizarPlantillaBienvenida } from "@/utils/leads";
import {
  PREFIJOS_TELEFONO,
  componerTelefono,
  separarTelefono,
  type PrefijoTelefono,
} from "@/utils/telefonos";
import { toast } from "sonner";
import {
  CheckCircle2,
  CircleSlash,
  KeyRound,
  LoaderCircle,
  Mail,
  MessageCircle,
  Save,
  ShieldCheck,
} from "lucide-react";

/**
 * WhatsApp comercial y mensaje de bienvenida de la agencia (Bloque 1) más la
 * configuración de **Meta WhatsApp Cloud API** (Bloque 3).
 *
 * `empresas.whatsapp_comercial` alimenta el botón «WhatsApp Directo» del portal
 * `/client/[id]`; `empresas.plantilla_bienvenida_lead` es el texto del email y
 * del WhatsApp automático que recibe el lead al registrarse; y
 * `meta_phone_number_id` / `meta_whatsapp_token` / `meta_template_bienvenida`
 * conectan la agencia con la Cloud API de Meta. Si no se configuran, la
 * automatización usa las variables de entorno globales
 * (`META_PHONE_NUMBER_ID` y `META_WHATSAPP_TOKEN`).
 *
 * El token **nunca** se devuelve al navegador: `obtenerContactoAgencia` solo
 * informa de si existe (`tieneMetaToken`) y de qué credenciales se usarán.
 */

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

export default function ContactoComercial() {
  // THE TRIBE 0036: el agente simple no ve Meta/Resend (solo WhatsApp + plantilla).
  const [esAgenteSimple, setEsAgenteSimple] = useState(false);
  const [puedeGestionar, setPuedeGestionar] = useState(false);
  const [empresaId, setEmpresaId] = useState<string | null>(null);
  const [empresaNombre, setEmpresaNombre] = useState("");
  const [prefijo, setPrefijo] = useState<PrefijoTelefono>("+34");
  const [numero, setNumero] = useState("");
  const [plantilla, setPlantilla] = useState("");
  // Meta WhatsApp Cloud API (Bloque 3)
  const [metaPhoneNumberId, setMetaPhoneNumberId] = useState("");
  const [metaToken, setMetaToken] = useState("");
  const [metaTemplate, setMetaTemplate] = useState("");
  const [tieneMetaToken, setTieneMetaToken] = useState(false);
  const [metaTokenIlegible, setMetaTokenIlegible] = useState(false);
  const [eliminarMetaToken, setEliminarMetaToken] = useState(false);
  const [origenCredenciales, setOrigenCredenciales] = useState<
    "agencia" | "entorno" | "sin_configurar"
  >("sin_configurar");
  // Correo transaccional Resend por empresa (Fase 10). La key nunca vuelve
  // del servidor: solo se sabe si existe (`tieneResendKey`) y su origen.
  const [resendApiKey, setResendApiKey] = useState("");
  const [resendFromEmail, setResendFromEmail] = useState("");
  const [tieneResendKey, setTieneResendKey] = useState(false);
  const [resendKeyIlegible, setResendKeyIlegible] = useState(false);
  const [eliminarResendKey, setEliminarResendKey] = useState(false);
  const [origenResend, setOrigenResend] = useState<
    "agencia" | "entorno" | "sin_configurar"
  >("sin_configurar");
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [guardado, setGuardado] = useState(false);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const resultado = await obtenerContactoAgencia();

    if (!resultado.ok) {
      setPuedeGestionar(false);
      setCargando(false);
      return;
    }

    const datos = resultado.data;
    setEsAgenteSimple(Boolean(datos.nivelAgente === "simple"));
    setPuedeGestionar(true);
    setEmpresaId(datos.empresaId);
    setEmpresaNombre(datos.empresaNombre);

    const telefono = separarTelefono(datos.whatsappComercial ?? "");
    setPrefijo(telefono.prefijo);
    setNumero(telefono.numero);
    setPlantilla(datos.plantillaBienvenida ?? PLANTILLA_BIENVENIDA_POR_DEFECTO);
    setMetaPhoneNumberId(datos.metaPhoneNumberId ?? "");
    setMetaTemplate(datos.metaTemplateBienvenida ?? "");
    setTieneMetaToken(datos.tieneMetaToken);
    setMetaTokenIlegible(datos.tokenIlegibleMeta);
    setOrigenCredenciales(datos.origenCredencialesMeta);
    setResendFromEmail(datos.resendFromEmail ?? "");
    setTieneResendKey(datos.tieneResendKey);
    setResendKeyIlegible(datos.resendKeyIlegible);
    setOrigenResend(datos.origenResend);
    setCargando(false);
  }, []);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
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
      metaPhoneNumberId,
      metaWhatsappToken: metaToken,
      metaTemplateBienvenida: metaTemplate,
      eliminarMetaToken,
      resendApiKey,
      resendFromEmail,
      eliminarResendKey,
    });

    setGuardando(false);

    if (!resultado.ok) {
      setError(resultado.error);
      toast.error(resultado.error);
      return;
    }

    setMetaToken("");
    setEliminarMetaToken(false);
    setResendApiKey("");
    setEliminarResendKey(false);
    setGuardado(true);
    toast.success("Contacto comercial de la agencia actualizado");
    await cargar();
  };

  if (cargando || !puedeGestionar) return null;

  return (
    <section data-seccion-tour="contacto-config" className="card-luxury relative min-w-0 overflow-x-clip rounded-2xl">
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
            placeholder={PLANTILLA_BIENVENIDA_POR_DEFECTO}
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
            {renderizarPlantillaBienvenida(plantilla, {
              nombre: "María",
              barco: "Sunseeker 68",
              fecha: "12/07/2027",
              agencia: empresaNombre || "tu agencia",
            })}
          </p>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Es el mismo texto del email de agradecimiento y del WhatsApp automático que recibe el
            lead en cuanto envía el formulario.
          </p>
        </div>

        {/* META WHATSAPP CLOUD API (Bloque 3) — oculto a agentes simples */}
        {!esAgenteSimple && (
        <div className="rounded-xl border border-slate-900/10 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <KeyRound size={13} className="text-lux-sea" /> Meta WhatsApp Cloud API
            </p>
            <span
              className={`badge-lux ${
                origenCredenciales === "agencia"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : origenCredenciales === "entorno"
                    ? "border-sky-200 bg-sky-50 text-sky-700"
                    : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {origenCredenciales === "agencia"
                ? "Credenciales de la agencia"
                : origenCredenciales === "entorno"
                  ? "Credenciales globales de la plataforma"
                  : "Sin configurar"}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Opcional. Si no lo configuras, la bienvenida automática usa las credenciales globales
            del servidor y, si tampoco existen, el lead se guarda igual (solo no se envía el
            WhatsApp).
          </p>

          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label className={ETIQUETA} htmlFor="meta-phone-number-id">
                Phone Number ID
              </label>
              <input
                id="meta-phone-number-id"
                value={metaPhoneNumberId}
                onChange={(evento) => setMetaPhoneNumberId(evento.target.value)}
                maxLength={60}
                placeholder="123456789012345"
                className={CAMPO}
              />
            </div>
            <div>
              <label className={ETIQUETA} htmlFor="meta-template-bienvenida">
                Plantilla aprobada (opcional)
              </label>
              <input
                id="meta-template-bienvenida"
                value={metaTemplate}
                onChange={(evento) => setMetaTemplate(evento.target.value)}
                maxLength={120}
                placeholder="bienvenida_charter"
                className={CAMPO}
              />
            </div>
          </div>

          <div className="mt-4">
            <label className={ETIQUETA} htmlFor="meta-whatsapp-token">
              Token permanente de Meta
            </label>
            <input
              id="meta-whatsapp-token"
              type="password"
              value={metaToken}
              onChange={(evento) => setMetaToken(evento.target.value)}
              maxLength={600}
              autoComplete="off"
              placeholder={
                tieneMetaToken ? "•••••••• guardado (escribe uno nuevo para cambiarlo)" : "EAAG…"
              }
              className={CAMPO}
              disabled={eliminarMetaToken}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <ShieldCheck size={12} className="text-emerald-600" />
                {tieneMetaToken
                  ? "Token guardado cifrado (AES-256-GCM) en el servidor"
                  : "Sin token guardado"}
              </p>
              {tieneMetaToken ? (
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-rose-600">
                  <input
                    type="checkbox"
                    checked={eliminarMetaToken}
                    onChange={(evento) => {
                      setEliminarMetaToken(evento.target.checked);
                      if (evento.target.checked) setMetaToken("");
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-600"
                  />
                  <CircleSlash size={12} /> Borrar token al guardar
                </label>
              ) : null}
            </div>

            {metaTokenIlegible ? (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800"
              >
                El token guardado no se puede descifrar con la clave actual del servidor (¿se ha
                rotado <code>APP_ENCRYPTION_KEY</code>?). Vuelve a pegar el token para reconectar
                la API de Meta.
              </p>
            ) : null}
          </div>
        </div>

        )}
        {/* CORREO TRANSACCIONAL (RESEND) — Fase 10 — oculto a agentes simples */}
        {!esAgenteSimple && (
        <div className="rounded-xl border border-slate-900/10 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
              <Mail size={13} className="text-lux-sea" /> Correo Transaccional (Resend)
            </p>
            <span
              className={`badge-lux ${
                origenResend === "agencia"
                  ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                  : origenResend === "entorno"
                    ? "border-sky-200 bg-sky-50 text-sky-700"
                    : "border-amber-200 bg-amber-50 text-amber-700"
              }`}
            >
              {origenResend === "agencia"
                ? "Clave de la agencia"
                : origenResend === "entorno"
                  ? "Clave global de la plataforma"
                  : "Sin configurar"}
            </span>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            Opcional. Si pegas la API key de tu cuenta de Resend, los emails de tu agencia (bienvenida,
            confirmación con QR y recordatorios ARM) saldrán desde tu dominio verificado. La clave se
            guarda **cifrada** y nunca vuelve a mostrarse. Si la dejas vacía, se usa la clave global de
            la plataforma como respaldo.
          </p>

          <div className="mt-4">
            <label className={ETIQUETA} htmlFor="resend-from-email">
              Email remitente verificado en Resend
            </label>
            <input
              id="resend-from-email"
              type="email"
              value={resendFromEmail}
              onChange={(evento) => setResendFromEmail(evento.target.value)}
              maxLength={320}
              placeholder="reservas@tuagencia.com"
              className={CAMPO}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Debe ser un remitente de un dominio verificado en tu cuenta de Resend. Si lo dejas en
              blanco, se usa el email genérico de la agencia.
            </p>
          </div>

          <div className="mt-4">
            <label className={ETIQUETA} htmlFor="resend-api-key">
              API key de Resend
            </label>
            <input
              id="resend-api-key"
              type="password"
              value={resendApiKey}
              onChange={(evento) => setResendApiKey(evento.target.value)}
              maxLength={400}
              autoComplete="off"
              placeholder={
                tieneResendKey
                  ? "•••••••• guardada (escribe una nueva para cambiarla)"
                  : "re_…"
              }
              className={CAMPO}
              disabled={eliminarResendKey}
            />
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <p className="flex items-center gap-1 text-[11px] text-slate-500">
                <ShieldCheck size={12} className="text-emerald-600" />
                {tieneResendKey
                  ? "API key guardada cifrada (AES-256-GCM) en el servidor"
                  : "Sin API key guardada: se usará la global de la plataforma"}
              </p>
              {tieneResendKey ? (
                <label className="flex items-center gap-1.5 text-[11px] font-medium text-rose-600">
                  <input
                    type="checkbox"
                    checked={eliminarResendKey}
                    onChange={(evento) => {
                      setEliminarResendKey(evento.target.checked);
                      if (evento.target.checked) setResendApiKey("");
                    }}
                    className="h-3.5 w-3.5 rounded border-slate-300 accent-rose-600"
                  />
                  <CircleSlash size={12} /> Borrar clave al guardar
                </label>
              ) : null}
            </div>

            {resendKeyIlegible ? (
              <p
                role="alert"
                className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800"
              >
                La API key guardada no se puede descifrar con la clave actual del servidor (¿se ha
                rotado <code>APP_ENCRYPTION_KEY</code>?). Vuelve a pegar la key para reconectar tu
                correo transaccional.
              </p>
            ) : null}
          </div>
        </div>

        )}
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
