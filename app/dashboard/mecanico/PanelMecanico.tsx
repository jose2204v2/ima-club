"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  Camera,
  Check,
  History,
  LoaderCircle,
  Plus,
  Ship,
  Wrench,
} from "lucide-react";
import PageHeaderNautico from "@/app/dashboard/components/PageHeaderNautico";
import {
  ESTADOS_FLOTA,
  etiquetaEstadoFlota,
  tonoEstadoFlota,
  type EstadoFlota,
} from "@/utils/brief-v1";
import {
  actualizarEstadoFlota,
  cerrarIncidenciaMecanica,
  registrarIncidenciaFlota,
} from "@/app/actions/brief-v1";

/**
 * Vista mecánico (Brief Técnico v1.0 §D). Tres bloques:
 *  1. Flota: estado operativo (`barcos.estado_flota`) con nota y fecha.
 *  2. Incidencias abiertas: cierre con coste, detalle y fotos → historial.
 *  3. Historial mecánico del barco con costes y evidencias.
 */

export type BarcoFlota = {
  id: string;
  nombre: string;
  capacidad: number;
  estado_flota: string;
  estado_flota_notas: string | null;
  estado_flota_desde: string | null;
};

export type IncidenciaFlotaVista = {
  id: string;
  barco_id: string;
  tipo: string;
  descripcion: string;
  media_urls: string[];
  status: string;
  created_at: string | null;
  es_fuerza_mayor: boolean;
};

export type HistorialMecanico = {
  id: string;
  barco_id: string;
  tipo: string;
  titulo: string;
  detalle: string | null;
  media_urls: string[];
  coste: number | null;
  creado_el: string;
};

const TIPOS_INCIDENCIA: ReadonlyArray<{ valor: string; etiqueta: string }> = [
  { valor: "averia", etiqueta: "Avería" },
  { valor: "meteorologia", etiqueta: "Meteorología" },
  { valor: "no_show", etiqueta: "No show" },
  { valor: "retraso_cliente", etiqueta: "Retraso del cliente" },
  { valor: "otro", etiqueta: "Otro" },
];

function etiquetaTipo(tipo: string): string {
  return TIPOS_INCIDENCIA.find((t) => t.valor === tipo)?.etiqueta ?? tipo;
}

function fechaCorta(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString();
}

