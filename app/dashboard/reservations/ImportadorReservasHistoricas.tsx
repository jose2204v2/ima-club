"use client";

import { useCallback, useRef, useState } from "react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ClipboardPaste, FileUp, Loader2, Plus, Trash2, X } from "lucide-react";
import {
  importarReservasHistoricas,
  type ResultadoImportacion,
} from "@/app/actions/reservas-historicas";
import {
  ANIO_HISTORICO_DESDE,
  ANIO_HISTORICO_HASTA,
  ESTADOS_IMPORTADOS,
  nuevaFilaVacia,
  type BarcoImportable,
  type EstadoImportado,
  type FilaImportada,
} from "@/utils/importador-reservas";

/**
 * Importador de reservas históricas 2023-2026 (migración `0051`).
 *
 * Tres pasos dentro del mismo modal:
 * 1. Cargar: sube el PDF del libro de reservas a `/api/reservas/extraer-pdf`
 *    o pega el texto a mano (respaldo cuando el PDF es un escaneo sin capa de
 *    texto: `valida === false`).
 * 2. Revisar: tabla editable con lo detectado —fecha, barco, franja, cliente,
 *    contacto, importe y estado—, con los avisos del parser por fila, alta y
 *    baja de filas.
 * 3. Importar: `importarReservasHistoricas` resuelve/crea el cliente y guarda
 *    las reservas como históricas (`es_historica = true`, sin disponibilidad,
 *    sin emails). Reimportar el mismo archivo omite lo ya cargado.
 */

type RespuestaExtraccion = {
  texto: string;
  valida: boolean;
  aviso: string | null;
  hash: string;
  archivoNombre: string | null;
  filas: FilaImportada[];
  barcos: BarcoImportable[];
};

const CLASE_INPUT =
  "w-full rounded-md border border-white/10 bg-white px-2 py-1.5 text-xs text-lux-ink outline-none focus:border-blue-500";
const CLASE_CAMPO = "bg-white/5 rounded-lg border border-white/10 p-2";

