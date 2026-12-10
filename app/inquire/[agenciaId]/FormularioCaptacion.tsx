'use client';

import { useState, useSyncExternalStore } from 'react';
import { Anchor, CheckCircle2, LoaderCircle, Send } from 'lucide-react';
import { enviarSolicitudLead } from './actions';
import { FRANJAS_PREFERIDAS } from '@/utils/leads';
import {
  PROVENIENCIAS,
  requiereDetalleProveniencia,
  type Proveniencia,
} from '@/utils/proveniencia';
import {
  PREFIJOS_TELEFONO,
  PREFIJO_TELEFONO_POR_DEFECTO,
  componerTelefono,
  type PrefijoTelefono,
} from '@/utils/telefonos';

/**
 * Formulario público de captación (v3 §5.2 paso 1).
 * Solo pinta los campos: la escritura la hace la Server Action con service role.
 */

const LABEL = 'mb-1.5 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500';
const CAMPO =
  'w-full rounded-xl border border-slate-900/12 bg-white px-4 py-3 text-sm text-lux-ink outline-none transition-colors placeholder:text-slate-400 focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';
/** Igual que `CAMPO` pero con ancho fijo: no lleva `w-full` para no competir. */
const CAMPO_PREFIJO =
  'w-[7.5rem] shrink-0 rounded-xl border border-slate-900/12 bg-white px-3 py-3 text-sm font-semibold text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';

