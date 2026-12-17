"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

type BarcoOpcion = { id: string; nombre: string };

const claseInput =
  "w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 outline-none transition focus:border-lux-sea focus:ring-2 focus:ring-lux-sea/20";

/**
 * Brief Técnico v1.0 · widget de disponibilidad embebible.
 *
 * Genera el `<iframe>` de `/embed/disponibilidad` (solo agentes VIP) para
 * pegar en la web del agente. El widget es white-label y de solo lectura.
 */
export default function SnippetEmbed({
  barcos,
  origen,
}: {
  barcos: BarcoOpcion[];
  origen: string;
}) {
  const [barcoId, setBarcoId] = useState("");
  const [dias, setDias] = useState(14);
  const [copiado, setCopiado] = useState(false);

  const barcoEfectivo = barcoId || barcos[0]?.id || "";
  const base = origen || (typeof window !== "undefined" ? window.location.origin : "");

  const snippet = useMemo(() => {
    if (!barcoEfectivo) return "";
    return `<iframe src="${base}/embed/disponibilidad?barco=${barcoEfectivo}&dias=${dias}" title="Disponibilidad" width="100%" height="560" style="border:0;border-radius:16px;overflow:hidden" loading="lazy"></iframe>`;
  }, [barcoEfectivo, dias, base]);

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
        para mostrar la disponibilidad del barco en tiempo real (solo lectura, sin datos de
        clientes).
      </p>

      {barcos.length === 0 ? (
        <p className="text-xs text-slate-400">Añade un barco a la flota para generar el widget.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">Barco</span>
              <select
                className={claseInput}
                value={barcoEfectivo}
                onChange={(evento) => setBarcoId(evento.target.value)}
              >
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
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
            <p className="break-all font-mono text-[11px] text-slate-600">{snippet}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void copiar()}
              className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-lux-sea px-3 py-1.5 text-xs font-bold text-white"
            >
              {copiado ? "Copiado" : "Copiar código"}
            </button>
            <a
              href={`/embed/disponibilidad?barco=${barcoEfectivo}&dias=${dias}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
            >
              Abrir vista previa
            </a>
          </div>

          <p className="text-[11px] text-slate-400">
            El widget solo se muestra a empresas con nivel de agente VIP.
          </p>
        </>
      )}
    </div>
  );
}
