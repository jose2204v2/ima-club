"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/utils/client";
import { actualizarAvatarPerfil } from "@/app/actions/empresa";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { toast } from "sonner";
import { Camera, CheckCircle2, LoaderCircle, Trash2, UserRound, Languages } from "lucide-react";
import { useIdioma } from "../components/IdiomaProvider";
import { TIPOS_IMAGEN, validarArchivoSeguro } from "@/utils/archivos-seguros";

/**
 * Tarjeta «Mi Perfil y Foto» de Configuración (Fase 5).
 *
 * - Sube la foto al bucket `avatares` en `<auth.uid()>/avatar-<ts>.<ext>` (la
 *   política RLS de `storage.objects` solo permite escribir en la carpeta propia
 *   del usuario autenticado).
 * - Guarda `usuarios.avatar_url` y el nombre con la Server Action
 *   `actualizarAvatarPerfil` (Zod + RLS de `usuarios`).
 * - Previsualización circular con borde champán, barra de progreso y estado.
 */

const TIPOS_PERMITIDOS = ["image/jpeg", "image/png", "image/webp", "image/avif"];
const TAMANO_MAXIMO = 5 * 1024 * 1024; // 5 MB, igual que el límite del bucket

const ETIQUETA = "mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500";
const CAMPO =
  "min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20";

