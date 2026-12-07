"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarDays,
  FileText,
  LoaderCircle,
  Plus,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
} from "lucide-react";
import {
  asignarDiasLibres,
  cambiarActivoMembresia,
  eliminarDiasLibres,
  invitarOCrearColaboradorEmpresa,
  registrarDocumentoTrabajador,
} from "@/app/actions/empresa";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { fechaHoyISO } from "@/utils/operacion";
import type { ContextoSesion } from "@/utils/sesion";

/**
 * Trabajadores de la empresa activa (v3 §3.2): puestos, documentación con
 * caducidad (avisos a 30 y 7 días) y días libres que bloquean asignaciones.
 */

type Documento = Pick<
  Database["public"]["Tables"]["documentos_trabajador"]["Row"],
  "id" | "usuario_id" | "tipo" | "caduca_el"
>;
type DiaLibre = Pick<
  Database["public"]["Tables"]["dias_libres"]["Row"],
  "id" | "usuario_id" | "fecha_desde" | "fecha_hasta"
>;

type Fila = {
  membresiaId: string;
  usuarioId: string;
  nombre: string;
  puesto: string | null;
  activo: boolean;
  avatarUrl: string | null;
  documentos: Documento[];
  diasLibres: DiaLibre[];
};

const TIPOS_DOCUMENTO = ["Titulación náutica", "Certificado médico", "Seguro"] as const;

function diasHasta(fecha: string | null): number | null {
  if (!fecha) return null;
  const hoy = new Date();
  hoy.setHours(0, 0, 0, 0);
  return Math.floor((new Date(`${fecha}T00:00:00`).getTime() - hoy.getTime()) / 86_400_000);
}

function alertaDocumento(caduca: string | null): { clase: string; texto: string } | null {
  const dias = diasHasta(caduca);
  if (dias === null) return null;
  if (dias < 0) return { clase: "text-red-400", texto: `Caducado hace ${Math.abs(dias)} día(s)` };
  if (dias <= 7) return { clase: "text-red-400", texto: `Caduca en ${dias} día(s)` };
  if (dias <= 30) return { clase: "text-amber-400", texto: `Caduca en ${dias} día(s)` };
  return {
    clase: "text-slate-400",
    texto: `Caduca el ${new Date(`${caduca}T12:00:00`).toLocaleDateString("es-ES")}`,
  };
}