export default function PanelMecanico({
  barcos,
  incidencias,
  historial,
}: {
  barcos: BarcoFlota[];
  incidencias: IncidenciaFlotaVista[];
  historial: HistorialMecanico[];
}) {
  const nombreBarco = (id: string): string =>
    barcos.find((b) => b.id === id)?.nombre ?? "Barco";

  return (
    <div className="space-y-5">
      <PageHeaderNautico
        eyebrow="Vista mecánico"
        titulo="Flota, incidencias e historial"
        subtitulo="Marca el estado operativo de cada barco, cierra las incidencias abiertas con su coste y fotos, y consulta el historial mecánico. Lo que registras aquí es lo que ve el armador antes de cada salida."
        icono={Wrench}
        pills={[
          { texto: `${barcos.length} barcos`, tono: "turquesa" },
          { texto: `${incidencias.filter((i) => i.status !== "resuelta").length} incidencias abiertas`, tono: "oro" },
        ]}
      />

      <section data-seccion-tour="mecanico-flota" className="card-luxury space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
          <Ship size={18} className="text-lux-sea" /> Estado de la flota
        </h2>
        {barcos.length === 0 ? (
          <p className="text-sm text-slate-500">
            No hay barcos visibles para tu usuario. Pide al armador que te asigne a su empresa.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {barcos.map((barco) => (
              <BarcoFlotaCard key={barco.id} barco={barco} />
            ))}
          </div>
        )}
      </section>
      <section data-seccion-tour="mecanico-incidencias" className="card-luxury space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
          <AlertTriangle size={18} className="text-rose-500" /> Incidencias abiertas
        </h2>
        {incidencias.length === 0 ? (
          <p className="text-sm text-slate-500">No hay incidencias abiertas en tu flota.</p>
        ) : (
          <div className="grid gap-3 lg:grid-cols-2">
            {incidencias.map((incidencia) => (
              <IncidenciaCard
                key={incidencia.id}
                incidencia={incidencia}
                barco={nombreBarco(incidencia.barco_id)}
              />
            ))}
          </div>
        )}
      </section>

      <section
        data-seccion-tour="mecanico-nueva-incidencia"
        className="card-luxury space-y-4 p-5"
      >
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
          <Plus size={18} className="text-lux-sea" /> Abrir incidencia de flota
        </h2>
        <NuevaIncidenciaForm barcos={barcos} />
      </section>

      <section data-seccion-tour="mecanico-historial" className="card-luxury space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
          <History size={18} className="text-lux-champagne" /> Historial mecánico
        </h2>
        {historial.length === 0 ? (
          <p className="text-sm text-slate-500">
            Aún no hay reparaciones archivadas. Al cerrar una incidencia se guarda aquí con su
            coste y sus fotos.
          </p>
        ) : (
          <ul className="space-y-3">
            {historial.map((h) => (
              <li
                key={h.id}
                className="rounded-2xl border border-slate-900/8 bg-white p-4 shadow-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-lux-champagne">
                      {nombreBarco(h.barco_id)} · {etiquetaTipo(h.tipo)}
                    </p>
                    <h3 className="mt-1 font-display text-base font-semibold text-lux-ink">
                      {h.titulo}
                    </h3>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-semibold text-lux-ink">
                      {h.coste === null ? "Sin coste" : `${h.coste.toFixed(2)} €`}
                    </p>
                    <p className="text-[11px] text-slate-500">{fechaCorta(h.creado_el)}</p>
                  </div>
                </div>
                {h.detalle ? (
                  <p className="mt-2 whitespace-pre-line text-sm text-slate-600">{h.detalle}</p>
                ) : null}
                {h.media_urls.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {h.media_urls.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-lux-sea/50 hover:text-lux-sea"
                      >
                        <Camera size={12} /> Foto
                      </a>
                    ))}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-slate-500">
          El armador consulta este historial desde{" "}
          <Link href="/dashboard/boats" className="font-semibold text-lux-sea hover:underline">
            Flota
          </Link>
          ; cada cierre queda sellado con tu usuario y la fecha.
        </p>
      </section>
    </div>
  );
}

function BarcoFlotaCard({ barco }: { barco: BarcoFlota }) {
  const router = useRouter();
  const [estado, setEstado] = useState<EstadoFlota>(
    (barco.estado_flota as EstadoFlota) ?? "operativo"
  );
  const [notas, setNotas] = useState(barco.estado_flota_notas ?? "");
  const [guardando, setGuardando] = useState(false);

  const guardar = async () => {
    setGuardando(true);
    const resultado = await actualizarEstadoFlota({
      barcoId: barco.id,
      estado,
      notas: notas.trim() || undefined,
    });
    setGuardando(false);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("Estado de flota actualizado");
    router.refresh();
  };

  const sinCambios =
    estado === barco.estado_flota && (notas.trim() || null) === (barco.estado_flota_notas ?? null);

  return (
    <article className="rounded-2xl border border-slate-900/8 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-display text-base font-semibold text-lux-ink">
            {barco.nombre}
          </h3>
          <p className="text-[11px] text-slate-500">
            {barco.capacidad} pax · desde {fechaCorta(barco.estado_flota_desde)}
          </p>
        </div>
        <span
          className={`lux-pill shrink-0 border ${tonoEstadoFlota(barco.estado_flota)}`}
        >
          {etiquetaEstadoFlota(barco.estado_flota)}
        </span>
      </div>

      <label className="mt-3 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Estado
      </label>
      <select
        value={estado}
        onChange={(e) => setEstado(e.target.value as EstadoFlota)}
        className="mt-1 w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea"
      >
        {ESTADOS_FLOTA.map((opcion) => (
          <option key={opcion.valor} value={opcion.valor}>
            {opcion.etiqueta}
          </option>
        ))}
      </select>

      <label className="mt-2 block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Nota para el armador
      </label>
      <textarea
        value={notas}
        onChange={(e) => setNotas(e.target.value)}
        rows={2}
        maxLength={600}
        placeholder="P. ej. cambio de aceite pendiente, hélice revisada…"
        className="mt-1 w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea"
      />

      <button
        type="button"
        onClick={() => void guardar()}
        disabled={guardando || sinCambios}
        data-seccion-tour={`mecanico-guardar-${barco.id}`}
        className="btn-lux mt-3 w-full justify-center disabled:cursor-not-allowed disabled:opacity-50"
      >
        {guardando ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
        Guardar estado
      </button>
    </article>
  );
}

function IncidenciaCard({
  incidencia,
  barco,
}: {
  incidencia: IncidenciaFlotaVista;
  barco: string;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [titulo, setTitulo] = useState(`${etiquetaTipo(incidencia.tipo)} · ${barco}`);
  const [detalle, setDetalle] = useState("");
  const [coste, setCoste] = useState("");
  const [fotos, setFotos] = useState("");
  const [estadoFlota, setEstadoFlota] = useState<"" | EstadoFlota>("");
  const [cerrando, setCerrando] = useState(false);

  const cerrar = async () => {
    if (titulo.trim().length < 3) {
      toast.error("Indica un título para el historial.");
      return;
    }
    const mediaUrls = fotos
      .split(/[\n,\s]+/)
      .map((u) => u.trim())
      .filter((u) => u.length > 0);
    if (mediaUrls.some((u) => !/^https?:\/\//i.test(u))) {
      toast.error("Las fotos deben ser URLs http(s) válidas, una por línea.");
      return;
    }
    setCerrando(true);
    const resultado = await cerrarIncidenciaMecanica({
      incidenciaId: incidencia.id,
      titulo: titulo.trim(),
      detalle: detalle.trim() || undefined,
      coste: coste.trim() === "" ? null : Number(coste.replace(",", ".")),
      mediaUrls,
      estadoFlota: estadoFlota || undefined,
    });
    setCerrando(false);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("Incidencia cerrada y archivada en el historial");
    setAbierto(false);
    router.refresh();
  };

  return (
    <article className="rounded-2xl border border-slate-900/8 bg-white p-4 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-lux-champagne">
            {barco} · {etiquetaTipo(incidencia.tipo)}
            {incidencia.es_fuerza_mayor ? " · Fuerza mayor" : ""}
          </p>
          <h3 className="mt-1 font-display text-base font-semibold text-lux-ink">
            {incidencia.status === "en_revision" ? "En revisión" : "Abierta"}
          </h3>
          <p className="mt-1 text-xs text-slate-500">{fechaCorta(incidencia.created_at)}</p>
        </div>
        <span className="lux-pill border border-amber-200 bg-amber-100 text-amber-900">
          {incidencia.media_urls.length} fotos
        </span>
      </div>

      <p className="mt-2 whitespace-pre-line text-sm text-slate-600">
        {incidencia.descripcion || "Sin descripción."}
      </p>

      {incidencia.media_urls.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {incidencia.media_urls.map((url) => (
            <a
              key={url}
              href={url}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full border border-slate-900/10 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600 transition-colors hover:border-lux-sea/50 hover:text-lux-sea"
            >
              <Camera size={12} /> Ver foto
            </a>
          ))}
        </div>
      ) : null}

      {!abierto ? (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          data-seccion-tour="mecanico-cerrar-incidencia"
          className="btn-lux mt-3 w-full justify-center"
        >
          <Check size={16} /> Cerrar incidencia
        </button>
      ) : (
        <FormularioCierre
          titulo={titulo}
          setTitulo={setTitulo}
          detalle={detalle}
          setDetalle={setDetalle}
          coste={coste}
          setCoste={setCoste}
          fotos={fotos}
          setFotos={setFotos}
          estadoFlota={estadoFlota}
          setEstadoFlota={setEstadoFlota}
          cerrando={cerrando}
          onCerrar={() => void cerrar()}
          onCancelar={() => setAbierto(false)}
        />
      )}
    </article>
  );
}

const CAMPO =
  "w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none focus:border-lux-sea";

function FormularioCierre({
  titulo,
  setTitulo,
  detalle,
  setDetalle,
  coste,
  setCoste,
  fotos,
  setFotos,
  estadoFlota,
  setEstadoFlota,
  cerrando,
  onCerrar,
  onCancelar,
}: {
  titulo: string;
  setTitulo: (valor: string) => void;
  detalle: string;
  setDetalle: (valor: string) => void;
  coste: string;
  setCoste: (valor: string) => void;
  fotos: string;
  setFotos: (valor: string) => void;
  estadoFlota: "" | EstadoFlota;
  setEstadoFlota: (valor: "" | EstadoFlota) => void;
  cerrando: boolean;
  onCerrar: () => void;
  onCancelar: () => void;
}) {
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-slate-900/8 bg-slate-50/70 p-3">
      <input
        value={titulo}
        onChange={(e) => setTitulo(e.target.value)}
        maxLength={180}
        placeholder="Título del historial"
        className={CAMPO}
      />
      <textarea
        value={detalle}
        onChange={(e) => setDetalle(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="Trabajo realizado, piezas cambiadas…"
        className={CAMPO}
      />
      <div className="grid gap-2 sm:grid-cols-2">
        <input
          value={coste}
          onChange={(e) => setCoste(e.target.value)}
          inputMode="decimal"
          placeholder="Coste (€)"
          className={CAMPO}
        />
        <select
          value={estadoFlota}
          onChange={(e) => setEstadoFlota(e.target.value as "" | EstadoFlota)}
          className={CAMPO}
        >
          <option value="">No cambiar estado del barco</option>
          {ESTADOS_FLOTA.map((opcion) => (
            <option key={opcion.valor} value={opcion.valor}>
              Pasar a {opcion.etiqueta.toLowerCase()}
            </option>
          ))}
        </select>
      </div>
      <textarea
        value={fotos}
        onChange={(e) => setFotos(e.target.value)}
        rows={2}
        placeholder="URLs de fotos (una por línea)"
        className={CAMPO}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onCerrar}
          disabled={cerrando}
          className="btn-lux justify-center disabled:opacity-50"
        >
          {cerrando ? <LoaderCircle size={16} className="animate-spin" /> : <Check size={16} />}
          Archivar en historial
        </button>
        <button
          type="button"
          onClick={onCancelar}
          className="rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm font-semibold text-slate-600 hover:border-slate-900/25"
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}

function NuevaIncidenciaForm({ barcos }: { barcos: BarcoFlota[] }) {
  const router = useRouter();
  const [barcoId, setBarcoId] = useState(barcos[0]?.id ?? "");
  const [tipo, setTipo] = useState("averia");
  const [descripcion, setDescripcion] = useState("");
  const [enviando, setEnviando] = useState(false);

  if (barcos.length === 0) {
    return (
      <p className="text-sm text-slate-500">
        Necesitas al menos un barco asignado para abrir una incidencia de flota.
      </p>
    );
  }

  const enviar = async () => {
    if (descripcion.trim().length < 5) {
      toast.error("Describe la incidencia (mínimo 5 caracteres).");
      return;
    }
    setEnviando(true);
    const resultado = await registrarIncidenciaFlota({
      barcoId,
      tipo: tipo as "averia" | "meteorologia" | "no_show" | "retraso_cliente" | "otro",
      descripcion: descripcion.trim(),
    });
    setEnviando(false);
    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }
    toast.success("Incidencia abierta");
    setDescripcion("");
    router.refresh();
  };

  return (
    <div className="grid gap-2 md:grid-cols-[1fr_1fr_2fr_auto] md:items-end">
      <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Barco
        <select
          value={barcoId}
          onChange={(e) => setBarcoId(e.target.value)}
          className={`${CAMPO} mt-1`}
        >
          {barcos.map((barco) => (
            <option key={barco.id} value={barco.id}>
              {barco.nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Tipo
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={`${CAMPO} mt-1`}>
          {TIPOS_INCIDENCIA.map((opcion) => (
            <option key={opcion.valor} value={opcion.valor}>
              {opcion.etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Descripción
        <textarea
          value={descripcion}
          onChange={(e) => setDescripcion(e.target.value)}
          rows={2}
          maxLength={2000}
          placeholder="Qué has visto, en qué motor o zona, si impide la salida…"
          className={`${CAMPO} mt-1`}
        />
      </label>
      <button
        type="button"
        onClick={() => void enviar()}
        disabled={enviando}
        className="btn-lux justify-center disabled:opacity-50"
      >
        {enviando ? <LoaderCircle size={16} className="animate-spin" /> : <Plus size={16} />}
        Abrir incidencia
      </button>
    </div>
  );
}




