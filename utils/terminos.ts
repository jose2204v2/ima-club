/**
 * Versión y auditoría de los textos legales aceptados (Fase 15).
 *
 * La aceptación de condiciones en `/client/[id]` se persiste en
 * `propuestas.terminos_aceptados_at` / `version_terminos` **antes** del cargo en
 * `/api/stripe/cobrar` (TRLGDCU arts. 97–103 y PSD2: el consentimiento debe ser
 * previo, informado y auditable). La versión se calcula en servidor a partir de
 * la versión base más un hash corto de los textos configurables vigentes en
 * `config_plataforma`, de modo que si el admin edita un texto la auditoría
 * refleja qué versión vio el cliente.
 */

export const VERSION_TERMINOS_BASE = '2026-12-10-v1';

export const SLUGS_LEGALES = ['aviso-legal', 'privacidad', 'cookies', 'condiciones'] as const;

export type SlugLegal = (typeof SLUGS_LEGALES)[number];

export function esSlugLegal(valor: string): valor is SlugLegal {
  return (SLUGS_LEGALES as readonly string[]).includes(valor);
}

export type TextosLegalesConfig = {
  texto_aviso_legal?: string | null;
  texto_privacidad?: string | null;
  texto_cookies?: string | null;
  texto_condiciones_plataforma?: string | null;
};

function hashCorto(texto: string): string {
  let hash = 5381;
  for (let i = 0; i < texto.length; i++) {
    hash = ((hash << 5) + hash + texto.charCodeAt(i)) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * Versión de términos a guardar en `propuestas.version_terminos`.
 * Sin textos configurables devuelve la versión base; con textos, la base más
 * el hash de los cuatro textos para detectar qué aceptó el cliente.
 */
export function versionTerminos(textos?: TextosLegalesConfig | null): string {
  const crudo = [
    textos?.texto_aviso_legal ?? '',
    textos?.texto_privacidad ?? '',
    textos?.texto_cookies ?? '',
    textos?.texto_condiciones_plataforma ?? '',
  ]
    .map((texto) => texto.trim())
    .join('|');

  if (crudo.replace(/\|/g, '') === '') return VERSION_TERMINOS_BASE;
  return `${VERSION_TERMINOS_BASE}-${hashCorto(crudo)}`;
}
