import Link from 'next/link';

/**
 * Pie legal reutilizable (Fase 15): enlaza las cuatro páginas públicas de
 * `/legal/*` exigidas por la LSSI-CE (art. 10) y el RGPD/LOPDGDD.
 *
 * Se monta en las pantallas públicas (`/login`, `/inquire/[agenciaId]`,
 * `/client/[id]` y `/checkin/[token]`) sin tocar sus flujos: es solo navegación.
 * Sin `"use client"`: puede usarse desde Server y Client Components.
 */
export default function FooterLegal({ className = '' }: { className?: string }) {
  return (
    <footer className={`relative z-10 px-4 pb-6 pt-2 text-center ${className}`}>
      <nav
        aria-label="Información legal"
        className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] font-medium text-slate-500"
      >
        <Link href="/legal/aviso-legal" className="transition-colors hover:text-lux-navy">
          Aviso legal
        </Link>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <Link href="/legal/privacidad" className="transition-colors hover:text-lux-navy">
          Privacidad
        </Link>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <Link href="/legal/cookies" className="transition-colors hover:text-lux-navy">
          Cookies
        </Link>
        <span aria-hidden="true" className="text-slate-300">
          ·
        </span>
        <Link href="/legal/condiciones" className="transition-colors hover:text-lux-navy">
          Condiciones de contratación
        </Link>
      </nav>
      <p className="mt-1 text-[10px] text-slate-400">© Boating Ibiza · Ibiza, Illes Balears</p>
    </footer>
  );
}
