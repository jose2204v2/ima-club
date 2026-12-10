/**
 * Política de contraseñas de Boating Ibiza (Fase 8, hardening de ciberseguridad).
 *
 * Módulo **puro** (sin `server-only`) para que la misma regla se aplique en el
 * formulario de `/register` y en el servidor (`utils/altas.ts`,
 * `app/actions/admin.ts`, `app/actions/empresa.ts`). Una contraseña que entra al
 * sistema por Auth o por el alta de un coordinador debe cumplir:
 *
 *   * mínimo **10 caracteres** (máximo 72, el límite de bcrypt en Supabase Auth);
 *   * al menos una **mayúscula**, una **minúscula** y un **número**;
 *   * no estar en la lista de contraseñas filtradas más habituales (mitigación
 *     local de *Leaked Password Protection*, que además conviene activar en el
 *     panel de Supabase Auth → Providers → Email).
 */

export const PASSWORD_MIN_LONGITUD = 10;
export const PASSWORD_MAX_LONGITUD = 72;

/** Contraseñas más filtradas en brechas públicas (comparación sin distinguir mayúsculas). */
const PASSWORDS_FILTRADAS = new Set([
  '1234567890',
  '12345678901',
  '123456789012',
  'password1',
  'password123',
  'password1234',
  'qwertyuiop',
  'qwerty12345',
  'iloveyou123',
  'admin12345',
  'administrador1',
  'contraseña1',
  'contrasena1',
  'boatingibiza',
  'boatingibiza1',
  'ibiza12345',
  'charter123',
  'welcometo1',
  'letmein123',
  'sunshine1',
  'football1',
  'princess1',
  'superman1',
  'trustno123',
]);

export type ResultadoPassword = { ok: true } | { ok: false; error: string };

/** Requisito individual para pintar la checklist del formulario de registro. */
export type RequisitoPassword = {
  clave: 'longitud' | 'minuscula' | 'mayuscula' | 'numero' | 'no_filtrada';
  etiqueta: string;
  cumple: boolean;
};

/** Checklist de la contraseña con el estado de cada requisito. */
export function requisitosPassword(password: string): RequisitoPassword[] {
  const valor = password ?? '';

  return [
    {
      clave: 'longitud',
      etiqueta: `Al menos ${PASSWORD_MIN_LONGITUD} caracteres`,
      cumple: valor.length >= PASSWORD_MIN_LONGITUD && valor.length <= PASSWORD_MAX_LONGITUD,
    },
    { clave: 'minuscula', etiqueta: 'Una minúscula', cumple: /[a-z]/.test(valor) },
    { clave: 'mayuscula', etiqueta: 'Una mayúscula', cumple: /[A-Z]/.test(valor) },
    { clave: 'numero', etiqueta: 'Un número', cumple: /[0-9]/.test(valor) },
    {
      clave: 'no_filtrada',
      etiqueta: 'No aparece en filtraciones conocidas',
      cumple: valor.trim() !== '' && !PASSWORDS_FILTRADAS.has(valor.trim().toLowerCase()),
    },
  ];
}

/** Motivos de rechazo en orden de comprobación (para pintarlos en la UI). */
export function motivosPasswordInsegura(password: string): string[] {
  const valor = password ?? '';
  const motivos: string[] = [];

  if (valor.length < PASSWORD_MIN_LONGITUD) {
    motivos.push(`Al menos ${PASSWORD_MIN_LONGITUD} caracteres`);
  }
  if (valor.length > PASSWORD_MAX_LONGITUD) {
    motivos.push(`Como máximo ${PASSWORD_MAX_LONGITUD} caracteres`);
  }
  if (!/[a-z]/.test(valor)) motivos.push('Una letra minúscula');
  if (!/[A-Z]/.test(valor)) motivos.push('Una letra mayúscula');
  if (!/[0-9]/.test(valor)) motivos.push('Un número');
  if (PASSWORDS_FILTRADAS.has(valor.trim().toLowerCase())) {
    motivos.push('Una contraseña que no aparezca en filtraciones conocidas');
  }

  return motivos;
}

/**
 * Valida la contraseña y devuelve el primer motivo de rechazo con un texto
 * listo para mostrar al usuario.
 */
export function validarPasswordSegura(password: string): ResultadoPassword {
  const motivos = motivosPasswordInsegura(password);
  if (motivos.length === 0) return { ok: true };

  return {
    ok: false,
    error: `La contraseña debe incluir: ${motivos.join(', ').toLowerCase()}.`,
  };
}
