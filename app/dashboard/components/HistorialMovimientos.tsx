"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/utils/client";
import { useIdioma } from "./IdiomaProvider";
import type { ClaveTraduccion as _ClaveTraduccionHistorial } from "@/utils/i18n";
import type { Database } from "@/utils/database.types";
import {
  AlertTriangle, Anchor, Banknote, CalendarCheck, History, Percent,
} from "lucide-react";

type Movimiento = Database["public"]["Tables"]["movimientos_historial"]["Row"];

const CATEGORIAS: Record<string, { clave: _ClaveTraduccionHistorial; clase: string }> = {
  reserva: { clave: "historial.cat-reserva", clase: "border-sky-500/30 bg-sky-500/10 text-sky-700" },
  pago: { clave: "historial.cat-pago", clase: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700" },
  comision: { clave: "historial.cat-comision", clase: "border-amber-500/30 bg-amber-500/10 text-amber-700" },
  cancelacion: { clave: "historial.cat-cancelacion", clase: "border-rose-500/30 bg-rose-500/10 text-rose-700" },
  incidencia: { clave: "historial.cat-incidencia", clase: "border-purple-500/30 bg-purple-500/10 text-purple-700" },
};

function iconoCategoria(cat: string) {
  switch (cat) {
    case "pago": return <Banknote size={13} />;
    case "comision": return <Percent size={13} />;
    case "cancelacion": return <AlertTriangle size={13} />;
    case "incidencia": return <AlertTriangle size={13} />;
    default: return <CalendarCheck size={13} />;
  }
}

function fechaLegible(iso: string): string {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return iso;
  const d = String(f.getDate()).padStart(2, "0");
  const m = String(f.getMonth() + 1).padStart(2, "0");
  return `${d}/${m}/${f.getFullYear()} · ${String(f.getHours()).padStart(2, "0")}:${String(f.getMinutes()).padStart(2, "0")}`;
}

/** Línea de tiempo de `movimientos_historial` filtrada por la RLS del usuario. */
export default function HistorialMovimientos({
  reservaId, limite = 50, titulo,
}: { reservaId?: string; limite?: number; titulo?: string }) {
  const { t } = useIdioma();
  const tituloEfectivo = titulo ?? t("historial.titulo-defecto");
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;
    const cargar = async () => {
      const supabase = createClient();
      let consulta = supabase
        .from("movimientos_historial")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(limite);
      if (reservaId) consulta = consulta.eq("reserva_id", reservaId);
      const { data, error: err } = await consulta;
      if (!activo) return;
      if (err) { setError(err.message); setMovimientos([]); }
      else setMovimientos(data ?? []);
      setCargando(false);
    };
    void cargar();
    return () => { activo = false; };
  }, [reservaId, limite]);

  return (
    <section className="surface rounded-2xl p-4 md:p-5" data-tour="historial-movimientos">
      <header className="mb-3 flex items-center gap-2">
        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-lux-turquoise/10 text-lux-sea">
          <History size={17} />
        </span>
        <div>
          <h2 className="font-display text-base font-semibold text-lux-ink">{tituloEfectivo}</h2>
          <p className="text-[11px] text-slate-500">
            {t("historial.subtitulo")}
          </p>
        </div>
      </header>

      {cargando ? (
        <p className="py-6 text-center text-sm text-slate-500">{t("historial.cargando")}</p>
      ) : error ? (
        <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-700">
          Error: {error}
        </p>
      ) : movimientos.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">
          {t("historial.sin-movimientos")}
        </p>
      ) : (
        <ol className="space-y-2">
          {movimientos.map((mov) => {
            const cat = CATEGORIAS[mov.categoria] ?? CATEGORIAS.reserva;
            return (
              <li key={mov.id} className="flex gap-3 rounded-xl border border-slate-900/8 bg-slate-50/70 p-3">
                <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-lux-sea shadow-sm">
                  <Anchor size={0} className="hidden" />
                  {iconoCategoria(mov.categoria)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-lux-ink">{mov.titulo}</p>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${cat.clase}`}>
                      {t(cat.clave)}
                    </span>
                    {mov.importe !== null && (
                      <span className="text-sm font-bold text-emerald-600">
                        {Number(mov.importe).toFixed(2)} €
                      </span>
                    )}
                  </div>
                  {mov.detalle && <p className="mt-0.5 text-xs text-slate-600">{mov.detalle}</p>}
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {fechaLegible(mov.created_at)}
                    {mov.actor_nombre ? ` · ${mov.actor_nombre}` : ""}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
