"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import type { Database } from "@/utils/database.types";
import { toast } from "sonner";
import { Gift, LoaderCircle, Plus, Sparkles } from "lucide-react";
import { crearProductoAgencia } from "@/app/actions/empresa";
import { obtenerContextoSesion } from "@/app/actions/sesion";
import { formatearEuros } from "@/utils/operacion";
import { tieneTipo, type ContextoSesion } from "@/utils/sesion";

/**
 * Productos propios de la agencia: villas, packs (villa + barco + extras) y otros
 * servicios visibles solo para ella (v3 §9.2).
 */

type Producto = Database["public"]["Tables"]["productos_agencia"]["Row"];

const TIPOS = [
  { valor: "villa", etiqueta: "Villa" },
  { valor: "pack", etiqueta: "Pack (villa + barco + extras)" },
  { valor: "servicio", etiqueta: "Servicio" },
] as const;

export default function ProductosPage() {
  const supabase = useMemo(() => createClient(), []);

  const [contexto, setContexto] = useState<ContextoSesion | null>(null);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState<string>("villa");
  const [precio, setPrecio] = useState("");
  const [visibilidad, setVisibilidad] = useState("solo_agencia");

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);

    const [contextoActual, productosRes] = await Promise.all([
      obtenerContextoSesion(),
      supabase.from("productos_agencia").select("*").order("created_at", { ascending: false }),
    ]);

    setContexto(contextoActual);

    if (productosRes.error) {
      setError(productosRes.error.message);
      setProductos([]);
    } else {
      setProductos(productosRes.data ?? []);
    }

    setCargando(false);
  }, [supabase]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const empresaActiva = contexto?.empresaActiva ?? null;
  const esAgencia = tieneTipo(empresaActiva, "agencia");
  const propios = productos.filter((p) => p.agencia_id === empresaActiva?.empresaId);

  const handleCrear = async (evento: React.FormEvent) => {
    evento.preventDefault();
    setGuardando(true);

    const resultado = await crearProductoAgencia({
      nombre,
      tipo: tipo as "villa" | "pack" | "servicio",
      precio: Number(precio.replace(",", ".")),
      visibilidad: visibilidad as "solo_agencia" | "publico",
    });

    setGuardando(false);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success("Producto creado.");
    setNombre("");
    setPrecio("");
    await cargar();
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-2">
          <Sparkles className="text-blue-400" size={28} /> Productos propios
        </h1>
        <p className="text-slate-400 mt-1">
          Villas, packs y servicios exclusivos de tu agencia, listos para añadir a cualquier
          propuesta.
        </p>
      </div>

      {error && (
        <div className="bg-red-500/10 border border-red-500 text-red-400 p-4 rounded-xl">
          Error: {error}
        </div>
      )}

      {!esAgencia ? (
        <div className="bg-white/5 border border-white/10 rounded-2xl p-6 text-sm text-slate-400">
          Solo las agencias pueden crear productos propios. Cambia de empresa activa en el menú
          lateral.
        </div>
      ) : (
        <>
          <form
            onSubmit={handleCrear}
            className="bg-white/5 border border-white/10 rounded-2xl p-4 grid grid-cols-1 md:grid-cols-5 gap-3"
          >
            <input
              type="text"
              required
              placeholder="Nombre (ej. Villa Sol)"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              className="md:col-span-2 bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            />
            <select
              value={tipo}
              onChange={(e) => setTipo(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            >
              {TIPOS.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.etiqueta}
                </option>
              ))}
            </select>
            <input
              type="number"
              min="0"
              step="0.01"
              required
              placeholder="Precio (€)"
              value={precio}
              onChange={(e) => setPrecio(e.target.value)}
              className="bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={guardando}
              className="bg-blue-600 hover:bg-blue-500 text-white font-semibold py-2 rounded-lg text-sm disabled:opacity-50 flex items-center justify-center gap-1"
            >
              {guardando ? <LoaderCircle size={15} className="animate-spin" /> : <Plus size={15} />}
              Añadir
            </button>
            <select
              value={visibilidad}
              onChange={(e) => setVisibilidad(e.target.value)}
              className="md:col-span-2 bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
            >
              <option value="solo_agencia">Visible solo para la agencia</option>
              <option value="publico">Visible en la web pública</option>
            </select>
          </form>

          {cargando ? (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
              <LoaderCircle className="animate-spin mx-auto mb-2" size={22} /> Cargando productos...
            </div>
          ) : propios.length === 0 ? (
            <div className="bg-white/5 border border-white/10 rounded-2xl p-8 text-center text-slate-400">
              Todavía no hay productos propios en {empresaActiva?.empresaNombre}.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
              {propios.map((producto) => (
                <article
                  key={producto.id}
                  className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-1"
                >
                  <p className="text-white font-semibold flex items-center gap-2">
                    <Gift size={15} className="text-blue-400" /> {producto.nombre}
                  </p>
                  <p className="text-xs text-slate-400 capitalize">{producto.tipo}</p>
                  <p className="text-emerald-400 font-bold">{formatearEuros(producto.precio)}</p>
                  <p className="text-[11px] text-slate-500">
                    {producto.visibilidad === "publico" ? "Visible en web" : "Solo agencia"}
                  </p>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}