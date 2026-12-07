'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Anchor, Calendar, Clock, CheckCircle2, CreditCard, MessageSquare, Send } from 'lucide-react';
import { enviarMensajeCliente } from './actions';
import PagoUnico from './PagoUnico';
import CarruselBarcoLujo from './CarruselBarcoLujo';
import { formatearEuros, formatearFecha, formatearHora } from './formato';
import type {
  PortalAsesor,
  PortalExperiencia,
  PortalGaleria,
  PortalLinea,
  PortalMensaje,
  PortalPropuesta,
  PortalReserva,
  PortalTbc,
} from './types';

/**
 * Portal público del cliente (v3 §5.2 y §6.2) con el sistema visual
 * "Superyacht Charter": superficie marfil, tarjeta blanca, marca en azul marino
 * y acentos turquesa/champán. El texto se mantiene en tinta oscura para
 * garantizar contraste AA sobre fondo claro.
 */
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
  galeria = [],
  experiencias = [],
  asesor = null,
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
  galeria?: PortalGaleria;
  experiencias?: PortalExperiencia[];
  asesor?: PortalAsesor;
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
    <div className="relative min-h-screen overflow-hidden text-lux-ink">
      {/* Orbes mediterráneos suaves */}
      <div className="pointer-events-none absolute -left-24 top-[-6rem] h-72 w-72 rounded-full bg-lux-turquoise/12 blur-3xl" />
      <div className="pointer-events-none absolute -right-20 top-40 h-80 w-80 rounded-full bg-lux-champagne/15 blur-3xl" />

      <div className="relative z-10 mx-auto w-full max-w-3xl space-y-6 px-4 py-10 md:py-14">
        <header className="mb-2 text-center md:mb-6">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-lux-navy to-lux-sea text-white shadow-[0_16px_32px_-18px_rgba(7,26,47,0.9)] ring-1 ring-white/40">
            <Anchor size={26} />
          </div>
          <p className="lux-eyebrow">Boating Ibiza</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-lux-ink md:text-5xl">
            {propuesta.agenciaNombre}
          </h1>
          <div className="gold-line mx-auto mt-4 w-28" />
          <p className="mt-3 text-sm text-slate-600 md:text-base">
            Tu propuesta de charter exclusivo
          </p>
        </header>

        {/* Superyacht Concierge: asesor real que firma la propuesta (Fase 5) */}
        {asesor ? (
          <div className="card-luxury flex items-center gap-4 p-4 md:p-5">
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-full border-[3px] border-lux-champagne/70 bg-lux-ivory shadow-[var(--shadow-card)] ring-4 ring-white">
              {asesor.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={asesor.avatarUrl}
                  alt={`Foto de ${asesor.nombre}`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-lux-navy to-lux-sea font-display text-2xl font-semibold text-white">
                  {asesor.nombre.trim().charAt(0).toUpperCase() || "A"}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <p className="lux-eyebrow text-lux-champagne">Superyacht Concierge</p>
              <p className="mt-1 text-sm leading-relaxed text-slate-700 md:text-base">
                Propuesta diseñada especialmente para ti por nuestro asesor{" "}
                <span className="font-display text-base font-semibold text-lux-navy md:text-lg">
                  {asesor.nombre}
                </span>
                .
              </p>
            </div>
          </div>
        ) : null}

        {/* Carrusel automático del barco + experiencias a bordo (Fase 5) */}
        {galeria.length > 0 || experiencias.length > 0 ? (
          <CarruselBarcoLujo
            nombreBarco={propuesta.barcoNombre}
            fotos={galeria}
            experiencias={experiencias}
          />
        ) : null}

        <section className="card-luxury relative overflow-hidden p-6 md:p-8">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-lux-turquoise via-lux-champagne to-transparent" />

          <div className="mb-8 flex flex-col items-start justify-between gap-6 sm:flex-row sm:items-center">
            <div>
              <p className="lux-eyebrow mb-1 text-slate-500">Embarcación</p>
              <h2 className="font-display text-3xl font-semibold tracking-tight text-lux-ink md:text-4xl">
                {propuesta.barcoNombre}
              </h2>
              {propuesta.barcoCapacidad ? (
                <p className="mt-1 text-sm text-slate-500">
                  Hasta {propuesta.barcoCapacidad} personas
                </p>
              ) : null}
            </div>
            <div className="w-full rounded-2xl border border-lux-champagne/30 bg-lux-champagne/5 p-4 text-left sm:w-auto sm:text-right">
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-lux-champagne">
                Total hoy
              </p>
              <p className="font-display text-3xl font-semibold tracking-tight text-lux-navy md:text-4xl">
                {formatearEuros(pagoInicial)}
              </p>
            </div>
          </div>

          <div className="mb-6 grid grid-cols-2 gap-4 rounded-2xl border border-slate-900/8 bg-slate-50 p-5">
            <div>
              <p className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Calendar size={12} /> Fecha
              </p>
              <p className="font-medium text-slate-800">{formatearFecha(propuesta.fecha)}</p>
            </div>
            <div>
              <p className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                <Clock size={12} /> Horario
              </p>
              <p className="font-medium text-slate-800">{propuesta.claveFranja}</p>
            </div>
          </div>

          {tbc ? (
            <div className="mb-6 text-xs font-semibold">
              {tbcVigente ? (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <Clock size={12} />{' '}
                  {tbc.expiraEl
                    ? `Franja retenida para ti hasta las ${formatearHora(tbc.expiraEl)}`
                    : 'Franja retenida para ti'}
                </span>
              ) : tbc.estado === 'reservado' ? (
                <span className="inline-flex items-center gap-1 text-emerald-700">
                  <CheckCircle2 size={12} /> Franja reservada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-amber-700">
                  <Clock size={12} /> La retención de la franja ha caducado
                </span>
              )}
            </div>
          ) : null}

          <div className="mb-6 space-y-2">
            {lineas.map((linea, index) => (
              <div
                key={`${linea.tipo}-${index}`}
                className="flex items-start justify-between gap-4 rounded-xl border border-slate-900/8 bg-white p-4"
              >
                <div>
                  <p className="font-medium text-slate-800">{linea.concepto}</p>
                  <p className="text-xs text-slate-500">Pagado a {linea.destinatario}</p>
                </div>
                <p className="whitespace-nowrap font-semibold text-lux-navy">
                  {formatearEuros(linea.importe)}
                </p>
              </div>
            ))}
          </div>

          <div className="mb-6 space-y-1 rounded-xl border border-slate-900/8 bg-lux-ivory p-4">
            <div className="flex justify-between text-sm text-slate-600">
              <span>Total hoy</span>
              <span className="font-bold text-lux-ink">{formatearEuros(pagoInicial)}</span>
            </div>
            <div className="flex justify-between text-sm text-slate-500">
              <span>Saldo el día del charter (al armador)</span>
              <span>{formatearEuros(saldoBarco)}</span>
            </div>
          </div>

          {error ? (
            <p
              role="alert"
              className="mb-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700"
            >
              {error}
            </p>
          ) : null}

          {confirmada ? (
            <>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-center">
                <p className="flex items-center justify-center gap-2 text-lg font-bold text-emerald-700">
                  <CheckCircle2 size={20} /> ¡Reserva confirmada!
                </p>
                <p className="mt-1 text-sm text-emerald-800/80">
                  Hemos recibido el pago de {formatearEuros(pagoInicial)}. Nos vemos a bordo.
                </p>
              </div>

              {qrBoarding && checkinUrl ? (
                <div className="mt-4 rounded-2xl border border-slate-900/8 bg-white p-5 text-center shadow-[var(--shadow-card)]">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                    Pase de embarque
                  </p>
                  <Image
                    src={qrBoarding}
                    alt="QR de embarque"
                    width={190}
                    height={190}
                    className="mx-auto my-3 rounded-lg border border-slate-900/8 bg-white p-2"
                  />
                  <a
                    href={checkinUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="break-all text-xs text-lux-sea transition-colors hover:text-lux-navy"
                  >
                    {checkinUrl}
                  </a>
                  <p className="mt-2 text-xs text-slate-500">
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
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise py-4 text-lg font-bold text-white shadow-[var(--shadow-glow-sea)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_24px_48px_-22px_rgba(2,132,199,0.85)]"
                >
                  <CreditCard size={24} /> Pagar {formatearEuros(pagoInicial)} y confirmar
                </button>
                <p className="text-center text-xs text-slate-500">
                  La reserva se confirma solo cuando el pago se completa. Todavía no se ha hecho
                  ningún cargo: la tarjeta se introduce en el siguiente paso.
                </p>
              </div>
            )
          ) : (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-center">
              <p className="flex items-center justify-center gap-2 text-lg font-bold text-amber-800">
                <Clock size={20} /> La retención de la franja ha caducado
              </p>
              <p className="mt-1 text-sm text-amber-900/80">
                No se ha realizado ningún cargo. Pide una nueva propuesta a tu agencia para
                reservar esta fecha.
              </p>
            </div>
          )}
        </section>

        <section className="card-luxury flex h-[420px] flex-col overflow-hidden">
          <div className="flex shrink-0 items-center gap-3 border-b border-slate-900/8 bg-white p-5">
            <div className="rounded-lg bg-lux-turquoise/10 p-2 text-lux-sea">
              <MessageSquare size={18} />
            </div>
            <div>
              <h3 className="font-display text-base font-semibold text-lux-ink md:text-lg">
                Habla con tu agente
              </h3>
              <p className="text-[10px] text-slate-500 md:text-xs">
                Resuelve cualquier duda sobre tu reserva.
              </p>
            </div>
          </div>

          <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto p-4">
            {chat.length === 0 ? (
              <p className="mt-4 text-center text-sm text-slate-500">
                Envía un mensaje para comenzar.
              </p>
            ) : (
              chat.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.remitente === 'client' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl p-3 text-sm md:p-4 ${
                      msg.remitente === 'client'
                        ? 'rounded-br-none bg-lux-navy text-white shadow-[0_12px_26px_-16px_rgba(7,26,47,0.85)]'
                        : 'rounded-bl-none border border-slate-900/8 bg-slate-100 text-slate-700'
                    }`}
                  >
                    <p>{msg.contenido}</p>
                    <span className="mt-1 block text-right text-[10px] opacity-70">
                      {formatearHora(msg.creadoEl)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={handleEnviar}
            className="flex shrink-0 gap-3 border-t border-slate-900/8 bg-white p-4"
          >
            <input
              type="text"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escribe tu mensaje..."
              maxLength={2000}
              className="flex-1 rounded-xl border border-slate-900/10 bg-white px-4 py-3 text-sm text-lux-ink transition-colors placeholder:text-slate-400 focus:border-lux-sea focus:outline-none focus:ring-2 focus:ring-lux-turquoise/20"
            />
            <button
              type="submit"
              disabled={enviando || !texto.trim()}
              className="flex shrink-0 items-center justify-center rounded-xl bg-lux-sea px-5 py-3 font-medium text-white transition-colors hover:bg-lux-turquoise disabled:opacity-50"
            >
              {enviando ? '...' : <Send size={18} />}
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
