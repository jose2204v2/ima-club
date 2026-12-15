"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { Check, ClipboardCheck, LoaderCircle, Lock } from "lucide-react";
import { marcarChecklist } from "@/app/actions/checklist";

/**
 * Checklist de preparación de una reserva (THE TRIBE 0036): incluidos del
 * barco + extras reservados, para verificar el día anterior a la salida.
 *
 * Los ítems llegan solos a `reserva_checklist_items` por triggers
 * (`private.sincronizar_checklist_reserva`); aquí solo se leen y se
 * marcan/desmarcan. Si la reserva no tiene ítems, el componente no pinta
 * nada (`null`): así puede montarse en tarjetas de Capitán sin ruido.
 *
 * Variante `oscura`: sobre fondos oscuros (Vista Capitán / modal de reserva).
 * Por defecto, tarjeta clara (Dashboard).
 */

type ItemChecklist = {
  id: string;
  origen: string;
  nombre_snapshot: string;
  completado: boolean;
  completado_por: string | null;
  completado_el: string | null;
  orden: number;
};

const ETIQUETA_ORIGEN: Record<string, string> = {
  incluido_barco: "Incluido del barco",
  extra_reserva: "Extra de la reserva",
};

function nombreCompleto(
  perfil: { first_name: string | null; last_name: string | null; email: string | null } | null
): string | null {
  if (!perfil) return null;
  const nombre = [perfil.first_name, perfil.last_name].filter(Boolean).join(" ").trim();
  return nombre || perfil.email || null;
}

export default function ChecklistReserva({
  reservaId,
  oscura = false,
  tourId,
}: {
  reservaId: string;
  oscura?: boolean;
  tourId?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<ItemChecklist[] | null>(null);
  const [quien, setQuien] = useState<Record<string, string>>({});
  const [procesando, setProcesando] = useState<string | null>(null);

  useEffect(() => {
    let activo = true;

    const cargar = async () => {
      const { data, error } = await supabase
        .from("reserva_checklist_items")
        .select("id, origen, nombre_snapshot, completado, completado_por, completado_el, orden")
        .eq("reserva_id", reservaId)
        .order("orden", { ascending: true })
        .order("created_at", { ascending: true });

      if (!activo) return;
      if (error) {
        // Sin acceso (RLS) la checklist simplemente no se muestra.
        setItems([]);
        return;
      }

      const filas = (data ?? []) as ItemChecklist[];
      setItems(filas);

      const ids = Array.from(
        new Set(filas.map((f) => f.completado_por).filter((id): id is string => Boolean(id)))
      );
      if (ids.length === 0) return;

      const { data: perfiles } = await supabase
        .from("usuarios")
        .select("id, first_name, last_name, email")
        .in("id", ids);

      if (!activo || !perfiles) return;
      const mapa: Record<string, string> = {};
      for (const perfil of perfiles) {
        const nombre = nombreCompleto(perfil);
        if (nombre) mapa[perfil.id] = nombre;
      }
      setQuien(mapa);
    };

    void cargar();
    return () => {
      activo = false;
    };
  }, [supabase, reservaId]);

  const alternar = async (item: ItemChecklist) => {
    setProcesando(item.id);
    const resultado = await marcarChecklist({ itemId: item.id, completado: !item.completado });
    setProcesando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    setItems((prev) =>
      (prev ?? []).map((f) =>
        f.id === item.id ? { ...f, completado: resultado.data.completado } : f
      )
    );
  };

  if (items === null) {
    return (
      <div
        className={`flex items-center gap-2 rounded-xl border p-3 text-xs ${
          oscura
            ? "border-white/10 bg-white/5 text-slate-400"
            : "border-slate-900/8 bg-slate-50 text-slate-500"
        }`}
      >
        <LoaderCircle size={14} className="animate-spin" /> Cargando checklist…
      </div>
    );
  }

  if (items.length === 0) return null;

  const hechos = items.filter((i) => i.completado).length;
  const claseItem = oscura ? "border-white/10 bg-[#0b1120]/60" : "border-slate-900/8 bg-white";
  const claseTitulo = oscura ? "text-lux-champagne-soft" : "text-lux-champagne";
  const claseMeta = oscura ? "text-slate-500" : "text-slate-400";
  const claseNombre = (hecho: boolean) =>
    hecho
      ? oscura
        ? "text-slate-500 line-through"
        : "text-slate-400 line-through"
      : oscura
        ? "text-white"
        : "text-lux-ink";

  return (
    <section
      data-seccion-tour={tourId}
      className="rounded-xl border border-lux-champagne/25 bg-lux-champagne/5 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <p className={`flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ${claseTitulo}`}>
          <ClipboardCheck size={13} /> Preparación · día anterior
        </p>
        <span className={`text-[11px] font-semibold ${claseMeta}`}>
          {hechos}/{items.length}
        </span>
      </div>

      <ul className="mt-2 space-y-1.5">
        {items.map((item) => (
          <li key={item.id} className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs ${claseItem}`}>
            <button
              type="button"
              onClick={() => void alternar(item)}
              disabled={procesando === item.id}
              aria-label={item.completado ? "Desmarcar" : "Marcar como listo"}
              className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors disabled:opacity-50 ${
                item.completado
                  ? "border-emerald-500 bg-emerald-500 text-white"
                  : oscura
                    ? "border-white/25 bg-white/5 text-transparent hover:border-emerald-400"
                    : "border-slate-300 bg-white text-transparent hover:border-emerald-500"
              }`}
            >
              {procesando === item.id ? (
                <LoaderCircle size={12} className="animate-spin text-emerald-500" />
              ) : (
                <Check size={13} strokeWidth={3} />
              )}
            </button>
            <div className="min-w-0 flex-1">
              <p className={`font-medium ${claseNombre(item.completado)}`}>{item.nombre_snapshot}</p>
              <p className={`mt-0.5 flex flex-wrap items-center gap-x-2 text-[10px] ${claseMeta}`}>
                <span className="rounded-full border border-current px-1.5 py-px font-semibold uppercase tracking-wide">
                  {ETIQUETA_ORIGEN[item.origen] ?? item.origen}
                </span>
                {item.completado && item.completado_el ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock size={9} />
                    {item.completado_por ? (quien[item.completado_por] ?? "Tripulación") : "Tripulación"} ·{" "}
                    {new Date(item.completado_el).toLocaleString("es-ES", {
                      day: "2-digit",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                ) : null}
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

