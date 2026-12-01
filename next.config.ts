import type { NextConfig } from "next";

/**
 * Cabeceras de seguridad HTTP comunes (hardening antes del lanzamiento).
 *
 * - `X-Frame-Options: DENY`: nadie puede embeber la app en un iframe (clickjacking).
 * - `X-Content-Type-Options: nosniff`: el navegador no adivina tipos MIME.
 * - `Referrer-Policy: strict-origin-when-cross-origin`: no se filtra la ruta
 *   completa (con UUID de propuesta) a terceros.
 * - `Permissions-Policy`: se apagan cámara, micrófono, geolocalización y USB; el
 *   pago (Payment Request) solo se permite en el propio origen.
 *
 * No se añade CSP estricta todavía: Stripe Elements y Next inyectan estilos y
 * scripts propios y habría que firmarla con nonces (queda para Fase 4).
 */
const cabecerasSeguridad = [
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