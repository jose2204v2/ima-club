'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Banknote, Check, LoaderCircle, X } from 'lucide-react';
import { verificarDepositoBroker } from '@/app/actions/brief-v1';
import { formatearEuros } from '@/utils/operacion';

/**
 * Brief Técnico v1.0 (0044) · Verificación de los depósitos declarados por el
 * broker desde «Cobré el depósito».
 *
 * El broker (agencia) solo declara; aquí el administrador de plataforma aprueba
 * —sellando fecha/hora y recalculando el saldo— o rechaza con motivo. Toda la
 * lógica de permiso y de datos vive en `app/actions/brief-v1.ts`.
 */
export type DepositoBrokerAdmin = {
  id: string;
  empresaNombre: string;
  clienteNombre: string | null;
  importe: number;
  metodo: string;
  referencia: string | null;
  fechaCobro: string;
  estado: 'pendiente_verificacion_admin' | 'aprobada' | 'rechazada';
  saldoRecalculado: number | null;
  motivoRechazo: string | null;
  creadoEl: string;
};

const INPUT =
  'w-full rounded-xl border border-slate-900/10 bg-white px-3 py-2 text-sm text-lux-ink outline-none transition focus:border-lux-sea/50';
const LABEL = 'mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500';

function etiquetaEstado(estado: DepositoBrokerAdmin['estado']): {
  texto: string;
  clase: string;
} {
  switch (estado) {
    case 'aprobada':
      return {
        texto: 'Aprobada',
        clase: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'rechazada':
      return { texto: 'Rechazada', clase: 'border-rose-200 bg-rose-50 text-rose-700' };
    default:
      return {
        texto: 'Pendiente de verificación',
        clase: 'border-amber-200 bg-amber-50 text-amber-700',
      };
  }
}

function fechaCorta(iso: string): string {
  if (!iso) return '—';
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return fecha.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export default function DepositosBrokerAdmin({
  solicitudes,
}: {
  solicitudes: DepositoBrokerAdmin[];
}) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [saldos, setSaldos] = useState<Record<string, string>>({});
  const [motivos, setMotivos] = useState<Record<string, string>>({});

  const pendientes = solicitudes.filter((s) => s.estado === 'pendiente_verificacion_admin');

  const resolver = async (
    solicitud: DepositoBrokerAdmin,
    decision: 'aprobada' | 'rechazada'
  ) => {
    if (decision === 'rechazada' && (motivos[solicitud.id] ?? '').trim().length < 3) {
      toast.error('Indica el motivo del rechazo (mínimo 3 caracteres).');
      return;
    }

    const saldoTexto = (saldos[solicitud.id] ?? '').trim();
    const saldo = saldoTexto.length > 0 ? Number(saldoTexto.replace(',', '.')) : null;
    if (saldo !== null && (Number.isNaN(saldo) || saldo < 0)) {
      toast.error('El saldo recalculado debe ser un número mayor o igual que 0.');
      return;
    }

    setOcupado(solicitud.id);
    const resultado = await verificarDepositoBroker({
      solicitudId: solicitud.id,
      decision,
      saldoRecalculado: saldo,
      motivoRechazo: decision === 'rechazada' ? (motivos[solicitud.id] ?? '').trim() : undefined,
    });
    setOcupado(null);

    if (!resultado.ok) {
      toast.error(resultado.error);
      return;
    }

    toast.success(
      decision === 'aprobada'
        ? 'Depósito verificado · saldo actualizado'
        : 'Depósito rechazado · el broker verá el motivo'
    );
    router.refresh();
  };

  return (
    <section
      data-seccion-tour="depositos-broker-admin"
      className="card-luxury min-w-0 overflow-x-clip"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-900/8 p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-lux-ink">
            <Banknote size={18} className="text-lux-sea" /> Depósitos declarados por brokers
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            El broker pulsa «Cobré el depósito» y aquí se verifica: al aprobar se sella la fecha y se
            recalcula el saldo del charter. {pendientes.length} pendiente(s) de {solicitudes.length}.
          </p>
        </div>
        <span className="lux-pill border-slate-900/10 bg-slate-50 text-slate-700">
          Solo administración
        </span>
      </div>

      {solicitudes.length === 0 ? (
        <p className="px-5 py-10 text-center text-sm text-slate-500">
          Todavía no hay depósitos declarados por brokers.
        </p>
      ) : (
        <div className="divide-y divide-slate-900/6">
          {solicitudes.map((solicitud) => {
            const estado = etiquetaEstado(solicitud.estado);
            const esPendiente = solicitud.estado === 'pendiente_verificacion_admin';
            const trabajando = ocupado === solicitud.id;
            return (
              <article key={solicitud.id} className="px-5 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-lux-ink">
                      {formatearEuros(solicitud.importe)} · {solicitud.empresaNombre}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {solicitud.clienteNombre ?? 'Sin cliente'} · {solicitud.metodo}
                      {solicitud.referencia ? ` · ref. ${solicitud.referencia}` : ''} · cobrado el{' '}
                      {fechaCorta(solicitud.fechaCobro)}
                    </p>
                  </div>
                  <span className={`lux-pill border ${estado.clase}`}>{estado.texto}</span>
                </div>

                {esPendiente ? (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_auto]">
                    <div>
                      <label className={LABEL} htmlFor={`saldo-${solicitud.id}`}>
                        Saldo recalculado (€, opcional)
                      </label>
                      <input
                        id={`saldo-${solicitud.id}`}
                        value={saldos[solicitud.id] ?? ''}
                        onChange={(evento) =>
                          setSaldos((previo) => ({ ...previo, [solicitud.id]: evento.target.value }))
                        }
                        inputMode="decimal"
                        placeholder="Ej. 1450"
                        className={INPUT}
                      />
                    </div>
                    <div>
                      <label className={LABEL} htmlFor={`motivo-${solicitud.id}`}>
                        Motivo si se rechaza
                      </label>
                      <input
                        id={`motivo-${solicitud.id}`}
                        value={motivos[solicitud.id] ?? ''}
                        onChange={(evento) =>
                          setMotivos((previo) => ({
                            ...previo,
                            [solicitud.id]: evento.target.value,
                          }))
                        }
                        placeholder="Ej. No aparece el ingreso en el banco"
                        className={INPUT}
                      />
                    </div>
                    <div className="flex items-end gap-2">
                      <button
                        type="button"
                        disabled={trabajando}
                        onClick={() => void resolver(solicitud, 'aprobada')}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-700 transition hover:border-emerald-300 disabled:opacity-60"
                      >
                        {trabajando ? (
                          <LoaderCircle size={16} className="animate-spin" />
                        ) : (
                          <Check size={16} />
                        )}
                        Aprobar
                      </button>
                      <button
                        type="button"
                        disabled={trabajando}
                        onClick={() => void resolver(solicitud, 'rechazada')}
                        className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 transition hover:border-rose-300 disabled:opacity-60"
                      >
                        <X size={16} /> Rechazar
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-500">
                    {solicitud.estado === 'aprobada'
                      ? `Saldo recalculado: ${
                          solicitud.saldoRecalculado !== null
                            ? formatearEuros(solicitud.saldoRecalculado)
                            : 'sin cambios'
                        }`
                      : `Motivo del rechazo: ${solicitud.motivoRechazo ?? 'no indicado'}`}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
