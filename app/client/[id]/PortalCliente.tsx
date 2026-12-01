'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Anchor, Calendar, Clock, CheckCircle2, CreditCard, MessageSquare, Send } from 'lucide-react';
import { enviarMensajeCliente } from './actions';
import PagoUnico from './PagoUnico';
import { formatearEuros, formatearFecha, formatearHora } from './formato';
import type {
  PortalLinea,
  PortalMensaje,
  PortalPropuesta,
  PortalReserva,
  PortalTbc,
} from './types';

export default function PortalCliente({
  propuesta,
  lineas,
  pagoInicial,
  saldoBarco,
  tbc,
  reserva,
  mensajes,
  publishableKey,
  checkinUrl,
}: {
  propuesta: PortalPropuesta;
  lineas: PortalLinea[];
  pagoInicial: number;
  saldoBarco: number;
  tbc: PortalTbc;
  reserva: PortalReserva;
  mensajes: PortalMensaje[];
  publishableKey: string | null;
  checkinUrl: string | null;
}) {
  const router = useRouter();
  const [chat, setChat] = useState<PortalMensaje[]>(mensajes);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pagoAbierto, setPagoAbierto] = useState(false);
  const [montado, setMontado] = useState(false);

  // Se marca tras la hidratación: solo entonces el reloj del navegador es fiable.
  useEffect(() => {
    setMontado(true);
  }, []);

  const confirmada = Boolean(
    reserva?.estado && ['confirmada', 'en_curso', 'completada', 'pagada'].includes(reserva.estado)
  );

  // Reserva heredada del flujo anterior (se aceptaba antes de cobrar): el cliente
  // puede terminar el pago sin perder lo que ya se le mostró.
  const pagoPendienteHeredado = reserva?.estado === 'pendiente_pago';

  const qrBoarding = checkinUrl
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(checkinUrl)}`
    : null;

  // `new Date()` durante el render no es determinista: el reloj del servidor (UTC
  // en Vercel) y el del navegador pueden caer a distinto lado de la expiración y
  // React lanzaría #418. Antes de montar se usa el estado que ya llega del
  // servidor; ya en el navegador se compara con la hora real.
  const expiraElMs = tbc?.expiraEl ? new Date(tbc.expiraEl).getTime() : null;
  const tbcVigente =
    tbc?.estado === 'tbc' &&
    (montado ? expiraElMs !== null && expiraElMs > Date.now() : true);

  // v3 §5.1–§5.2: el cliente puede pagar mientras el TBC siga vigente y la
  // propuesta no esté confirmada. Pagar NO acepta la propuesta: la reserva se
  // crea (ya confirmada) solo cuando Stripe ha cobrado todos los cargos.
  const puedePagar =
    !confirmada &&
    !['rechazada', 'expirada'].includes(propuesta.estado) &&
    (tbcVigente || pagoPendienteHeredado);

  const handleEnviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!texto.trim() || enviando) return;
    setEnviando(true);
    setError(null);
    const result = await enviarMensajeCliente({
      propuestaId: propuesta.id,
      contenido: texto,
    });
    if (!result.ok) {
      setError(result.error);
    } else {
      setChat((prev) => [...prev, result.mensaje]);
      setTexto('');
    }
    setEnviando(false);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#0B1120] via-[#111827] to-[#0B1120] text-white flex flex-col items-center py-8 md:py-12 px-4 selection:bg-blue-500/30">
      <div className="w-full max-w-3xl space-y-6">
        <header className="text-center mb-4 md:mb-8">
          <h1 className="text-4xl md:text-5xl font-bold mb-3 flex items-center justify-center gap-3 tracking-tight">
            <Anchor className="text-blue-500" size={40} /> {propuesta.agenciaNombre}
          </h1>
          <p className="text-sm md:text-base text-slate-400">Tu propuesta de charter exclusivo</p>
        </header>

        <section className="bg-white/5 backdrop-blur-2xl p-6 md:p-8 rounded-3xl border border-white/10 shadow-2xl relative overflow-hidden">
          <div className="absolute top-0 right-0 -mt-10 -mr-10 w-40 h-40 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-6 mb-8">
            <div>
              <p className="text-xs text-slate-400 mb-1 font-bold uppercase tracking-wider">Embarcación</p>
              <h2 className="text-3xl md:text-4xl font-bold text-white tracking-tight">{propuesta.barcoNombre}</h2>
              {propuesta.barcoCapacidad ? (
                <p className="text-sm text-slate-400 mt-1">Hasta {propuesta.barcoCapacidad} personas</p>
              ) : null}
            </div>
            <div className="text-left sm:text-right w-full sm:w-auto bg-[#0f172a] sm:bg-transparent p-4 sm:p-0 rounded-xl border sm:border-0 border-white/5">
              <p className="text-xs text-slate-400 mb-1 font-bold uppercase tracking-wider">Total hoy</p>
              <p className="text-3xl md:text-4xl font-bold text-emerald-400 tracking-tight">{formatearEuros(pagoInicial)}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 bg-[#0f172a] p-5 rounded-2xl mb-6 border border-white/5">
            <div>
              <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-1 flex items-center gap-1">
                <Calendar size={12} /> Fecha
              </p>
              <p className="font-medium text-slate-200">{formatearFecha(propuesta.fecha)}</p>
            </div>
            <div>
              <p className="text-[10px] text-slate-500 uppercase font-bold tracking-wider mb-1 flex items-center gap-1">
                <Clock size={12} /> Horario
              </p>
              <p className="font-medium text-slate-200">{propuesta.claveFranja}</p>
            </div>
          </div>

          {tbc ? (
            <div className="mb-6 text-xs font-bold">
              {tbcVigente ? (
                <span className="inline-flex items-center gap-1 text-orange-400">
                  <Clock size={12} />{' '}
                  {tbc.expiraEl
                    ? `Franja retenida para ti hasta las ${formatearHora(tbc.expiraEl)}`
                    : 'Franja retenida para ti'}
                </span>
              ) : tbc.estado === 'reservado' ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 size={12} /> Franja reservada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-400">
                  <Clock size={12} /> La retención de la franja ha caducado
                </span>
              )}
            </div>
          ) : null}

          <div className="space-y-2 mb-6">
            {lineas.map((linea, index) => (
              <div
                key={`${linea.tipo}-${index}`}
                className="flex justify-between items-start gap-4 bg-[#0f172a] p-4 rounded-xl border border-white/5"
              >
                <div>
                  <p className="font-medium text-slate-100">{linea.concepto}</p>
                  <p className="text-xs text-slate-500">Pagado a {linea.destinatario}</p>
                </div>
                <p className="font-bold text-emerald-400 whitespace-nowrap">{formatearEuros(linea.importe)}</p>
              </div>
            ))}
          </div>

          <div className="bg-[#0f172a] p-4 rounded-xl border border-white/5 space-y-1 mb-6">
            <div className="flex justify-between text-sm text-slate-300">
              <span>Total hoy</span>
              <span className="font-bold text-white">{formatearEuros(pagoInicial)}</span>
            </div>
            <div className="flex justify-between text-sm text-slate-400">
              <span>Saldo el día del charter (al armador)</span>
              <span>{formatearEuros(saldoBarco)}</span>
            </div>
          </div>

          {error ? (
            <p className="mb-4 text-sm text-red-400 bg-red-500/10 border border-red-500/30 rounded-lg p-3">{error}</p>
          ) : null}

          {confirmada ? (
            <>
              <div className="bg-emerald-500/10 border border-emerald-500/30 p-5 rounded-xl text-center">
                <p className="text-emerald-400 font-bold text-lg flex items-center justify-center gap-2">
                  <CheckCircle2 size={20} /> ¡Reserva confirmada!
                </p>
                <p className="text-sm text-slate-300 mt-1">
                  Hemos recibido el pago de {formatearEuros(pagoInicial)}. Nos vemos a bordo.
                </p>
              </div>

              {qrBoarding && checkinUrl ? (
                <div className="mt-4 bg-[#0f172a] border border-white/10 rounded-2xl p-5 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    Pase de embarque
                  </p>
                  <Image
                    src={qrBoarding}
                    alt="QR de embarque"
                    width={190}
                    height={190}
                    className="mx-auto my-3 rounded-lg bg-white p-2"
                  />
                  <a
                    href={checkinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-blue-400 hover:text-blue-300 break-all"
                  >
                    {checkinUrl}
                  </a>
                  <p className="text-xs text-slate-400 mt-2">
                    Muestra este QR al capitán cuando embarquen. Es único para tu reserva.
                  </p>
                </div>
              ) : null}
            </>
          ) : puedePagar ? (
            pagoAbierto ? (
              <PagoUnico
                propuestaId={propuesta.id}
                total={pagoInicial}
                publishableKey={publishableKey}
                onPagado={() => router.refresh()}
              />
            ) : (
              <div className="space-y-3">
                <button
                  onClick={() => setPagoAbierto(true)}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-4 rounded-xl transition-all duration-300 text-lg shadow-[0_0_20px_rgba(16,185,129,0.35)] hover:shadow-[0_0_30px_rgba(16,185,129,0.55)] flex items-center justify-center gap-2"
                >
                  <CreditCard size={24} /> Pagar {formatearEuros(pagoInicial)} y confirmar
                </button>
                <p className="text-center text-xs text-slate-400">
                  La reserva se confirma solo cuando el pago se completa. Todavía no se ha hecho
                  ningún cargo: la tarjeta se introduce en el siguiente paso.
                </p>
              </div>
            )
          ) : (
            <div className="bg-amber-500/10 border border-amber-500/30 p-5 rounded-xl text-center">
              <p className="text-amber-300 font-bold text-lg flex items-center justify-center gap-2">
                <Clock size={20} /> La retención de la franja ha caducado
              </p>
              <p className="text-sm text-slate-300 mt-1">
                No se ha realizado ningún cargo. Pide una nueva propuesta a tu agencia para
                reservar esta fecha.
              </p>
            </div>
          )}
        </section>

        <section className="bg-white/5 backdrop-blur-xl rounded-3xl border border-white/10 overflow-hidden flex flex-col h-[420px] shadow-2xl">
          <div className="p-5 border-b border-white/10 bg-white/5 shrink-0 flex items-center gap-3">
            <div className="p-2 bg-blue-500/20 text-blue-400 rounded-lg">
              <MessageSquare size={18} />
            </div>
            <div>
              <h3 className="font-bold text-white text-sm md:text-base">Habla con tu agente</h3>
              <p className="text-[10px] md:text-xs text-slate-400">Resuelve cualquier duda sobre tu reserva.</p>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-4 custom-scrollbar">
            {chat.length === 0 ? (
              <p className="text-center text-slate-500 text-sm mt-4">Envía un mensaje para comenzar.</p>
            ) : (
              chat.map((msg) => (
                <div key={msg.id} className={`flex ${msg.remitente === 'client' ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[85%] p-3 md:p-4 rounded-2xl text-sm ${
                      msg.remitente === 'client'
                        ? 'bg-blue-600 text-white rounded-br-none shadow-lg shadow-blue-600/20'
                        : 'bg-white/10 text-slate-200 rounded-bl-none border border-white/5'
                    }`}
                  >
                    <p>{msg.contenido}</p>
                    <span className="text-[10px] opacity-70 block mt-1 text-right">
                      {formatearHora(msg.creadoEl)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <form onSubmit={handleEnviar} className="p-4 border-t border-white/10 bg-white/5 flex gap-3 shrink-0">
            <input
              type="text"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escribe tu mensaje..."
              maxLength={2000}
              className="flex-1 bg-[#0f172a] text-white px-4 py-3 rounded-xl border border-white/10 focus:outline-none focus:border-blue-500 transition-colors text-sm"
            />
            <button
              type="submit"
              disabled={enviando || !texto.trim()}
              className="bg-blue-600 hover:bg-blue-500 text-white px-5 py-3 rounded-xl font-medium transition-colors disabled:opacity-50 flex items-center justify-center shrink-0"
            >
              {enviando ? '...' : <Send size={18} />}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
