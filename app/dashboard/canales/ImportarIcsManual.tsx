"use client";

import { useState } from "react";
import { toast } from "sonner";
import { importarIcsDesdeCanales } from "@/app/actions/brief-v1";

type BarcoOpcion = { id: string; nombre: string };

const claseInput =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-lux-sea focus:ring-2 focus:ring-lux-sea/20";

/**
 * Brief Técnico v1.0 · importador manual de `.ics` desde `/dashboard/canales`.
 *
 * Para plataformas sin URL iCal accesible: se pega el contenido del archivo
 * (o se sube el `.ics`) y se bloquean las franjas ocupadas en el barco.
 */
export default function ImportarIcsManual({
  barcos,
  onImportado,
}: {
  barcos: BarcoOpcion[];
  onImportado?: () => void;
}) {
  const [barcoId, setBarcoId] = useState("");
  const [plataforma, setPlataforma] = useState("Click&Boat");
  const [texto, setTexto] = useState("");
  const [archivo, setArchivo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);

  const barcoEfectivo = barcoId || barcos[0]?.id || "";

  const leerArchivo = async (evento: React.ChangeEvent<HTMLInputElement>) => {
    const seleccionado = evento.target.files?.[0];
    if (!seleccionado) return;
    try {
      const contenido = await seleccionado.text();
      setTexto(contenido);
      setArchivo(seleccionado.name);
      toast.success(`Archivo ${seleccionado.name} cargado.`);
    } catch {
      toast.error("No se pudo leer el archivo.");
    }
  };

  const importar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (!barcoEfectivo) {
      toast.error("Selecciona un barco.");
      return;
    }
    if (texto.trim().length < 20) {
      toast.error("Pega el contenido del archivo .ics o súbelo.");
      return;
    }

    setEnviando(true);
    try {
      const resultado = await importarIcsDesdeCanales({
        barcoId: barcoEfectivo,
        plataforma: plataforma.trim() || "Manual",
        texto,
      });

      if (!resultado.ok) {
        toast.error(resultado.error);
        return;
      }

      toast.success(
        `Importados ${resultado.data.eventos} eventos · ${resultado.data.bloqueos} franjas bloqueadas${
          resultado.data.omitidos ? ` · ${resultado.data.omitidos} omitidos` : ""
        }.`
      );
      setTexto("");
      setArchivo(null);
      onImportado?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Error al importar el calendario.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={importar} className="space-y-3">
      <p className="text-xs text-slate-500">
        Para plataformas que no exponen una URL iCal: sube el archivo <code>.ics</code> o pega su
        contenido y se bloquearán las franjas ocupadas en el calendario del barco.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Barco</span>
          <select
            className={claseInput}
            value={barcoEfectivo}
            onChange={(evento) => setBarcoId(evento.target.value)}
            disabled={barcos.length === 0}
          >
            {barcos.length === 0 ? <option value="">Sin barcos</option> : null}
            {barcos.map((barco) => (
              <option key={barco.id} value={barco.id}>
                {barco.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-xs font-medium text-slate-500">Plataforma origen</span>
          <input
            className={claseInput}
            value={plataforma}
            onChange={(evento) => setPlataforma(evento.target.value)}
            placeholder="Click&Boat, Viator, SamBoat…"
          />
        </label>
      </div>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-500">
          Archivo .ics {archivo ? `· ${archivo}` : ""}
        </span>
        <input
          type="file"
          accept=".ics,text/calendar"
          onChange={(evento) => void leerArchivo(evento)}
          className="w-full cursor-pointer rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-lux-sea file:px-3 file:py-1.5 file:text-xs file:font-bold file:text-white"
        />
      </label>

      <label className="block">
        <span className="mb-1 block text-xs font-medium text-slate-500">Contenido del .ics</span>
        <textarea
          className={`${claseInput} min-h-28 font-mono text-[11px]`}
          value={texto}
          onChange={(evento) => setTexto(evento.target.value)}
          placeholder="BEGIN:VCALENDAR&#10;VERSION:2.0&#10;…"
        />
      </label>

      <button
        type="submit"
        disabled={enviando || barcos.length === 0}
        className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-lux-sea px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
      >
        {enviando ? "Importando…" : "Importar calendario"}
      </button>
    </form>
  );
}
