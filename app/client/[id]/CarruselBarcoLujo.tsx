'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';

/**
 * Carrusel de lujo del barco para el portal del cliente (Fase 5, v3 §3.3 y §5.2).
 *
 * - Desliza las fotos del barco **automáticamente** con transición suave
 *   (crossfade + micro-zoom) cada 4,5 segundos.
 * - Se pausa al pasar el ratón o al tocar en móvil, y respeta
 *   `prefers-reduced-motion` (sin avance automático).
 * - Controles discretos `‹` `›`, indicadores elegantes y tira de miniaturas
 *   clicables.
 * - Debajo, las tarjetas de **experiencias a bordo** del armador.
 *
 * No transporta ningún dato interno: solo nombre, fotos públicas y textos que el
 * armador marca como visibles para el cliente.
 */

export type ExperienciaCarrusel = {
  titulo: string;
  descripcion: string;
  imagenUrl: string | null;
};

const INTERVALO_MS = 4500;

export default function CarruselBarcoLujo({
  nombreBarco,
  fotos,
  experiencias = [],
}: {
  nombreBarco: string;
  fotos: string[];
  experiencias?: ExperienciaCarrusel[];
}) {
  const total = fotos.length;
  const [indice, setIndice] = useState(0);
  const [pausado, setPausado] = useState(false);
  // La preferencia del sistema se lee en el initializer (solo cliente: este
  // carrusel se monta en el portal, sin SSR del valor) y se sigue con el listener.
  const [reducido, setReducido] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );
  const temporizadorToque = useRef<number | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const consulta = window.matchMedia('(prefers-reduced-motion: reduce)');
    const alCambiar = () => setReducido(consulta.matches);
    consulta.addEventListener('change', alCambiar);
    return () => consulta.removeEventListener('change', alCambiar);
  }, []);

  useEffect(() => {
    if (total <= 1 || pausado || reducido) return;
    const temporizador = window.setInterval(() => {
      setIndice((anterior) => (anterior + 1) % total);
    }, INTERVALO_MS);
    return () => window.clearInterval(temporizador);
  }, [total, pausado, reducido]);

  useEffect(
    () => () => {
      if (temporizadorToque.current !== null) window.clearTimeout(temporizadorToque.current);
    },
    []
  );

  const ir = useCallback(
    (delta: number) => {
      if (total <= 1) return;
      setIndice((anterior) => (anterior + delta + total) % total);
    },
    [total]
  );

  const alTocar = () => {
    setPausado(true);
    if (temporizadorToque.current !== null) window.clearTimeout(temporizadorToque.current);
    temporizadorToque.current = window.setTimeout(() => setPausado(false), 6000);
  };

  if (total === 0 && experiencias.length === 0) return null;

  return (
    <div className="space-y-4">
      {total > 0 ? (
        <div
          className="group relative overflow-hidden rounded-3xl border border-lux-champagne/30 bg-lux-navy shadow-[var(--shadow-lift)]"
          onMouseEnter={() => setPausado(true)}
          onMouseLeave={() => setPausado(false)}
          onTouchStart={alTocar}
          onFocus={() => setPausado(true)}
          onBlur={() => setPausado(false)}
        >
          <div className="relative aspect-[16/10] w-full">
            {fotos.map((foto, posicion) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${foto}-${posicion}`}
                src={foto}
                alt={`${nombreBarco} — foto ${posicion + 1}`}
                loading={posicion === 0 ? 'eager' : 'lazy'}
                className={`absolute inset-0 h-full w-full object-cover transition-all duration-[1200ms] ease-out ${
                  posicion === indice ? 'scale-100 opacity-100' : 'scale-[1.05] opacity-0'
                }`}
              />
            ))}

            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-lux-navy/90 via-lux-navy/15 to-transparent" />

            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-4 md:p-5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-lux-champagne-soft">
                  A bordo
                </p>
                <p className="truncate font-display text-xl font-semibold tracking-tight text-white md:text-2xl">
                  {nombreBarco}
                </p>
              </div>
              {total > 1 ? (
                <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm">
                  {indice + 1} / {total}
                </span>
              ) : null}
            </div>

            {total > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => ir(-1)}
                  aria-label="Foto anterior"
                  className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full border border-white/25 bg-white/15 p-2 text-white opacity-0 backdrop-blur-sm transition-all hover:bg-white/30 focus:opacity-100 group-hover:opacity-100"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  type="button"
                  onClick={() => ir(1)}
                  aria-label="Foto siguiente"
                  className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full border border-white/25 bg-white/15 p-2 text-white opacity-0 backdrop-blur-sm transition-all hover:bg-white/30 focus:opacity-100 group-hover:opacity-100"
                >
                  <ChevronRight size={18} />
                </button>

                <div className="absolute inset-x-0 bottom-14 flex items-center justify-center gap-1.5">
                  {fotos.map((foto, posicion) => (
                    <button
                      key={`punto-${foto}-${posicion}`}
                      type="button"
                      onClick={() => setIndice(posicion)}
                      aria-label={`Ver foto ${posicion + 1}`}
                      aria-current={posicion === indice}
                      className={`h-1.5 rounded-full transition-all duration-300 ${
                        posicion === indice
                          ? 'w-6 bg-lux-champagne-soft'
                          : 'w-1.5 bg-white/50 hover:bg-white/80'
                      }`}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>

          {total > 1 ? (
            <div className="custom-scrollbar flex gap-2 overflow-x-auto bg-lux-navy/70 p-2.5">
              {fotos.map((foto, posicion) => (
                <button
                  key={`mini-${foto}-${posicion}`}
                  type="button"
                  onClick={() => setIndice(posicion)}
                  aria-label={`Ver foto ${posicion + 1}`}
                  className={`h-12 w-16 shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                    posicion === indice
                      ? 'border-lux-champagne opacity-100'
                      : 'border-white/20 opacity-60 hover:opacity-100'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={foto}
                    alt=""
                    aria-hidden="true"
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {experiencias.length > 0 ? (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles size={15} className="text-lux-champagne" />
            <h3 className="font-display text-lg font-semibold tracking-tight text-lux-ink">
              Experiencias a bordo
            </h3>
            <div className="gold-line hidden flex-1 sm:block" />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            {experiencias.map((experiencia, posicion) => (
              <article
                key={`${experiencia.titulo}-${posicion}`}
                className="card-luxury card-luxury-hover overflow-hidden"
              >
                {experiencia.imagenUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={experiencia.imagenUrl}
                    alt={experiencia.titulo}
                    className="h-36 w-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div className="h-1.5 w-full bg-gradient-to-r from-lux-turquoise via-lux-champagne to-transparent" />
                )}
                <div className="p-4">
                  <p className="font-display text-base font-semibold tracking-tight text-lux-ink">
                    {experiencia.titulo}
                  </p>
                  {experiencia.descripcion ? (
                    <p className="mt-1 text-sm leading-relaxed text-slate-600">
                      {experiencia.descripcion}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
