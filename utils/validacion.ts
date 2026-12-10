import { z } from 'zod';

/**
 * Validación de identificadores en rutas públicas (Fase 8, hardening).
 *
 * Las páginas `/client/[id]`, `/inquire/[agenciaId]` y `/checkin/[token]`
 * reciben el identificador **directamente de la URL**: cualquier cadena llega
 * hasta la consulta a Supabase. Antes de tocar la base de datos se valida el
 * formato con Zod (mismo patrón UUID que usan las Server Actions) y, si no
 * encaja, la página responde 404 sin llegar a consultar.
 *
 * Regla adicional: los errores de Postgres **nunca** se muestran al visitante.
 * Se registran en el servidor (`console.error`) y la página devuelve un aviso
 * neutro.
 */

/** UUID canónico (8-4-4-4-12) en hex; el mismo patrón de todas las acciones. */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const uuidSchema = z.string().trim().regex(UUID_RE, 'Identificador no válido');

/** ¿Es un UUID con formato correcto? (para props y helpers síncronos) */
export function uuidValido(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && UUID_RE.test(valor.trim());
}

/** Mensaje público neutro cuando falla una lectura con service role. */
export const ERROR_CONSULTA_PUBLICA =
  'No hemos podido cargar la información en este momento. Inténtalo de nuevo en unos minutos.';

/**
 * Valida el parámetro de ruta y devuelve el UUID limpio o `null`.
 * La página decide entonces entre `notFound()` y su vista de error.
 */
export function leerUuidDeRuta(valor: string | null | undefined): string | null {
  const parsed = uuidSchema.safeParse(valor ?? '');
  return parsed.success ? parsed.data : null;
}