export default function PerfilFoto() {
  const { idioma, t, cambiarIdioma, guardandoIdioma } = useIdioma();
  const supabase = useMemo(() => createClient(), []);
  const inputRef = useRef<HTMLInputElement>(null);

  const [usuarioId, setUsuarioId] = useState<string | null>(null);
  const [authId, setAuthId] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [apellidos, setApellidos] = useState("");

  const [cargando, setCargando] = useState(true);
  const [progreso, setProgreso] = useState(0);
  const [ocupado, setOcupado] = useState(false);
  const [estado, setEstado] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true`.
  const cargar = useCallback(async () => {
    const contexto = await obtenerContextoSesion();
    const { data: sesion } = await supabase.auth.getUser();

    const idPerfil = contexto?.usuarioId ?? null;
    setUsuarioId(idPerfil);
    setAuthId(sesion?.user?.id ?? null);
    setEmail(contexto?.email ?? sesion?.user?.email ?? null);

    if (!idPerfil) {
      setCargando(false);
      return;
    }

    const { data } = await supabase
      .from("usuarios")
      .select("first_name, last_name, avatar_url")
      .eq("id", idPerfil)
      .maybeSingle();

    setNombre(data?.first_name ?? "");
    setApellidos(data?.last_name ?? "");
    setAvatarUrl(data?.avatar_url ?? null);
    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const guardarPerfil = async (urlFoto: string | null, mensajeExito: string) => {
    setProgreso(85);
    setEstado("Guardando tu perfil…");

    const resultado = await actualizarAvatarPerfil({
      avatarUrl: urlFoto,
      nombre,
      apellidos,
    });

    if (!resultado.ok) {
      setError(resultado.error);
      setEstado(null);
      setProgreso(0);
      toast.error(resultado.error);
      return false;
    }

    setProgreso(100);
    setEstado(mensajeExito);
    toast.success(mensajeExito);
    window.setTimeout(() => setProgreso(0), 1400);
    return true;
  };

  const subirFoto = async (archivo: File) => {
    setError(null);

    // Fase 8: se valida el contenido real del archivo (Magic Bytes) además del
    // tamaño, para que un ejecutable renombrado no llegue al bucket `avatares`.
    const revision = await validarArchivoSeguro(archivo, {
      tiposPermitidos: TIPOS_IMAGEN,
      tamanoMaximo: TAMANO_MAXIMO,
    });

    if (!revision.ok) {
      setError(revision.error);
      toast.error(revision.error);
      return;
    }
    if (!authId) {
      const mensaje = "No se pudo identificar tu sesión. Recarga la página.";
      setError(mensaje);
      toast.error(mensaje);
      return;
    }

    setOcupado(true);
    setProgreso(15);
    setEstado("Subiendo la foto…");

    const extension = (archivo.name.split(".").pop() ?? "jpg").toLowerCase();
    const ruta = `${authId}/avatar-${Date.now()}.${extension}`;

    const { error: errorSubida } = await supabase.storage
      .from("avatares")
      .upload(ruta, archivo, { cacheControl: "3600", upsert: true, contentType: archivo.type });

    if (errorSubida) {
      setError(errorSubida.message);
      setEstado(null);
      setProgreso(0);
      setOcupado(false);
      toast.error("No se pudo subir la foto: " + errorSubida.message);
      return;
    }

    setProgreso(65);
    const { data: publica } = supabase.storage.from("avatares").getPublicUrl(ruta);
    const url = publica.publicUrl;

    const guardado = await guardarPerfil(url, "Foto de perfil actualizada");
    if (guardado) setAvatarUrl(url);

    setOcupado(false);
  };

  const quitarFoto = async () => {
    setOcupado(true);
    setError(null);
    const guardado = await guardarPerfil(null, "Foto de perfil eliminada");
    if (guardado) setAvatarUrl(null);
    if (inputRef.current) inputRef.current.value = "";
    setOcupado(false);
  };

  const guardarDatos = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    setProgreso(40);
    setEstado("Guardando tus datos…");
    const guardado = await guardarPerfil(avatarUrl, "Datos del perfil actualizados");
    if (!guardado) setProgreso(0);
    setOcupado(false);
  };

  const inicial = (nombre || email || "U").trim().charAt(0).toUpperCase();

  return (
    <section data-seccion-tour="perfil-foto-idioma" className="card-luxury relative min-w-0 overflow-x-clip p-5 md:p-6">
      <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-champagne via-lux-turquoise to-transparent" />

      <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
        <div className="flex items-center gap-5">
          <div className="relative">
            <div className="h-24 w-24 overflow-hidden rounded-full border-[3px] border-lux-champagne/70 bg-lux-ivory shadow-[var(--shadow-card)] ring-4 ring-white">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={nombre ? `Foto de perfil de ${nombre}` : "Foto de perfil"}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-lux-navy to-lux-sea font-display text-3xl font-semibold text-white">
                  {inicial || <UserRound size={30} />}
                </div>
              )}
            </div>
            <span className="absolute -bottom-1 -right-1 inline-flex h-8 w-8 items-center justify-center rounded-full border border-white bg-gradient-to-br from-lux-sea to-lux-turquoise text-white shadow-[var(--shadow-glow-sea)]">
              <Camera size={15} />
            </span>
          </div>

          <div className="min-w-0">
            <p className="lux-eyebrow text-lux-champagne">Mi Perfil y Foto</p>
            <h2 className="mt-1 font-display text-2xl font-semibold tracking-tight text-lux-ink">
              Tu imagen profesional
            </h2>
            <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">
              Esta foto aparece en el panel, en el equipo de trabajadores y en las propuestas que
              diseñas para tus clientes.
            </p>
            {email ? <p className="mt-1 truncate text-[11px] text-slate-400">{email}</p> : null}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept={TIPOS_PERMITIDOS.join(",")}
            className="hidden"
            onChange={(evento) => {
              const archivo = evento.target.files?.[0];
              if (archivo) void subirFoto(archivo);
            }}
          />
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={ocupado || cargando || !usuarioId}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:opacity-50"
          >
            {ocupado ? <LoaderCircle size={16} className="animate-spin" /> : <Camera size={16} />}
            {avatarUrl ? "Cambiar foto" : "Subir foto"}
          </button>
          {avatarUrl ? (
            <button
              type="button"
              onClick={() => void quitarFoto()}
              disabled={ocupado}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm font-medium text-slate-600 transition-colors hover:border-rose-200 hover:text-rose-600 disabled:opacity-50"
            >
              <Trash2 size={15} /> Quitar
            </button>
          ) : null}
        </div>
      </div>

      {(progreso > 0 || estado || error) && (
        <div className="mt-5 space-y-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-900/8">
            <div
              className="h-full rounded-full bg-gradient-to-r from-lux-champagne via-lux-turquoise to-lux-sea transition-all duration-500"
              style={{ width: `${Math.min(Math.max(progreso, 4), 100)}%` }}
            />
          </div>
          {error ? (
            <p role="alert" className="text-xs font-medium text-rose-600">
              {error}
            </p>
          ) : estado ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              {progreso >= 100 ? (
                <CheckCircle2 size={13} className="text-emerald-600" />
              ) : (
                <LoaderCircle size={13} className="animate-spin text-lux-sea" />
              )}
              {estado}
            </p>
          ) : null}
        </div>
      )}

      <form onSubmit={guardarDatos} className="mt-6 grid gap-4 sm:grid-cols-2">
        <div>
          <label className={ETIQUETA} htmlFor="perfil-nombre">
            Nombre
          </label>
          <input
            id="perfil-nombre"
            value={nombre}
            onChange={(evento) => setNombre(evento.target.value)}
            className={CAMPO}
            placeholder="Tu nombre"
            autoComplete="given-name"
          />
        </div>
        <div>
          <label className={ETIQUETA} htmlFor="perfil-apellidos">
            Apellidos
          </label>
          <input
            id="perfil-apellidos"
            value={apellidos}
            onChange={(evento) => setApellidos(evento.target.value)}
            className={CAMPO}
            placeholder="Tus apellidos"
            autoComplete="family-name"
          />
        </div>
        <div className="sm:col-span-2 rounded-xl border border-slate-900/10 bg-slate-50/60 p-4">
          <p className={ETIQUETA}>
            <Languages size={13} className="mr-1 inline" />
            {t("config.idioma-titulo")}
          </p>
          <p className="mb-3 text-xs leading-relaxed text-slate-500">{t("config.idioma-descripcion")}</p>
          <div className="flex items-center gap-2" role="group" aria-label={t("config.idioma-titulo")}>
            <button
              type="button"
              disabled={guardandoIdioma}
              onClick={() => void cambiarIdioma("es")}
              aria-pressed={idioma === "es"}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${idioma === "es" ? "border border-lux-sea bg-lux-sea text-white" : "border border-slate-900/15 bg-white text-lux-ink hover:border-lux-sea/40"}`}
            >
              <span aria-hidden="true">🇪🇸</span> Español
            </button>
            <button
              type="button"
              disabled={guardandoIdioma}
              onClick={() => void cambiarIdioma("en")}
              aria-pressed={idioma === "en"}
              className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${idioma === "en" ? "border border-lux-sea bg-lux-sea text-white" : "border border-slate-900/15 bg-white text-lux-ink hover:border-lux-sea/40"}`}
            >
              <span aria-hidden="true">🇬🇧</span> English
            </button>
            {guardandoIdioma ? (
              <span className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                <LoaderCircle size={13} className="animate-spin text-lux-sea" />
                {t("config.idioma-guardando")}
              </span>
            ) : (
              <span className="text-xs font-medium text-emerald-600">{t("config.idioma-guardado")}</span>
            )}
          </div>
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={ocupado || cargando || !usuarioId}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-900/12 bg-white px-4 py-2.5 text-sm font-semibold text-lux-ink transition-colors hover:border-lux-sea/30 hover:bg-slate-50 disabled:opacity-50"
          >
            {ocupado ? <LoaderCircle size={16} className="animate-spin" /> : null}
            Guardar datos del perfil
          </button>
        </div>
      </form>

    </section>
  );
}