export default function ImportadorReservasHistoricas({
  abierto,
  onCerrar,
  onImportado,
}: {
  abierto: boolean;
  onCerrar: () => void;
  /** Refresca listas, tarjetas y KPI de la pantalla tras importar. */
  onImportado: () => void | Promise<void>;
}) {
  const inputArchivo = useRef<HTMLInputElement | null>(null);
  const [archivoNombre, setArchivoNombre] = useState("");
  const [hash, setHash] = useState("");
  const [texto, setTexto] = useState("");
  const [modoTexto, setModoTexto] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [filas, setFilas] = useState<FilaImportada[]>([]);
  const [barcos, setBarcos] = useState<BarcoImportable[]>([]);
  const [extrayendo, setExtrayendo] = useState(false);
  const [importando, setImportando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoImportacion | null>(null);

  const reiniciar = useCallback(() => {
    setArchivoNombre("");
    setHash("");
    setTexto("");
    setModoTexto(false);
    setAviso(null);
    setFilas([]);
    setError(null);
    setResultado(null);
    if (inputArchivo.current) inputArchivo.current.value = "";
  }, []);

  const cerrar = useCallback(() => {
    if (importando) return;
    reiniciar();
    onCerrar();
  }, [importando, onCerrar, reiniciar]);

  const extraer = useCallback(async (form: FormData) => {
    setExtrayendo(true);
    setError(null);
    setResultado(null);
    try {
      const respuesta = await fetch("/api/reservas/extraer-pdf", { method: "POST", body: form });
      const cuerpo = (await respuesta.json()) as RespuestaExtraccion & { error?: string };
      if (!respuesta.ok) throw new Error(cuerpo.error ?? "No se ha podido leer el archivo.");

      setTexto(cuerpo.texto ?? "");
      setAviso(cuerpo.aviso ?? null);
      setBarcos(cuerpo.barcos ?? []);
      setArchivoNombre(cuerpo.archivoNombre ?? "texto pegado");
      setHash(cuerpo.hash ?? "");
      setFilas(cuerpo.filas ?? []);

      if (!cuerpo.valida) {
        setModoTexto(true);
        toast.warning(cuerpo.aviso ?? "El PDF no tiene texto legible. Pega las reservas a mano.");
      } else if ((cuerpo.filas ?? []).length === 0) {
        setModoTexto(true);
        toast.warning("No se han detectado reservas. Corrige el texto y pulsa «Analizar texto».");
      } else {
        setModoTexto(false);
        toast.success(`${cuerpo.filas.length} reservas detectadas. Revisa y corrige antes de importar.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al extraer el PDF.");
    } finally {
      setExtrayendo(false);
    }
  }, []);

  const alSeleccionarArchivo = async (evento: React.ChangeEvent<HTMLInputElement>) => {
    const archivo = evento.target.files?.[0];
    if (!archivo) return;
    const form = new FormData();
    form.append("archivo", archivo);
    await extraer(form);
  };

  const analizarTexto = async () => {
    if (texto.trim() === "") {
      setError("Pega el texto de las reservas antes de analizar.");
      return;
    }
    const form = new FormData();
    form.append("texto", texto);
    await extraer(form);
  };

  const actualizarFila = (id: string, cambios: Partial<FilaImportada>) => {
    setFilas((actuales) => actuales.map((fila) => (fila.id === id ? { ...fila, ...cambios } : fila)));
  };

  const eliminarFila = (id: string) => {
    setFilas((actuales) => actuales.filter((fila) => fila.id !== id));
  };

  const anadirFila = () => {
    setFilas((actuales) => [...actuales, nuevaFilaVacia(barcos[0]?.id ?? null)]);
  };

  const importar = async () => {
    if (hash === "") {
      setError("Vuelve a cargar el archivo o el texto para calcular su huella.");
      return;
    }
    if (filas.length === 0) return;
    setImportando(true);
    setError(null);
    const respuesta = await importarReservasHistoricas({
      archivoNombre,
      hash,
      filas: filas.map((fila) => ({
        id: fila.id,
        fecha: fila.fecha,
        barcoId: fila.barcoId,
        barcoTexto: fila.barcoTexto,
        claveFranja: fila.claveFranja,
        clienteNombre: fila.clienteNombre,
        clienteApellidos: fila.clienteApellidos,
        clienteEmail: fila.clienteEmail,
        clienteTelefono: fila.clienteTelefono,
        total: fila.total,
        estado: fila.estado,
        notas: fila.notas,
        lineaOriginal: fila.lineaOriginal,
        avisos: fila.avisos,
      })),
    });
    setImportando(false);

    if (!respuesta.ok) {
      setError(respuesta.error);
      return;
    }

    setResultado(respuesta.data);
    toast.success(
      `${respuesta.data.importadas} reservas históricas importadas` +
        (respuesta.data.omitidas > 0 ? ` · ${respuesta.data.omitidas} omitidas` : "")
    );
    await onImportado();
  };

  if (!abierto) return null;

  const importadas = resultado?.importadas ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Importador de reservas históricas"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        data-seccion-tour="importador-historico"
        className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0f172a]/95 shadow-2xl backdrop-blur-2xl"
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-white/10 bg-white/5 p-5 md:p-6">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-white">
              Importar reservas históricas ({ANIO_HISTORICO_DESDE}-{ANIO_HISTORICO_HASTA})
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Sube el libro de reservas en PDF, revisa las filas detectadas y confírmalas. Las
              históricas no bloquean disponibilidad ni envían emails.
            </p>
          </div>
          <button
            type="button"
            onClick={cerrar}
            aria-label="Cerrar importador"
            className="text-slate-400 transition-colors hover:text-white"
          >
            <X size={24} />
          </button>
        </div>

        <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto p-5 md:p-6">
          <section
            data-seccion-tour="importador-cargador"
            className="rounded-xl border border-white/10 bg-white/5 p-4"
          >
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={inputArchivo}
                id="importador-archivo-pdf"
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={alSeleccionarArchivo}
              />
              <button
                type="button"
                onClick={() => inputArchivo.current?.click()}
                disabled={extrayendo}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise px-4 py-2 text-sm font-semibold text-white shadow-[var(--shadow-glow-sea)] transition-all hover:-translate-y-0.5 disabled:opacity-60"
              >
                {extrayendo ? <Loader2 size={16} className="animate-spin" /> : <FileUp size={16} />}
                {archivoNombre ? "Cambiar PDF" : "Subir PDF de reservas"}
              </button>
              <button
                type="button"
                onClick={() => setModoTexto((valor) => !valor)}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20"
              >
                <ClipboardPaste size={15} />
                {modoTexto ? "Ocultar texto pegado" : "Pegar texto a mano"}
              </button>
              <span className="text-xs text-slate-400">
                {archivoNombre ? `Archivo: ${archivoNombre}` : "PDF o texto del libro de reservas."}
              </span>
            </div>

            {aviso && (
              <p className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-xs text-amber-300">
                {aviso}
              </p>
            )}

            {modoTexto && (
              <div className="mt-3 space-y-2">
                <textarea
                  value={texto}
                  onChange={(evento) => setTexto(evento.target.value)}
                  rows={8}
                  spellCheck={false}
                  placeholder={"Una reserva por línea, con fecha.\nEj.: 12/07/2024 · Nombre Barco · 10:00-17:00 · Juan Pérez · 1.250 € · pagada"}
                  className="w-full rounded-lg border border-white/10 bg-white p-3 font-mono text-xs text-lux-ink outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  onClick={analizarTexto}
                  disabled={extrayendo}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 disabled:opacity-60"
                >
                  {extrayendo ? <Loader2 size={14} className="animate-spin" /> : <ClipboardPaste size={14} />}
                  Analizar texto
                </button>
              </div>
            )}
          </section>

          <section data-seccion-tour="importador-revisor" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-white">Revisar filas ({filas.length})</h3>
              <button
                type="button"
                onClick={anadirFila}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-white/20"
              >
                <Plus size={14} /> Añadir fila
              </button>
            </div>

            {filas.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/15 p-6 text-center text-xs text-slate-400">
                Todavía no hay filas: sube un PDF o pega el texto y pulsa «Analizar texto».
              </p>
            ) : (
              <div className="space-y-2">
                {filas.map((fila, indice) => (
                  <FilaRevisora
                    key={fila.id}
                    fila={fila}
                    indice={indice}
                    barcos={barcos}
                    onCambio={(cambios) => actualizarFila(fila.id, cambios)}
                    onQuitar={() => eliminarFila(fila.id)}
                  />
                ))}
              </div>
            )}
          </section>

          {resultado && (
            <section className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
              <p className="font-semibold text-emerald-100">
                Importación terminada: {importadas} reservas históricas
                {resultado.omitidas > 0 ? ` · ${resultado.omitidas} omitidas (ya estaban)` : ""}
                {resultado.clientesCreados > 0 ? ` · ${resultado.clientesCreados} clientes nuevos` : ""}
              </p>
              {resultado.errores.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-amber-200">
                  {resultado.errores.map((mensaje, indice) => (
                    <li key={`error-import-${indice}`}>{mensaje}</li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-emerald-300/80">
                Puedes subir otro PDF o pegar más texto: lo ya importado de este archivo se omite.
              </p>
            </section>
          )}

          {error && (
            <p className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-300">
              {error}
            </p>
          )}
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/10 bg-white/5 p-4 md:px-6">
          <span className="text-xs text-slate-400">
            {filas.length > 0
              ? `${filas.length} filas listas para revisar · ${filas.filter((fila) => fila.barcoId === null).length} sin barco`
              : "Sin filas cargadas."}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cerrar}
              disabled={importando}
              className="rounded-xl border border-white/20 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-white/10 disabled:opacity-60"
            >
              Cerrar
            </button>
            <button
              type="button"
              onClick={importar}
              disabled={importando || extrayendo || filas.length === 0 || hash === ""}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-lux-gold to-amber-400 px-4 py-2 text-sm font-bold text-lux-navy transition-all hover:-translate-y-0.5 disabled:opacity-60"
            >
              {importando && <Loader2 size={16} className="animate-spin" />}
              Importar {filas.length} reservas
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/** Tarjeta editable de una fila detectada en el libro de reservas. */
function FilaRevisora({
  fila,
  indice,
  barcos,
  onCambio,
  onQuitar,
}: {
  fila: FilaImportada;
  indice: number;
  barcos: BarcoImportable[];
  onCambio: (cambios: Partial<FilaImportada>) => void;
  onQuitar: () => void;
}) {
  /** Al corregir un campo, se apaga el aviso que lo señalaba. */
  const quitarAviso = (inicio: string) => {
    if (!fila.avisos.some((aviso) => aviso.startsWith(inicio))) return;
    onCambio({ avisos: fila.avisos.filter((aviso) => !aviso.startsWith(inicio)) });
  };

  return (
    <div className={CLASE_CAMPO}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Fila {indice + 1}
          {fila.avisos.length > 0 && (
            <span className="ml-2 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
              {fila.avisos.length} aviso{fila.avisos.length > 1 ? "s" : ""}
            </span>
          )}
        </span>
        <button
          type="button"
          onClick={onQuitar}
          aria-label={`Quitar fila ${indice + 1}`}
          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
        >
          <Trash2 size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <input
          type="date"
          value={fila.fecha}
          aria-label="Fecha de la reserva"
          onChange={(evento) => {
            onCambio({ fecha: evento.target.value });
            quitarAviso("Fecha fuera del histórico");
          }}
          className={CLASE_INPUT}
        />
        <select
          value={fila.barcoId ?? ""}
          aria-label="Barco"
          onChange={(evento) => {
            const valor = evento.target.value;
            const barco = barcos.find((candidato) => candidato.id === valor) ?? null;
            onCambio({ barcoId: barco?.id ?? null, barcoTexto: barco?.nombre ?? "" });
            if (barco) quitarAviso("Barco no reconocido");
          }}
          className={CLASE_INPUT}
        >
          <option value="">— Elige barco —</option>
          {barcos.map((barco) => (
            <option key={barco.id} value={barco.id}>
              {barco.nombre}
            </option>
          ))}
        </select>
        <input
          type="text"
          value={fila.claveFranja}
          aria-label="Franja horaria"
          placeholder="Franja (p. ej. Full Day)"
          onChange={(evento) => {
            onCambio({ claveFranja: evento.target.value });
            if (evento.target.value.trim() !== "") quitarAviso("Sin franja detectada");
          }}
          className={CLASE_INPUT}
        />
        <select
          value={fila.estado}
          aria-label="Estado de la reserva"
          onChange={(evento) => onCambio({ estado: evento.target.value as EstadoImportado })}
          className={CLASE_INPUT}
        >
          {ESTADOS_IMPORTADOS.map((estado) => (
            <option key={estado} value={estado}>
              {estado}
            </option>
          ))}
        </select>
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        <input
          type="text"
          value={fila.clienteNombre}
          aria-label="Nombre del cliente"
          placeholder="Nombre"
          onChange={(evento) => {
            onCambio({ clienteNombre: evento.target.value });
            if (evento.target.value.trim() !== "") quitarAviso("Sin nombre de cliente");
          }}
          className={CLASE_INPUT}
        />
        <input
          type="text"
          value={fila.clienteApellidos}
          aria-label="Apellidos del cliente"
          placeholder="Apellidos"
          onChange={(evento) => onCambio({ clienteApellidos: evento.target.value })}
          className={CLASE_INPUT}
        />
        <input
          type="email"
          value={fila.clienteEmail}
          aria-label="Email del cliente"
          placeholder="Email (opcional)"
          onChange={(evento) => onCambio({ clienteEmail: evento.target.value })}
          className={CLASE_INPUT}
        />
        <input
          type="tel"
          value={fila.clienteTelefono}
          aria-label="Teléfono del cliente"
          placeholder="Teléfono (opcional)"
          onChange={(evento) => onCambio({ clienteTelefono: evento.target.value })}
          className={CLASE_INPUT}
        />
      </div>

      <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
        <input
          type="text"
          inputMode="decimal"
          value={fila.total}
          aria-label="Importe total en euros"
          placeholder="Total € (p. ej. 1250)"
          onChange={(evento) => {
            onCambio({ total: evento.target.value });
            if (evento.target.value.trim() !== "") quitarAviso("Sin importe detectado");
          }}
          className={CLASE_INPUT}
        />
        <input
          type="text"
          value={fila.notas}
          aria-label="Notas internas"
          placeholder="Notas internas (opcional)"
          onChange={(evento) => onCambio({ notas: evento.target.value })}
          className="col-span-1 w-full rounded-md border border-white/10 bg-white px-2 py-1.5 text-xs text-lux-ink outline-none focus:border-blue-500 md:col-span-3"
        />
      </div>

      {fila.barcoId === null && fila.barcoTexto !== "" && (
        <p className="mt-2 text-[11px] text-slate-400">
          Barco detectado en el libro: <span className="text-slate-300">{fila.barcoTexto}</span> (no
          cruza con tu flota: elige uno o quita la fila).
        </p>
      )}

      {fila.avisos.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {fila.avisos.map((aviso) => (
            <li
              key={aviso}
              className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300"
            >
              {aviso}
            </li>
          ))}
        </ul>
      )}

      {fila.lineaOriginal !== "" && (
        <p
          className="mt-2 truncate font-mono text-[10px] text-slate-500"
          title={fila.lineaOriginal}
        >
          {fila.lineaOriginal}
        </p>
      )}
    </div>
  );
}