export default function TrabajadoresPage() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cambiando, setCambiando] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const [docUsuario, setDocUsuario] = useState("");
  const [docTipo, setDocTipo] = useState<string>(TIPOS_DOCUMENTO[0]);
  const [docCaduca, setDocCaduca] = useState("");
  const [docArchivo, setDocArchivo] = useState("");

  const [libreUsuario, setLibreUsuario] = useState("");
  const [libreDesde, setLibreDesde] = useState(() => fechaHoyISO());
  const [libreHasta, setLibreHasta] = useState(() => fechaHoyISO());

  // Alta de colaborador (Fase 4): crea usuario en Auth + membresía en la empresa activa.
  const [colNombre, setColNombre] = useState("");
  const [colApellidos, setColApellidos] = useState("");
  const [colEmail, setColEmail] = useState("");
  const [colPassword, setColPassword] = useState("");
  const [colPuesto, setColPuesto] = useState<string>("capitán");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    const contextoActual = await obtenerContextoSesion();
    setContexto(contextoActual);

    const empresaId = contextoActual?.empresaActivaId ?? null;
    if (!empresaId) {
      setFilas([]);
      setCargando(false);
      return;
    }

    const { data: membresias, error: membresiasError } = await supabase
      .from("membresias")
      .select("id, usuario_id, puesto, activo")
      .eq("empresa_id", empresaId)
      .order("created_at", { ascending: true });

    if (membresiasError) {
      setError(membresiasError.message);
      setCargando(false);
      return;
    }

    const lista = membresias ?? [];
    const usuarioIds = lista.map((m) => m.usuario_id);

    if (usuarioIds.length === 0) {
      setFilas([]);
      setCargando(false);
      return;
    }

    const [usuariosRes, documentosRes, diasRes] = await Promise.all([
      supabase
        .from("usuarios")
        .select("id, first_name, last_name, email, avatar_url")
        .in("id", usuarioIds),
      supabase
        .from("documentos_trabajador")
        .select("id, usuario_id, tipo, caduca_el")
        .in("usuario_id", usuarioIds),
      supabase
        .from("dias_libres")
        .select("id, usuario_id, fecha_desde, fecha_hasta")
        .eq("empresa_id", empresaId),
    ]);

    const usuarios = usuariosRes.data ?? [];
    const documentos = documentosRes.data ?? [];
    const dias = diasRes.data ?? [];

    setFilas(
      lista.map((membresia) => {
        const usuario = usuarios.find((u) => u.id === membresia.usuario_id);
        return {
          membresiaId: membresia.id,
          usuarioId: membresia.usuario_id,
          nombre:
            [usuario?.first_name, usuario?.last_name].filter(Boolean).join(" ") ||
            usuario?.email ||
            "Trabajador",
          puesto: membresia.puesto,
          activo: membresia.activo,
          avatarUrl: usuario?.avatar_url ?? null,
          documentos: documentos.filter((d) => d.usuario_id === membresia.usuario_id),
          diasLibres: dias.filter((d) => d.usuario_id === membresia.usuario_id),
        };
      })
    );

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const handleToggle = async (fila: Fila) => {
    setCambiando(fila.membresiaId);
    const resultado = await cambiarActivoMembresia({
      membresiaId: fila.membresiaId,
      activo: !fila.activo,
    });
    setCambiando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(fila.activo ? "Trabajador desactivado." : "Trabajador activado.");
    await cargar();
  };

  const handleDocumento = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await registrarDocumentoTrabajador({
      usuarioId: docUsuario,
      tipo: docTipo as (typeof TIPOS_DOCUMENTO)[number],
      caducaEl: docCaduca,
      archivo: docArchivo,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Documento registrado.");
    setDocCaduca("");
    setDocArchivo("");
    await cargar();
  };

  const handleDiasLibres = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await asignarDiasLibres({
      usuarioId: libreUsuario,
      fechaDesde: libreDesde,
      fechaHasta: libreHasta,
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Días libres asignados.");
    await cargar();
  };

  const handleEliminarDias = async (diasLibresId: string) => {
    if (!window.confirm("¿Eliminar este periodo de días libres?")) return;

    setGuardando(true);
    const resultado = await eliminarDiasLibres({ diasLibresId });
    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Periodo eliminado.");
    await cargar();
  };

  const handleColaborador = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await invitarOCrearColaboradorEmpresa({
      email: colEmail,
      password: colPassword,
      nombre: colNombre,
      apellidos: colApellidos,
      puesto: colPuesto as
        | "capitán"
        | "marinero/azafata"
        | "coordinador de oficina"
        | "comercial"
        | "mantenimiento/limpieza"
        | "personal de servicio",
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(resultado.data.creado ? "Colaborador creado" : "Acceso añadido", {
      description: "Ya puede iniciar sesión con la contraseña indicada.",
    });
    setColNombre("");
    setColApellidos("");
    setColEmail("");
    setColPassword("");
    await cargar();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-2">
          <UserCog className="text-blue-400" size={28} /> Trabajadores
        </h1>
        <p className="text-slate-400 mt-1">
          Equipo de {contexto?.empresaActiva?.empresaNombre ?? "la empresa activa"}: puestos,
          titulaciones y disponibilidad, con avisos antes de que caduque cada documento.
        </p>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      <form
        onSubmit={handleColaborador}
        className="card-luxury space-y-3 p-5"
      >
        <div>
          <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-lux-ink">
            <UserPlus size={18} className="text-lux-sea" /> Dar de alta un colaborador
          </h2>
          <p className="mt-1 text-[11px] text-slate-500">
            Crea el acceso de un capitán, marinero, comercial o coordinador en{" "}
            {contexto?.empresaActiva?.empresaNombre ?? "tu empresa"} sin tocar SQL. Si el email ya
            existe, solo se añade la membresía.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Nombre
            </label>
            <input
              required
              value={colNombre}
              onChange={(e) => setColNombre(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Apellidos
            </label>
            <input
              value={colApellidos}
              onChange={(e) => setColApellidos(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Email
            </label>
            <input
              type="email"
              required
              value={colEmail}
              onChange={(e) => setColEmail(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
              placeholder="persona@empresa.com"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Contraseña temporal
            </label>
            <input
              type="text"
              required
              minLength={8}
              value={colPassword}
              onChange={(e) => setColPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
              placeholder="Mínimo 8 caracteres"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Puesto
            </label>
            <select
              value={colPuesto}
              onChange={(e) => setColPuesto(e.target.value)}
              className="w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20"
            >
              {[
                "capitán",
                "marinero/azafata",
                "coordinador de oficina",
                "comercial",
                "mantenimiento/limpieza",
                "personal de servicio",
              ].map((puesto) => (
                <option key={puesto} value={puesto}>
                  {puesto}
                </option>
              ))}
            </select>
          </div>
        </div>

        <button
          type="submit"
          disabled={guardando}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:opacity-50"
        >
          {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <UserPlus size={16} />}
          Crear acceso
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <form
          onSubmit={handleDocumento}
          className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3"
        >
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <FileText size={16} className="text-blue-400" /> Registrar / renovar documento
          </h2>
          <select
            required
            value={docUsuario}
            onChange={(e) => setDocUsuario(e.target.value)}
            className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
          >
            <option value="">Elige trabajador</option>
            {filas.map((fila) => (
              <option key={fila.usuarioId} value={fila.usuarioId}>
                {fila.nombre}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <select
              value={docTipo}
              onChange={(e) => setDocTipo(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            >
              {TIPOS_DOCUMENTO.map((tipo) => (
                <option key={tipo} value={tipo}>
                  {tipo}
                </option>
              ))}
            </select>
            <input
              type="date"
              required
              value={docCaduca}
              onChange={(e) => setDocCaduca(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
              aria-label="Fecha de caducidad"
            />
          </div>
          <input
            type="url"
            placeholder="URL del archivo (opcional)"
            value={docArchivo}
            onChange={(e) => setDocArchivo(e.target.value)}
            className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
          />
          <button
            type="submit"
            disabled={guardando || filas.length === 0}
            className="w-full bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2 rounded-lg text-sm disabled:opacity-50 flex items-center justify-center gap-1"
          >
            {guardando ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}
            Guardar documento
          </button>
        </form>

        <form
          onSubmit={handleDiasLibres}
          className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3"
        >
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <CalendarDays size={16} className="text-amber-400" /> Asignar días libres
          </h2>
          <select
            required
            value={libreUsuario}
            onChange={(e) => setLibreUsuario(e.target.value)}
            className="w-full bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
          >
            <option value="">Elige trabajador</option>
            {filas.map((fila) => (
              <option key={fila.usuarioId} value={fila.usuarioId}>
                {fila.nombre}
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              required
              value={libreDesde}
              onChange={(e) => setLibreDesde(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
              aria-label="Fecha desde"
            />
            <input
              type="date"
              required
              value={libreHasta}
              onChange={(e) => setLibreHasta(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
              aria-label="Fecha hasta"
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Un día libre impide asignar al trabajador a una salida de esa fecha.
          </p>
          <button
            type="submit"
            disabled={guardando || filas.length === 0}
            className="w-full bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border border-amber-500/30 font-semibold py-2 rounded-lg text-sm disabled:opacity-50 flex items-center justify-center gap-1"
          >
            {guardando ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}
            Asignar días libres
          </button>
        </form>
      </div>

      {cargando ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
          <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> Cargando trabajadores...
        </div>
      ) : filas.length === 0 ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
          No hay trabajadores en esta empresa.
        </div>
      ) : (
        <div className="space-y-3">
          {filas.map((fila) => (
            <article
              key={fila.membresiaId}
              className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-full border-2 border-lux-champagne/60 bg-white ring-2 ring-white">
                    {fila.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={fila.avatarUrl}
                        alt={fila.nombre}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-lux-navy to-lux-sea font-display text-base font-semibold text-white">
                        {fila.nombre.trim().charAt(0).toUpperCase() || "T"}
                      </span>
                    )}
                  </div>
                  <div>
                    <p className="text-white font-semibold flex items-center gap-2">
                      <UserCheck
                        size={15}
                        className={fila.activo ? "text-emerald-400" : "text-slate-500"}
                      />
                      {fila.nombre}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {fila.puesto ?? "Sin puesto"} ·{" "}
                      {fila.activo ? (
                        <span className="text-emerald-400">activo</span>
                      ) : (
                        <span className="text-slate-500">inactivo</span>
                      )}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggle(fila)}
                  disabled={cambiando === fila.membresiaId}
                  className={`shrink-0 text-xs font-semibold px-3 py-2 rounded-lg border transition-colors disabled:opacity-50 flex items-center gap-1 ${
                    fila.activo
                      ? "bg-red-500/10 border-red-500/30 text-red-300 hover:bg-red-500/20"
                      : "bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20"
                  }`}
                >
                  {cambiando === fila.membresiaId ? (
                    <LoaderCircle size={14} className="animate-spin" />
                  ) : fila.activo ? (
                    <UserX size={14} />
                  ) : (
                    <UserCheck size={14} />
                  )}
                  {fila.activo ? "Desactivar" : "Activar"}
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold tracking-wider text-slate-500 mb-1 flex items-center gap-1">
                    <FileText size={11} /> Documentación
                  </p>
                  {fila.documentos.length === 0 ? (
                    <p className="text-slate-500 italic">Sin documentos registrados.</p>
                  ) : (
                    <ul className="space-y-1">
                      {fila.documentos.map((documento) => {
                        const alerta = alertaDocumento(documento.caduca_el);
                        const vencido = (diasHasta(documento.caduca_el) ?? 1) < 0;
                        return (
                          <li key={documento.id} className="flex items-start justify-between gap-2">
                            <span className="text-slate-200 flex items-center gap-1">
                              {vencido && <AlertTriangle size={11} className="text-red-400" />}
                              {documento.tipo}
                            </span>
                            {alerta && <span className={alerta.clase}>{alerta.texto}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="bg-white/5 border border-white/10 rounded-xl p-3">
                  <p className="text-[10px] uppercase font-bold tracking-wider text-slate-500 mb-1 flex items-center gap-1">
                    <CalendarDays size={11} /> Días libres
                  </p>
                  {fila.diasLibres.length === 0 ? (
                    <p className="text-slate-500 italic">Sin periodos asignados.</p>
                  ) : (
                    <ul className="space-y-1">
                      {fila.diasLibres.map((dia) => (
                        <li key={dia.id} className="flex items-center justify-between gap-2">
                          <span className="text-slate-200">
                            {dia.fecha_desde} → {dia.fecha_hasta}
                          </span>
                          <button
                            type="button"
                            onClick={() => void handleEliminarDias(dia.id)}
                            disabled={guardando}
                            className="text-red-400 hover:text-red-300 disabled:opacity-40"
                            aria-label="Eliminar días libres"
                          >
                            <Trash2 size={12} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}