export default function FormularioCaptacion({
  agenciaId,
  agenciaNombre,
  color,
  colorAcento,
  estiloTarjeta = 'cristal',
}: {
  agenciaId: string;
  agenciaNombre: string;
  color: string;
  colorAcento?: string;
  estiloTarjeta?: 'cristal' | 'solido' | 'editorial';
}) {
  const claseTarjeta = `animate-fade-in-up p-6 md:p-8 ${estiloTarjeta === 'solido' ? 'rounded-2xl bg-white shadow-2xl ring-1 ring-slate-900/10' : estiloTarjeta === 'editorial' ? 'card-luxury border-t-4 p-6 md:p-8' : 'card-luxury'}`;
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  // Teléfono internacional: el cliente elige su prefijo y escribe el número.
  const [prefijoTelefono, setPrefijoTelefono] = useState<PrefijoTelefono>(
    PREFIJO_TELEFONO_POR_DEFECTO
  );
  const [telefono, setTelefono] = useState('');
  const [fecha, setFecha] = useState('');
  const [personas, setPersonas] = useState('2');
  const [franja, setFranja] = useState<string>('Full Day');
  const [notas, setNotas] = useState('');
  // Bloque 3: ¿cómo nos conociste? + quién te ha referido.
  const [proveniencia, setProveniencia] = useState('');
  const [provenienciaDetalle, setProvenienciaDetalle] = useState('');
  const [referidoPor, setReferidoPor] = useState('');
  const [trampa, setTrampa] = useState('');
  const [consentimiento, setConsentimiento] = useState(false);

  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmacion, setConfirmacion] = useState<string | null>(null);

  // El mínimo del calendario solo vale en el navegador (en el servidor ""):
  // así no se desajusta la hidratación entre servidor (UTC) y navegador
  // (Europe/Madrid), sin leer la fecha en un efecto.
  const hoy = useSyncExternalStore(
    () => () => {},
    () =>
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date()),
    () => ''
  );

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setEnviando(true);

    const resultado = await enviarSolicitudLead({
      agenciaId,
      nombre,
      email,
      telefono: componerTelefono(prefijoTelefono, telefono),
      fecha,
      personas: Number(personas) || 1,
      franja: franja as (typeof FRANJAS_PREFERIDAS)[number]['valor'],
      notas,
      proveniencia: proveniencia as Proveniencia,
      provenienciaDetalle,
      referidoPor,
      trampa,
    });

    if (!resultado.ok) {
      setError(resultado.error);
      setEnviando(false);
      return;
    }

    setConfirmacion(resultado.mensaje);
    setEnviando(false);
  }

  if (confirmacion) {
    return (
      <div className={`${claseTarjeta} text-center`}>
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 ring-1 ring-emerald-200">
          <CheckCircle2 size={28} />
        </div>
        <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-lux-ink">
          Solicitud enviada
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
          {confirmacion}
        </p>
        <p className="mt-6 text-[11px] font-semibold uppercase tracking-[0.16em] text-lux-champagne">
          {agenciaNombre}
        </p>
      </div>
    );
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={claseTarjeta}
      style={estiloTarjeta === 'editorial' && colorAcento ? { borderTopColor: colorAcento } : undefined}
    >
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label className={LABEL} htmlFor="nombre">
            Nombre y apellidos
          </label>
          <input
            id="nombre"
            required
            autoComplete="name"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Cómo te llamas"
            className={CAMPO}
          />
        </div>

        <div>
          <label className={LABEL} htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="tu@email.com"
            className={CAMPO}
          />
        </div>

        <div>
          <label className={LABEL} htmlFor="telefono">
            Teléfono / WhatsApp
          </label>
          <div className="flex gap-2">
            <select
              id="prefijo-telefono"
              aria-label="Prefijo internacional"
              value={prefijoTelefono}
              onChange={(e) => setPrefijoTelefono(e.target.value as PrefijoTelefono)}
              className={CAMPO_PREFIJO}
            >
              {PREFIJOS_TELEFONO.map((opcion) => (
                <option key={opcion.valor} value={opcion.valor}>
                  {opcion.etiqueta}
                </option>
              ))}
            </select>
            <input
              id="telefono"
              type="tel"
              required
              autoComplete="tel"
              inputMode="tel"
              value={telefono}
              onChange={(e) => setTelefono(e.target.value)}
              placeholder={prefijoTelefono === 'otro' ? '+44 7700 900123' : '600 000 000'}
              className={CAMPO}
            />
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Elige tu país y escribe el número: te escribimos por WhatsApp.
          </p>
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-3">
        <div>
          <label className={LABEL} htmlFor="fecha">
            Fecha deseada
          </label>
          <input
            id="fecha"
            type="date"
            min={hoy || undefined}
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
            className={CAMPO}
          />
        </div>

        <div>
          <label className={LABEL} htmlFor="personas">
            Invitados
          </label>
          <input
            id="personas"
            type="number"
            min={1}
            max={500}
            required
            value={personas}
            onChange={(e) => setPersonas(e.target.value)}
            className={CAMPO}
          />
        </div>

        <div>
          <label className={LABEL} htmlFor="franja">
            Franja preferida
          </label>
          <select
            id="franja"
            value={franja}
            onChange={(e) => setFranja(e.target.value)}
            className={CAMPO}
          >
            {FRANJAS_PREFERIDAS.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta} · {opcion.detalle}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Bloque 3: ¿cómo nos conociste? y quién te ha referido */}
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <div>
          <label className={LABEL} htmlFor="proveniencia">
            ¿Cómo nos conociste?
          </label>
          <select
            id="proveniencia"
            required
            value={proveniencia}
            onChange={(e) => setProveniencia(e.target.value)}
            className={CAMPO}
          >
            <option value="" disabled>
              Elige una opción
            </option>
            {PROVENIENCIAS.map((opcion) => (
              <option key={opcion.valor} value={opcion.valor}>
                {opcion.etiqueta}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-slate-500">
            {PROVENIENCIAS.find((opcion) => opcion.valor === proveniencia)?.detalle ??
              'Nos ayuda a preparar mejor tu propuesta.'}
          </p>
        </div>

        <div>
          <label className={LABEL} htmlFor="referido-por">
            Referido por
          </label>
          <input
            id="referido-por"
            value={referidoPor}
            onChange={(e) => setReferidoPor(e.target.value)}
            maxLength={120}
            placeholder="Nombre de quien te recomienda"
            className={CAMPO}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Opcional: un amigo, el concierge de tu hotel o una agencia colaboradora.
          </p>
        </div>
      </div>

      {requiereDetalleProveniencia(proveniencia) && (
        <div className="mt-4">
          <label className={LABEL} htmlFor="proveniencia-detalle">
            Cuéntanos cómo nos conociste
          </label>
          <input
            id="proveniencia-detalle"
            required
            value={provenienciaDetalle}
            onChange={(e) => setProvenienciaDetalle(e.target.value)}
            maxLength={180}
            placeholder="Feria náutica, revista, evento privado…"
            className={CAMPO}
          />
        </div>
      )}

      <div className="mt-4">
        <label className={LABEL} htmlFor="notas">
          Notas y preferencias
        </label>
        <textarea
          id="notas"
          rows={4}
          value={notas}
          onChange={(e) => setNotas(e.target.value)}
          placeholder="Tipo de barco, ruta soñada, celebración, niños a bordo…"
          className={`${CAMPO} resize-none`}
        />
      </div>

      {/* Campo trampa anti-bot: oculto para personas y lectores de pantalla */}
      <div className="hidden" aria-hidden="true">
        <label htmlFor="empresa_web">No rellenar</label>
        <input
          id="empresa_web"
          tabIndex={-1}
          autoComplete="off"
          value={trampa}
          onChange={(e) => setTrampa(e.target.value)}
        />
      </div>

      <label className="mt-5 flex items-start gap-3 text-xs leading-relaxed text-slate-600">
        <input
          type="checkbox"
          required
          checked={consentimiento}
          onChange={(e) => setConsentimiento(e.target.checked)}
          className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 accent-lux-sea"
        />
        <span>
          Autorizo a {agenciaNombre} a contactarme sobre esta solicitud. Mis datos se usan solo
          para preparar y enviarme la propuesta del charter.
        </span>
      </label>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700"
        >
          {error}
        </div>
      )}

      <button
        type="submit"
        disabled={enviando}
        style={{ backgroundColor: color }}
        className="mt-6 flex w-full items-center justify-center gap-2 rounded-xl px-6 py-3.5 text-sm font-bold text-white shadow-[var(--shadow-glow-sea)] transition-transform hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {enviando ? (
          <>
            <LoaderCircle size={18} className="animate-spin" /> Enviando solicitud…
          </>
        ) : (
          <>
            <Send size={18} /> Pedir mi propuesta
          </>
        )}
      </button>

      <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
        <Anchor size={12} /> Respuesta personalizada en menos de 24 h
      </p>
    </form>
  );
}
