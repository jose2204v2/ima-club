import { NextResponse, type NextRequest } from 'next/server';

/**
 * Proxy de la plataforma (Next 16: `proxy.ts` sustituye a `middleware.ts`).
 *
 * Única responsabilidad: copiar la ruta solicitada a la cabecera `x-pathname`
 * para que el layout del dashboard pueda aplicar la protección de rutas por rol
 * en el servidor (v3 §3.2–§3.3). Los layouts no reciben el pathname, así que el
 * bloqueo del acceso directo por URL necesita esta cabecera.
 *
 * No toca cookies ni sesión: el contexto y los permisos se resuelven en el
 * servidor con `obtenerContextoConGuard()`.
 */
export function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-pathname', request.nextUrl.pathname);

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  // Solo el dashboard: el portal público y los webhooks no necesitan esta cabecera.
  matcher: ['/dashboard', '/dashboard/:path*'],
};
