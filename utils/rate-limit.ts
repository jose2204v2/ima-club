import 'server-only';

/**
 * Rate limiting **en memoria** para endpoints y Server Actions públicos
 * (v3 §3.3 y deuda §6.6: el portal no tenía límite por IP ni por propuesta).
 *
 * - Ventana fija por clave: `conteo` reinicia al cumplirse `ventanaMs`.
 * - Sin dependencias externas ni Redis: cada instancia de servidor mantiene su
 *   propio mapa. Es suficiente para frenar abuso, enumeración de propuestas y
 *   reintentos masivos de tarjeta; para límites globales exactos habría que
 *   moverlo a un almacén compartido (Upstash/Redis) en Fase 4.
 * - El mapa se poda al crecer para no acumular claves de IPs antiguas.
 */

type Ventana = { conteo: number; reinicio: number };

export type ResultadoRateLimit =
  | { permitido: true; restantes: number }
  | { permitido: false; reintentarEnSegundos: number };

const MAX_CLAVES = 5000;

const ventanas = new Map<string, Ventana>();

function podar(ahora: number) {
  if (ventanas.size < MAX_CLAVES) return;
  for (const [clave, ventana] of ventanas) {
    if (ventana.reinicio <= ahora) ventanas.delete(clave);
  }
}

/**
 * Consume un intento de la clave indicada.
 *
 * @param clave   Identificador del límite (p. ej. `stripe:cobrar:ip:1.2.3.4`).
 * @param maximo  Intentos permitidos dentro de la ventana.
 * @param ventanaMs Duración de la ventana en milisegundos.
 */
export function limitar(clave: string, maximo: number, ventanaMs: number): ResultadoRateLimit {
  const ahora = Date.now();
  podar(ahora);

  const actual = ventanas.get(clave);

  if (!actual || actual.reinicio <= ahora) {
    ventanas.set(clave, { conteo: 1, reinicio: ahora + ventanaMs });
    return { permitido: true, restantes: Math.max(maximo - 1, 0) };
  }

  if (actual.conteo >= maximo) {
    return {
      permitido: false,
      reintentarEnSegundos: Math.max(Math.ceil((actual.reinicio - ahora) / 1000), 1),
    };
  }

  actual.conteo += 1;
  return { permitido: true, restantes: Math.max(maximo - actual.conteo, 0) };
}

/** IP del cliente a partir de las cabeceras del proxy/CDN (Vercel, Cloudflare…). */
export function obtenerIp(cabeceras: Headers): string {
  const reenviada = cabeceras.get('x-forwarded-for');
  if (reenviada) {
    const primera = reenviada.split(',')[0]?.trim();
    if (primera) return primera;
  }

  return (
    cabeceras.get('cf-connecting-ip')?.trim() ||
    cabeceras.get('x-real-ip')?.trim() ||
    'desconocida'
  );
}

/** Solo para pruebas/diagnóstico: vacía las ventanas en memoria. */
export function reiniciarRateLimit() {
  ventanas.clear();
}
