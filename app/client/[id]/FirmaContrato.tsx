'use client';

import { useRef, useState } from 'react';
import { CheckCircle2, LoaderCircle, PenTool, Plus, Trash2 } from 'lucide-react';
import type { PortalAcompanante, PortalContrato } from './types';

/**
 * Formulario de firma del contrato a nombre del capitán (Bloque D, `0038`).
 *
 * Capitán y texto llegan resueltos desde servidor: el navegador solo aporta
 * titular, acompañantes y la firma en canvas. Al enviar llama a
 * `POST /api/contratos/firmar`, que vuelve a resolver capitán/plantilla y
 * guarda el snapshot; tras firmar, `router.refresh()` recarga el portal ya
 * con el QR desbloqueado.
 */

type FirmaContratoProps = {
  propuestaId: string;
  contrato: PortalContrato;
  onFirmado: () => void;
};

const CAMPO =
  'min-h-11 w-full rounded-xl border border-slate-900/12 bg-white px-3 py-2.5 text-sm text-lux-ink outline-none transition-colors focus:border-lux-sea focus:ring-2 focus:ring-lux-turquoise/20';
const ETIQUETA = 'mb-1 block text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500';

export default function FirmaContrato({ propuestaId, contrato, onFirmado }: FirmaContratoProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dibujandoRef = useRef(false);
  const ultimoPuntoRef = useRef<{ x: number; y: number } | null>(null);

  const [titularNombre, setTitularNombre] = useState('');
  const [titularDocumento, setTitularDocumento] = useState('');
  const [acompanantes, setAcompanantes] = useState<PortalAcompanante[]>([]);
  const [tieneFirma, setTieneFirma] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const capitanNombre = contrato.capitanNombre ?? 'Capitán asignado por THE TRIBE';
  const textoContrato = contrato.plantillaTexto;

  const posicionEnCanvas = (evento: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((evento.clientX - rect.left) / rect.width) * canvas.width,
      y: ((evento.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const iniciarTrazo = (evento: React.PointerEvent<HTMLCanvasElement>) => {
    evento.preventDefault();
    const canvas = canvasRef.current;
    const punto = posicionEnCanvas(evento);
    if (!canvas || !punto) return;
    canvas.setPointerCapture(evento.pointerId);
    dibujandoRef.current = true;
    ultimoPuntoRef.current = punto;
    setTieneFirma(true);
  };

  const dibujarTrazo = (evento: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dibujandoRef.current) return;
    const canvas = canvasRef.current;
    const contexto = canvas?.getContext('2d');
    const punto = posicionEnCanvas(evento);
    const anterior = ultimoPuntoRef.current;
    if (!canvas || !contexto || !punto || !anterior) return;

    contexto.lineWidth = 2.4;
    contexto.lineCap = 'round';
    contexto.lineJoin = 'round';
    contexto.strokeStyle = '#0f2b4c';
    contexto.beginPath();
    contexto.moveTo(anterior.x, anterior.y);
    contexto.lineTo(punto.x, punto.y);
    contexto.stroke();
    ultimoPuntoRef.current = punto;
  };

  const terminarTrazo = () => {
    dibujandoRef.current = false;
    ultimoPuntoRef.current = null;
  };

  const limpiarFirma = () => {
    const canvas = canvasRef.current;
    const contexto = canvas?.getContext('2d');
    if (canvas && contexto) contexto.clearRect(0, 0, canvas.width, canvas.height);
    setTieneFirma(false);
  };

  const actualizarAcompanante = (indice: number, campo: keyof PortalAcompanante, valor: string) => {
    setAcompanantes((previos) =>
      previos.map((item, i) => (i === indice ? { ...item, [campo]: valor } : item))
    );
  };

  const anadirAcompanante = () => {
    if (acompanantes.length >= 30) return;
    setAcompanantes((previos) => [...previos, { nombre: '', documento: '' }]);
  };

  const quitarAcompanante = (indice: number) => {
    setAcompanantes((previos) => previos.filter((_, i) => i !== indice));
  };

  const firmar = async (evento: React.FormEvent) => {
    evento.preventDefault();
    if (guardando) return;
    setError(null);

    if (titularNombre.trim().length < 2) {
      setError('Escribe tu nombre completo como titular.');
      return;
    }
    if (titularDocumento.trim().length < 3) {
      setError('Escribe tu DNI o pasaporte como titular.');
      return;
    }
    const acompanantesValidos = acompanantes
      .map((item) => ({ nombre: item.nombre.trim(), documento: item.documento.trim() }))
      .filter((item) => item.nombre.length > 0 || item.documento.length > 0);
    if (acompanantesValidos.some((item) => item.nombre.length < 2 || item.documento.length < 3)) {
      setError('Cada acompañante necesita nombre y documento completos.');
      return;
    }
    if (!tieneFirma || !canvasRef.current) {
      setError('Firma en el recuadro antes de continuar.');
      return;
    }

    const firmaDatos = canvasRef.current.toDataURL('image/png');
    if (!firmaDatos.startsWith('data:image/png;base64,') || firmaDatos.length > 300000) {
      setError('La firma no se pudo guardar. Límpiala e inténtalo de nuevo.');
      return;
    }

    setGuardando(true);
    try {
      const respuesta = await fetch('/api/contratos/firmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          propuestaId,
          titularNombre: titularNombre.trim(),
          titularDocumento: titularDocumento.trim(),
          acompanantes: acompanantesValidos,
          firmaDatos,
        }),
      });
      const datos = (await respuesta.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!respuesta.ok || !datos?.ok) {
        setError(datos?.error ?? 'No se pudo guardar la firma. Inténtalo de nuevo.');
        return;
      }

      onFirmado();
    } catch {
      setError('No se pudo guardar la firma. Revisa tu conexión e inténtalo de nuevo.');
    } finally {
      setGuardando(false);
    }
  };

  return (
    <form onSubmit={firmar} className="space-y-5 text-left">
      <div className="rounded-2xl border border-slate-900/8 bg-lux-ivory/60 p-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">
          Contrato a nombre del capitán
        </p>
        <p className="mt-1 font-display text-base font-semibold text-lux-navy">{capitanNombre}</p>
        <p className="mt-2 text-xs leading-relaxed text-slate-600">
          Tras firmar verás tu pase de embarque con QR. El capitán lo validará al embarcar.
        </p>
      </div>

      {textoContrato ? (
        <div className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-2xl border border-slate-900/8 bg-white p-4 text-[13px] leading-relaxed text-slate-700">
          {textoContrato}
        </div>
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
          El armador aún no ha publicado el texto del contrato. Contacta con tu agencia.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={ETIQUETA} htmlFor="titular-nombre">
            Titular — nombre completo
          </label>
          <input
            id="titular-nombre"
            type="text"
            required
            value={titularNombre}
            onChange={(evento) => setTitularNombre(evento.target.value)}
            className={CAMPO}
            placeholder="Nombre y apellidos"
            autoComplete="name"
          />
        </div>
        <div>
          <label className={ETIQUETA} htmlFor="titular-documento">
            Titular — DNI / pasaporte
          </label>
          <input
            id="titular-documento"
            type="text"
            required
            value={titularDocumento}
            onChange={(evento) => setTitularDocumento(evento.target.value)}
            className={CAMPO}
            placeholder="N.º de documento"
          />
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className={ETIQUETA}>Acompañantes</p>
          <button
            type="button"
            onClick={anadirAcompanante}
            disabled={acompanantes.length >= 30}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 text-xs font-semibold text-lux-navy transition-colors hover:border-lux-turquoise/40 disabled:opacity-60"
          >
            <Plus size={14} /> Añadir
          </button>
        </div>
        {acompanantes.length === 0 ? (
          <p className="text-xs text-slate-500">
            Opcional: añade a cada pasajero con su documento para la lista de embarque.
          </p>
        ) : (
          <div className="space-y-2">
            {acompanantes.map((item, indice) => (
              <div key={indice} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                <div>
                  <label className={ETIQUETA} htmlFor={`acompanante-nombre-${indice}`}>
                    Nombre
                  </label>
                  <input
                    id={`acompanante-nombre-${indice}`}
                    type="text"
                    value={item.nombre}
                    onChange={(evento) => actualizarAcompanante(indice, 'nombre', evento.target.value)}
                    className={CAMPO}
                    placeholder="Nombre y apellidos"
                  />
                </div>
                <div>
                  <label className={ETIQUETA} htmlFor={`acompanante-documento-${indice}`}>
                    Documento
                  </label>
                  <input
                    id={`acompanante-documento-${indice}`}
                    type="text"
                    value={item.documento}
                    onChange={(evento) => actualizarAcompanante(indice, 'documento', evento.target.value)}
                    className={CAMPO}
                    placeholder="DNI / pasaporte"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => quitarAcompanante(indice)}
                  title="Quitar acompañante"
                  className="mb-1 inline-flex h-11 w-11 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 text-rose-600 transition-colors hover:bg-rose-100"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div>
        <div className="flex items-center justify-between">
          <p className={ETIQUETA}>Tu firma</p>
          <button
            type="button"
            onClick={limpiarFirma}
            className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-slate-900/12 bg-white px-2.5 text-xs font-semibold text-lux-navy transition-colors hover:border-lux-turquoise/40"
          >
            <Trash2 size={14} /> Limpiar
          </button>
        </div>
        <canvas
          ref={canvasRef}
          width={640}
          height={180}
          onPointerDown={iniciarTrazo}
          onPointerMove={dibujarTrazo}
          onPointerUp={terminarTrazo}
          onPointerLeave={terminarTrazo}
          className="h-44 w-full touch-none rounded-xl border border-slate-900/15 bg-white"
          aria-label="Recuadro para firmar con el dedo o el ratón"
        />
        <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-500">
          <PenTool size={11} /> Dibuja tu firma con el dedo o el ratón. Al firmar aceptas el contrato
          en nombre propio y de los acompañantes declarados.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-700"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={guardando || !textoContrato}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-lux-sea to-lux-turquoise py-4 text-lg font-bold text-white shadow-[var(--shadow-glow-sea)] transition-all duration-300 hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {guardando ? (
          <>
            <LoaderCircle size={20} className="animate-spin" /> Guardando tu firma…
          </>
        ) : (
          <>
            <CheckCircle2 size={20} /> Firmar contrato y ver mi QR
          </>
        )}
      </button>
    </form>
  );
}
