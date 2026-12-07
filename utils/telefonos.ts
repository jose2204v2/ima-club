/**
 * Teléfonos internacionales (Fase 4 — captación pública y CRM).
 *
 * El cliente potencial elige su país en un selector de prefijo y escribe su
 * número; la plataforma guarda siempre el número en formato internacional
 * `+<prefijo><dígitos>` (sin espacios), que es lo que valida Zod (7–20
 * caracteres con `+`).
 *
 * Vive fuera de `app/actions/*` porque lo importan componentes de cliente
 * (`"use client"`), Server Components y Server Actions.
 */

/** Prefijos del selector: los mercados reales del charter en Ibiza + "Otro". */
export const PREFIJOS_TELEFONO = [
  { valor: '+34', etiqueta: '+34 ES', pais: 'España' },
  { valor: '+44', etiqueta: '+44 UK', pais: 'Reino Unido' },
  { valor: '+33', etiqueta: '+33 FR', pais: 'Francia' },
  { valor: '+49', etiqueta: '+49 DE', pais: 'Alemania' },
  { valor: '+39', etiqueta: '+39 IT', pais: 'Italia' },
  { valor: '+1', etiqueta: '+1 US', pais: 'Estados Unidos y Canadá' },
  { valor: '+41', etiqueta: '+41 CH', pais: 'Suiza' },
  { valor: '+31', etiqueta: '+31 NL', pais: 'Países Bajos' },
  { valor: '+593', etiqueta: '+593 EC', pais: 'Ecuador' },
  { valor: 'otro', etiqueta: '+… Otro', pais: 'Otro país (escribe el prefijo)' },
] as const;

export type PrefijoTelefono = (typeof PREFIJOS_TELEFONO)[number]['valor'];

/** Prefijo por defecto del formulario público (agencia española). */
export const PREFIJO_TELEFONO_POR_DEFECTO: PrefijoTelefono = '+34';

/** Prefijos reales (sin la opción "Otro"), de más largo a más corto. */
const PREFIJOS_REALES = PREFIJOS_TELEFONO.filter((opcion) => opcion.valor !== 'otro')
  .map((opcion) => opcion.valor)
  .sort((a, b) => b.length - a.length);

/**
 * Deja solo `+` (únicamente al principio) y dígitos: quita espacios, guiones,
 * puntos, paréntesis y barras que el usuario escribe al copiar su número.
 */
export function limpiarTelefono(valor: string): string {
  const soloPermitidos = (valor ?? '').replace(/[^\d+]/g, '');
  const digitos = soloPermitidos.replace(/\+/g, '');
  return soloPermitidos.startsWith('+') ? `+${digitos}` : digitos;
}

/** `+` seguido de 6 a 19 dígitos empezando por distinto de 0 (E.164). */
const TELEFONO_INTERNACIONAL = /^\+[1-9]\d{5,18}$/;

/** ¿Es un teléfono internacional válido? (`+` y entre 7 y 20 caracteres). */
export function esTelefonoInternacionalValido(valor: string): boolean {
  const limpio = limpiarTelefono(valor);
  return limpio.length >= 7 && limpio.length <= 20 && TELEFONO_INTERNACIONAL.test(limpio);
}

/**
 * Une el prefijo del selector con el número escrito. Con `prefijo = 'otro'` se
 * respeta lo que teclea el usuario (que debe incluir su `+prefijo`). Si el
 * número ya trae el prefijo, no se duplica.
 */
export function componerTelefono(prefijo: string, numero: string): string {
  const limpio = limpiarTelefono(numero);
  if (!limpio) return '';
  if (prefijo === 'otro') return limpio;
  // Si el usuario escribió el número completo (`+44…`), se respeta tal cual.
  if (limpio.startsWith('+')) return limpio;

  const prefijoLimpio = limpiarTelefono(prefijo);
  if (limpio.startsWith(prefijoLimpio)) return limpio;
  return `${prefijoLimpio}${limpio}`;
}

/**
 * Separa un teléfono guardado entre prefijo conocido y resto del número, para
 * poder rellenar el selector al editar un cliente o lead. Si no reconoce el
 * prefijo devuelve `otro` con el número completo.
 */
export function separarTelefono(valor: string | null | undefined): {
  prefijo: PrefijoTelefono;
  numero: string;
} {
  const limpio = limpiarTelefono(valor ?? '');
  if (!limpio) return { prefijo: PREFIJO_TELEFONO_POR_DEFECTO, numero: '' };

  // Teléfono nacional heredado (sin `+`): se asume el país por defecto.
  if (!limpio.startsWith('+')) {
    return { prefijo: PREFIJO_TELEFONO_POR_DEFECTO, numero: limpio.replace(/^0+/, '') };
  }

  const encontrado = PREFIJOS_REALES.find((prefijo) => limpio.startsWith(prefijo));
  if (!encontrado) return { prefijo: 'otro', numero: limpio };

  return {
    prefijo: encontrado as PrefijoTelefono,
    numero: limpio.slice(encontrado.length),
  };
}

/**
 * Normaliza teléfonos heredados (los guardados antes de la Fase 4, sin `+`):
 * los que ya son internacionales se respetan, `00…` pasa a `+…` y un número
 * nacional se completa con el prefijo por defecto (+34). Se usa al convertir un
 * lead antiguo en cliente para que la validación internacional no lo rechace.
 */
export function normalizarTelefono(valor: string | null | undefined): string {
  const limpio = limpiarTelefono(valor ?? '');
  if (!limpio) return '';
  if (limpio.startsWith('+')) return limpio;
  if (limpio.startsWith('00')) return `+${limpio.slice(2)}`;

  return `${PREFIJO_TELEFONO_POR_DEFECTO}${limpio}`;
}
