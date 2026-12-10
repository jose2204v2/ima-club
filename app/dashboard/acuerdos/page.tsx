"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { Handshake, LoaderCircle, Percent, Save } from "lucide-react";
import { actualizarAcuerdo } from "@/app/actions/empresa";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { tieneTipo, type ContextoSesion } from "@/utils/sesion";
import PageHeaderNautico from "../components/PageHeaderNautico";

/**
 * Acuerdos armador ↔ agencia (v3 §7): porcentaje de comisión, base comisionable y
 * flota autorizada. El armador es quien fija las condiciones.
 */

type Acuerdo = Database["public"]["Tables"]["acuerdos_agencia"]["Row"];

const BASES = [
  { valor: "solo_barco", etiqueta: "Solo barco" },
  { valor: "barco_capitan_combustible_iva", etiqueta: "Barco + capitán + combustible + IVA" },
] as const;

export default function AcuerdosPage() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [acuerdos, setAcuerdos] = useState<Acuerdo[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const [pct, setPct] = useState("");
  const [base, setBase] = useState<string>("solo_barco");
  const [guardando, setGuardando] = useState<string | null>(null);

  // Sin `setCargando(true)` al inicio: la carga inicial nace en `true` y las
  // recargas tras mutar no deben disparar un setState síncrono en el efecto.
  const cargar = useCallback(async () => {
    setError(null);

    const [contextoActual, acuerdosRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.from("acuerdos_agencia").select("*").order("created_at", { ascending: false }),
    ]);

    setContexto(contextoActual);

    if (acuerdosRes.error) {
      setError(acuerdosRes.error.message);
      setAcuerdos([]);
    } else {
      setAcuerdos(acuerdosRes.data ?? []);
    }

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    const cargarInicial = async () => {
      await cargar();
    };
    void cargarInicial();
  }, [cargar]);

  const empresaActiva = contexto?.empresaActiva ?? null;
  const esArmador = tieneTipo(empresaActiva, "armador");
  const visibles = empresaActiva
    ? acuerdos.filter(
        (a) => a.armador_id === empresaActiva.empresaId || a.agencia_id === empresaActiva.empresaId
      )
    : acuerdos;

  const abrirEdicion = (acuerdo: Acuerdo) => {
    setEditando(acuerdo.id);
    setPct(String(acuerdo.pct_comision ?? ""));
    setBase(acuerdo.base_comisionable ?? "solo_barco");
  };

  const handleGuardar = async (acuerdoId: string) => {
    setGuardando(acuerdoId);
    const resultado = await actualizarAcuerdo({
      acuerdoId,
      pctComision: Number(pct.replace(",", ".")),
      baseComisionable: base as "solo_barco" | "barco_capitan_combustible_iva",
    });
    setGuardando(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Condiciones del acuerdo actualizadas.");
    setEditando(null);
    await cargar();
  };

  return (
    <div className="space-y-6">
      <PageHeaderNautico
        eyebrow="Alianzas"
        titulo="Acuerdos con agencias"
        subtitulo="Comisión y base comisionable de cada acuerdo entre armador y agencia. Puedes ajustar los valores cuando quieras: se aplican al instante en las nuevas reservas."
        icono={Handshake}
      />

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      {cargando ? (
        <div className="surface rounded-2xl p-8 text-center text-slate-400">
          <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> Cargando acuerdos...
        </div>
      ) : visibles.length === 0 ? (
        <div className="surface rounded-2xl p-8 text-center text-slate-400">
          No hay acuerdos firmados para {empresaActiva?.empresaNombre ?? "tu empresa"}.
        </div>
      ) : (
        <div className="space-y-3">
          {visibles.map((acuerdo) => {
            const soyArmador = acuerdo.armador_id === empresaActiva?.empresaId;
            const enEdicion = editando === acuerdo.id;
            const puedeEditar = esArmador && soyArmador;

            return (
              <article
                key={acuerdo.id}
                className="card-luxury card-luxury-hover rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-white font-semibold">
                      {soyArmador ? "Tu flota → agencia" : "Flota del armador → tu agencia"}
                    </p>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {acuerdo.flota_completa
                        ? "Flota completa autorizada"
                        : `${acuerdo.barcos?.length ?? 0} barco(s) autorizado(s)`}
                    </p>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full border border-blue-500/30 bg-blue-500/10 text-blue-300">
                    {Number(acuerdo.pct_comision ?? 0).toFixed(2)} % ·{" "}
                    {(acuerdo.base_comisionable ?? "solo_barco").replace(/_/g, " ")}
                  </span>
                </div>

                {enEdicion ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="0.5"
                      value={pct}
                      onChange={(e) => setPct(e.target.value)}
                      className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                    />
                    <select
                      value={base}
                      onChange={(e) => setBase(e.target.value)}
                      className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
                    >
                      {BASES.map((opcion) => (
                        <option key={opcion.valor} value={opcion.valor}>
                          {opcion.etiqueta}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleGuardar(acuerdo.id)}
                      disabled={guardando === acuerdo.id}
                      className="bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2 rounded-lg text-sm disabled:opacity-50 flex items-center justify-center gap-1"
                    >
                      {guardando === acuerdo.id ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : (
                        <Save size={15} />
                      )}
                      Guardar
                    </button>
                  </div>
                ) : (
                  puedeEditar && (
                    <button
                      type="button"
                      onClick={() => abrirEdicion(acuerdo)}
                      className="text-xs font-semibold px-3 py-2 rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center gap-1"
                    >
                      <Percent size={13} /> Editar comisión
                    </button>
                  )
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}