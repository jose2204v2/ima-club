'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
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
import { enlaceWhatsapp } from '@/utils/whatsapp-comercial';

/**
 * Formulario público de captación (v3 §5.2 paso 1).
 * Solo pinta los campos: la escritura la hace la Server Action con service role.
 */

const LABEL = 'mb-1.5 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500';
const CAMPO =
  'w-full rounded-xl border border-slate-900/12 bg-white px-4 py-3 text-sm text-lux-ink outline-none transition-colors placeholder:text-slate-400 focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';
/** Glifo de WhatsApp (lucide no incluye iconos de marca): mismo SVG que el portal. */
function WhatsappIcono({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.966 1.164-.198.199-.396.223-.693.075-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.019-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.05-.52-.099-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51a12.8 12.8 0 0 0-.57-.01c-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.999-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0 0 20.463 3.488" />
    </svg>
  );
}

/** Igual que `CAMPO` pero con ancho fijo: no lleva `w-full` para no competir. */
const CAMPO_PREFIJO =
  'w-[7.5rem] shrink-0 rounded-xl border border-slate-900/12 bg-white px-3 py-3 text-sm font-semibold text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';

export default function FormularioCaptacion({
  agenciaId,
  agenciaNombre,
  color,
  colorAcento,
  estiloTarjeta = 'cristal',
  whatsappNumero = null,
}: {
  agenciaId: string;
  agenciaNombre: string;
  color: string;
  colorAcento?: string;
  estiloTarjeta?: 'cristal' | 'solido' | 'editorial';
  /** Solo dígitos internacionales (resueltos en servidor, 0046). */
  whatsappNumero?: string | null;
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
  const [presupuesto, setPresupuesto] = useState('');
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

  // Fase 10 + 0046: enlace de WhatsApp directo de la agencia. El número llega
  // ya resuelto y en dígitos desde el servidor (`whatsapp_comercial` con
  // respaldo en `cliente_contacto_telefono`), así el botón sale para agencias
  // `vip` y `simple`.
  const whatsappUrl = whatsappNumero
    ? enlaceWhatsapp(
        whatsappNumero,
        `Hola ${agenciaNombre}, quiero un charter privado en Ibiza. Mi nombre es ${nombre || '…'} y busco ${personas || '…'} personas${fecha ? ` el ${fecha}` : ''}. ¿Podéis ayudarme?`
      )
    : null;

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

    // RGPD (Fase 15): sin la casilla no se envía nada (el servidor también
    // lo exige con el literal `true`, ver actions.ts).
    if (!consentimiento) {
      setError('Debes aceptar la política de privacidad para enviar la solicitud');
      return;
    }

    setEnviando(true);

    const resultado = await enviarSolicitudLead({
      agenciaId,
      nombre,
      email,
      telefono: componerTelefono(prefijoTelefono, telefono),
      fecha,
      personas: Number(personas) || 1,
      franja: franja as (typeof FRANJAS_PREFERIDAS)[number]['valor'],
      presupuesto: presupuesto.trim(),
      notas,
      proveniencia: proveniencia as Proveniencia,
      provenienciaDetalle,
      referidoPor,
      consentimientoRgpd: consentimiento,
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
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mx-auto mt-5 flex w-full max-w-sm items-center justify-center gap-2 rounded-xl bg-[#25D366] px-6 py-3.5 text-sm font-bold text-white shadow transition hover:brightness-105"
          >
            <WhatsappIcono className="h-5 w-5" /> Contactar por WhatsApp directo
          </a>
        ) : null}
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

      <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-4">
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

        <div>
          <label className={LABEL} htmlFor="presupuesto">
            Presupuesto estimado (€)
          </label>
          <input
            id="presupuesto"
            type="number"
            min={1}
            step="0.01"
            inputMode="decimal"
            value={presupuesto}
            onChange={(e) => setPresupuesto(e.target.value)}
            placeholder="2000"
            className={CAMPO}
          />
          <p className="mt-1 text-[11px] text-slate-500">
            Opcional: nos ayuda a ajustar tu propuesta.
          </p>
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
          para preparar y enviarme la propuesta del charter (RGPD/LOPDGDD). Consulta la{' '}
          <Link href="/legal/privacidad" target="_blank" className="font-semibold text-lux-sea underline">política de privacidad</Link>{' '}
          y el <Link href="/legal/aviso-legal" target="_blank" className="font-semibold text-lux-sea underline">aviso legal</Link>.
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

      {whatsappUrl ? (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#25D366] px-6 py-3.5 text-sm font-bold text-white shadow transition hover:brightness-105"
        >
          <WhatsappIcono className="h-5 w-5" /> Contactar por WhatsApp directo
        </a>
      ) : null}

      <p className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
        <Anchor size={12} /> Respuesta personalizada en menos de 24 h
      </p>
    </form>
  );
}
