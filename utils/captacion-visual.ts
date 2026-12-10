/**
 * Utilidades del diseño visual de captación (v3 §5.2 paso 1, Fase 9).
 * `empresas.captacion_visual` es jsonb y guarda: hero, galería, titular y paleta.
 */

export type PaletaCaptacion =
  | 'marfil_oro'
  | 'marino_ibiza'
  | 'atardecer'
  | 'minimal_blanco'
  | 'personalizada';

export type EstiloTarjetaCaptacion = 'cristal' | 'solido' | 'editorial';

export type CaptacionVisual = {
  hero_imagen_url?: string | null;
  galeria_urls?: string[];
  titulo_hero?: string;
  subtitulo_hero?: string;
  paleta?: PaletaCaptacion;
  color_primario?: string;
  color_acento?: string;
  estilo_tarjeta?: EstiloTarjetaCaptacion;
};

export const PALETAS_CAPTACION: { valor: PaletaCaptacion; etiqueta: string }[] = [
  { valor: 'marfil_oro', etiqueta: 'Marfil / Oro' },
  { valor: 'marino_ibiza', etiqueta: 'Marino Ibiza' },
  { valor: 'atardecer', etiqueta: 'Atardecer' },
  { valor: 'minimal_blanco', etiqueta: 'Minimal Blanco' },
  { valor: 'personalizada', etiqueta: 'Personalizada' },
];

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const CAPTACION_VISUAL_POR_DEFECTO: Required<CaptacionVisual> = {
  hero_imagen_url: null,
  galeria_urls: [],
  titulo_hero: 'Tu día en el mar, a tu manera.',
  subtitulo_hero: 'Cuéntanos cuándo quieres salir, cuántos venís y qué te apetece. Preparamos una propuesta con barco, tripulación y ruta, sin compromiso.',
  paleta: 'marfil_oro',
  color_primario: '#0284C7',
  color_acento: '#C59B27',
  estilo_tarjeta: 'cristal',
};

const PALETAS = PALETAS_CAPTACION.map((paleta) => paleta.valor);
const ESTILOS_TARJETA: EstiloTarjetaCaptacion[] = ['cristal', 'solido', 'editorial'];

const texto = (valor: unknown, vacio: string | null): string | null =>
  typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : vacio;

const colorValido = (valor: unknown, fallback: string): string =>
  typeof valor === 'string' && COLOR_RE.test(valor.trim()) ? valor.trim() : fallback;

/** Parsea el jsonb de la BD y lo completa con los valores por defecto. */
export function parsearCaptacionVisual(valor: unknown): Required<CaptacionVisual> {
  if (!valor || typeof valor !== 'object') return { ...CAPTACION_VISUAL_POR_DEFECTO };
  const datos = valor as Record<string, unknown>;
  const galeria = Array.isArray(datos.galeria_urls)
    ? datos.galeria_urls
        .filter((url): url is string => typeof url === 'string' && url.trim() !== '')
        .slice(0, 8)
    : [];

  return {
    hero_imagen_url: texto(datos.hero_imagen_url, null),
    galeria_urls: galeria,
    titulo_hero: texto(datos.titulo_hero, CAPTACION_VISUAL_POR_DEFECTO.titulo_hero) ?? CAPTACION_VISUAL_POR_DEFECTO.titulo_hero,
    subtitulo_hero:
      texto(datos.subtitulo_hero, CAPTACION_VISUAL_POR_DEFECTO.subtitulo_hero) ??
      CAPTACION_VISUAL_POR_DEFECTO.subtitulo_hero,
    paleta: (PALETAS as string[]).includes(String(datos.paleta))
      ? (datos.paleta as PaletaCaptacion)
      : CAPTACION_VISUAL_POR_DEFECTO.paleta,
    color_primario: colorValido(datos.color_primario, CAPTACION_VISUAL_POR_DEFECTO.color_primario),
    color_acento: colorValido(datos.color_acento, CAPTACION_VISUAL_POR_DEFECTO.color_acento),
    estilo_tarjeta: (ESTILOS_TARJETA as string[]).includes(String(datos.estilo_tarjeta))
      ? (datos.estilo_tarjeta as EstiloTarjetaCaptacion)
      : CAPTACION_VISUAL_POR_DEFECTO.estilo_tarjeta,
  };
}
