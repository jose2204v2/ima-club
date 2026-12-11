"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/utils/client";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, LoaderCircle, QrCode, Search } from "lucide-react";
import CheckInModal from "@/app/dashboard/components/CheckInModal";

/**
 * Validador del QR de embarque (v3 §5.2 paso 5 y §11).
 *
 * Acepta la URL completa del pase (`/checkin/<token>`) o el token pegado a mano
 * y busca la reserva con `reservas.checkin_token` bajo RLS: si el usuario no
 * puede verla, no aparece. Desde aquí se puede lanzar el check-in.
 */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

type ReservaEscaneada = {
  id: string;
  fecha: string;
  clave_franja: string;
  status: string;
  barcoNombre: string | null;
};

export default function EscanerQrEmbarque({ onValidado }: { onValidado?: () => void }) {
  const supabase = useMemo(() => createClient(), []);

  const [texto, setTexto] = useState("");
  const [buscando, setBuscando] = useState(false);
  const [reserva, setReserva] = useState<ReservaEscaneada | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkInAbierto, setCheckInAbierto] = useState(false);

  const handleBuscar = async (evento: React.FormEvent) => {
    evento.preventDefault();

    const token = texto.match(UUID_RE)?.[0] ?? null;
    if (!token) {
      toast.warning("Escanea el QR del pase o pega aquí su enlace.");
      return;
    }

    setBuscando(true);
    setError(null);
    setReserva(null);

    const { data, error: busquedaError } = await supabase
      .from("reservas")
      .select("id, fecha, clave_franja, status, barco_id")
      .eq("checkin_token", token)
      .maybeSingle();

    if (busquedaError) {
      setError(busquedaError.message);
      setBuscando(false);
      return;
    }

    if (!data) {
      setError("No hay ninguna reserva con ese código a la que tengas acceso.");
      setBuscando(false);
      return;
    }

    let barcoNombre: string | null = null;
    if (data.barco_id) {
      const { data: barco } = await supabase
        .from("barcos")
        .select("nombre")
        .eq("id", data.barco_id)
        .maybeSingle();
      barcoNombre = barco?.nombre ?? null;
    }

    setReserva({
      id: data.id,
      fecha: data.fecha,
      clave_franja: data.clave_franja,
      status: data.status ?? "pendiente_pago",
      barcoNombre,
    });
    setBuscando(false);
  };

  const valido = reserva?.status === "confirmada" || reserva?.status === "en_curso";

  return (
    <section data-seccion-tour="escaner-qr" className="card-luxury card-luxury-hover rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <QrCode size={18} className="text-blue-400" />
        <h2 className="text-sm font-bold text-white">Validar QR de embarque</h2>
      </div>

      <form onSubmit={handleBuscar} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Escanea el QR del pase o pega aquí su enlace"
          className="flex-1 bg-[#0b1120] text-white px-3 py-2 rounded-lg text-sm border border-white/10 outline-none focus:border-blue-500"
        />
        <button
          type="submit"
          disabled={buscando}
          className="bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold px-4 py-2 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1"
        >
          {buscando ? <LoaderCircle size={15} className="animate-spin" /> : <Search size={15} />}
          Validar
        </button>
      </form>

      {error && (
        <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-2">
          {error}
        </p>
      )}

      {reserva && (
        <div
          className={`rounded-xl border p-3 text-sm space-y-1 ${
            valido
              ? "bg-emerald-500/10 border-emerald-500/30"
              : "bg-amber-500/10 border-amber-500/30"
          }`}
        >
          <p className="font-bold flex items-center gap-1 text-white">
            {valido ? (
              <CheckCircle2 size={15} className="text-emerald-400" />
            ) : (
              <AlertTriangle size={15} className="text-amber-400" />
            )}
            {reserva.barcoNombre ?? "Barco"} · {reserva.fecha} · {reserva.clave_franja}
          </p>
          <p className="text-xs text-slate-300 capitalize">
            Estado: {reserva.status.replace("_", " ")}
          </p>
          {reserva.status === "confirmada" && (
            <button
              type="button"
              onClick={() => setCheckInAbierto(true)}
              className="mt-1 w-full sm:w-auto bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold px-3 py-2 rounded-lg"
            >
              Hacer check-in ahora
            </button>
          )}
          {reserva.status === "en_curso" && (
            <p className="text-xs text-emerald-300">Ya embarcado (en curso).</p>
          )}
        </div>
      )}

      {checkInAbierto && reserva && (
        <CheckInModal
          reservaId={reserva.id}
          titulo={`${reserva.barcoNombre ?? "Barco"} · ${reserva.fecha} · ${reserva.clave_franja}`}
          onClose={() => setCheckInAbierto(false)}
          onDone={() => {
            onValidado?.();
            setReserva({ ...reserva, status: "en_curso" });
          }}
        />
      )}
    </section>
  );
}
