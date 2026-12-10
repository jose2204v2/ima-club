import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad HTTP (hardening de ciberseguridad, Fase 8).
 *
 * - `Strict-Transport-Security`: fuerza HTTPS durante 2 años en el dominio y sus
 *   subdominios (`preload` para la lista HSTS de los navegadores).
 * - `Content-Security-Policy`: solo se ejecuta código del propio origen, Stripe
 *   (Elements y 3D Secure) y Supabase; las imágenes pueden venir del Storage
 *   (`*.supabase.co`), del generador de QR de los emails y de `data:`/`blob:`
 *   (avatares y vistas previas locales). `object-src 'none'` bloquea plugins y
 *   `base-uri 'self'` impide secuestrar rutas relativas con un `<base>` inyectado.
 * - `X-Frame-Options: DENY` y `frame-ancestors 'none'`: nada puede embeber la app
 *   en un iframe (clickjacking).
 * - `X-Content-Type-Options: nosniff`: el navegador no adivina tipos MIME.
 * - `Referrer-Policy: strict-origin-when-cross-origin`: no se filtra la ruta
 *   completa (con UUID de propuesta) a terceros.
 * - `Permissions-Policy`: se apagan cámara, micrófono, geolocalización y USB; el
 *   pago (Payment Request) solo se permite en el propio origen.
 *
 * Nota sobre la CSP: Next.js inyecta scripts y estilos *inline* (bootstrap de la
 * app y tokens de Tailwind), así que `script-src` y `style-src` necesitan
 * `'unsafe-inline'`. Endurecerla con nonces requeriría mover la cabecera al
 * proxy y firmar cada respuesta; queda anotado en `CONTEXT.md` §6.6.
 */
const esProduccion = process.env.NODE_ENV === 'production';

const DIRECTIVAS_CSP = [
  "default-src 'self'",
  // Stripe.js + bundle de Next. `'unsafe-eval'` solo en desarrollo (HMR/Turbopack).
  `script-src 'self' 'unsafe-inline' https://js.stripe.com https://*.supabase.co${
    esProduccion ? '' : " 'unsafe-eval'"
  }`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://*.supabase.co https://api.qrserver.com",
  "font-src 'self' data:",
  // Supabase (REST + Realtime por WSS) y Stripe (API + 3D Secure).
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.stripe.com https://*.stripe.com",
  // Elementos de pago y retos 3DS de Stripe.
  "frame-src https://js.stripe.com https://hooks.stripe.com https://*.stripe.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "media-src 'self' https://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(esProduccion ? ['upgrade-insecure-requests'] : []),
].join('; ');

const cabecerasSeguridad = [
  {
    key: 'Strict-Transport-Security',
    value: 'max-age=63072000; includeSubDomains; preload',
  },
  { key: 'Content-Security-Policy', value: DIRECTIVAS_CSP },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=(), usb=(), payment=(self)',
  },
];

const nextConfig: NextConfig = {
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'api.qrserver.com',
        port: '',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: cabecerasSeguridad,
      },
    ];
  },
};

export default nextConfig;