/**
 * Origen de propuestas, reservas y clientes en la **visión global de flota**
 * (migración `0049`, armador/admin): «Directo» si lo creó una empresa propia, o
 * la agencia colaboradora que lo trajo (`propuestas.agencia_id`,
 * `clientes.agencia_propietaria_id`).
 */

/** Estados de `proposal_status` que ya no cuentan como propuesta activa. */
export const ESTADOS_PROPUESTA_CERRADA = ['rechazada', 'expirada'] as const;

/** ¿La propuesta sigue viva (borrador, enviada o aceptada)? */
export function propuestaEstaActiva(status: string | null | undefined): boolean {
  if (!status) return true;
  return !(ESTADOS_PROPUESTA_CERRADA as readonly string[]).includes(status);
}

/**
 * Resuelve el origen de un registro de la flota.
 *
 * - `agenciaId` nulo o de una empresa propia → `directo: true`.
 * - Agencia colaboradora → `directo: false` y su nombre si la RLS de `empresas`
 *   (`empresas_colaboradora_flota_select`) lo ha devuelto.
 */
export function resolverOrigenFlota(
  agenciaId: string | null | undefined,
  empresasPropias: string[],
  nombresEmpresas: Record<string, string>
): { directo: boolean; nombreAgencia: string | null } {
  if (!agenciaId || empresasPropias.includes(agenciaId)) {
    return { directo: true, nombreAgencia: null };
  }
  return { directo: false, nombreAgencia: nombresEmpresas[agenciaId] ?? null };
}

/** Mapa `id → nombre` a partir de las filas de `empresas` que devuelve la RLS. */
export function mapaNombresEmpresas(
  filas: { id: string; nombre: string }[] | null | undefined
): Record<string, string> {
  const mapa: Record<string, string> = {};
  (filas ?? []).forEach((empresa) => {
    mapa[empresa.id] = empresa.nombre;
  });
  return mapa;
}
