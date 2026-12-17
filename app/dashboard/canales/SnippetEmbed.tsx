"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

type BarcoOpcion = { id: string; nombre: string };
type IdiomaWidget = "es" | "en";

/** Valor centinela del selector para emitir el widget de toda la flota. */
const TODA_LA_FLOTA = "__flota__";

const claseInput =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-lux-sea focus:ring-2 focus:ring-lux-sea/20";

/**
 * Brief Técnico v1.0 · widget de disponibilidad embebible.
 *
 * Genera el `<iframe>` de `/embed/disponibilidad` para la web del agente VIP o
 * de la agencia VIP. El widget es white-label y de solo lectura. Las agencias
 * VIP (Joel / IMA Club) pueden publicar «Toda la flota» cubierta por su
 * acuerdo firmado y elegir el idioma del widget (`es` / `en`).
 */
export default function SnippetEmbed({
  barcos,
  origen,
  agenciaId = null,
  empresaId = null,
}: {
  barcos: BarcoOpcion[];
  origen: string;
  /** Agencia VIP: el widget se sirve con `agencia=<id>` y su flota autorizada. */
  agenciaId?: string | null;
  /** Empresa VIP (armador/agente): el widget se sirve con `empresa=<id>`. */
  empresaId?: string | null;
}) {
  const [barcoId, setBarcoId] = useState("");
  const [dias, setDias] = useState(14);
  const [idioma, setIdioma] = useState<IdiomaWidget>("es");
  const [copiado, setCopiado] = useState(false);

  const puedeTodaLaFlota = Boolean(agenciaId || empresaId);
  const seleccion = barcoId || (agenciaId ? TODA_LA_FLOTA : barcos[0]?.id || "");
  const esTodaLaFlota = puedeTodaLaFlota && seleccion === TODA_LA_FLOTA;
  const barcoEfectivo = esTodaLaFlota ? "" : seleccion;
  const base = origen || (typeof window !== "undefined" ? window.location.origin : "");

  const urlWidget = useMemo(() => {
    if (!esTodaLaFlota && !barcoEfectivo) return "";
    const parametros = new URLSearchParams();
    if (agenciaId) parametros.set("agencia", agenciaId);
    else if (empresaId) parametros.set("empresa", empresaId);
    if (esTodaLaFlota) parametros.set("flota", "1");
    else parametros.set("barco", barcoEfectivo);
    parametros.set("dias", String(dias));
    parametros.set("lang", idioma);
    return `/embed/disponibilidad?${parametros.toString()}`;
  }, [agenciaId, barcoEfectivo, dias, empresaId, esTodaLaFlota, idioma]);

  const snippet = useMemo(() => {
    if (!urlWidget) return "";
    return `<iframe src="${base}${urlWidget}" title="Disponibilidad" width="100%" height="560" style="border:0;border-radius:16px;overflow:hidden" loading="lazy"></iframe>`;
  }, [base, urlWidget]);

  const copiar = async () => {
    if (!snippet) return;
    try {
      await navigator.clipboard.writeText(snippet);
      setCopiado(true);
      toast.success("Código del widget copiado.");
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      toast.error("No se pudo copiar. Selecciona el código manualmente.");
    }
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-slate-500">
        Pega este <code className="rounded bg-slate-100 px-1">iframe</code> en la web de tu agencia
        para mostrar la disponibilidad{" "}
        {esTodaLaFlota ? "de toda tu flota autorizada" : "del barco"} en tiempo real (solo
        lectura, sin datos de clientes).
      </p>

      {barcos.length === 0 ? (
        <p className="text-xs text-slate-400">
          {agenciaId
            ? "Todavía no hay barcos cubiertos por un acuerdo firmado por ambas partes."
            : "Añade un barco a la flota para generar el widget."}
        </p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Barco</span>
              <select
                className={claseInput}
                value={seleccion}
                onChange={(evento) => setBarcoId(evento.target.value)}
              >
                {puedeTodaLaFlota ? <option value={TODA_LA_FLOTA}>Toda la flota</option> : null}
                {barcos.map((barco) => (
                  <option key={barco.id} value={barco.id}>
                    {barco.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Días visibles</span>
              <select
                className={claseInput}
                value={dias}
                onChange={(evento) => setDias(Number(evento.target.value))}
              >
                {[7, 14, 21, 30].map((valor) => (
                  <option key={valor} value={valor}>
                    {valor} días
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Idioma del widget</span>
              <select
                className={claseInput}
                value={idioma}
                onChange={(evento) => setIdioma(evento.target.value === "en" ? "en" : "es")}
              >
                <option value="es">Español (ES)</option>
                <option value="en">English (EN)</option>
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="break-all font-mono text-[11px] text-slate-600">{snippet}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copiar()}
              disabled={!snippet}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-lux-sea px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
            >
              {copiado ? "Copiado" : "Copiar código"}
            </button>
            <a
              href={urlWidget || "#"}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!urlWidget}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 aria-disabled:pointer-events-none aria-disabled:opacity-60"
            >
              Abrir vista previa
            </a>
          </div>

          <p className="text-[11px] text-slate-400">
            {agenciaId
              ? "El widget es white-label (tu logo y color) y solo muestra barcos con acuerdo firmado; nunca datos de clientes."
              : "El widget solo se muestra a empresas con nivel de agente VIP."}
          </p>
        </>
      )}
    </div>
  );
}

