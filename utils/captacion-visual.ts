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

/** Tipo de medio del Hero de captación (Fase 10): imagen fija o vídeo corto. */
export type HeroMediaTipo = 'imagen' | 'video';

/** ¿La URL apunta a un contenedor de vídeo servido desde el bucket? */
export function esUrlDeVideo(url: string | null | undefined): boolean {
  if (!url) return false;
  return /\.(mp4|webm)(?:[?#]|$)/i.test(url.trim());
}

/**
 * Tipo efectivo del Hero. Si el jsonb trae `hero_media_tipo` explícito se
 * respeta; si no (filas anteriores a la Fase 10) se infiere de la extensión
 * de la URL para que un Hero en vídeo nunca se pinte como `<img>`.
 */
export function resolverHeroMediaTipo(
  valor: unknown,
  heroUrl?: string | null
): HeroMediaTipo {
  if (valor === 'video' || valor === 'imagen') return valor;
  return esUrlDeVideo(heroUrl) ? 'video' : 'imagen';
}

export type CaptacionVisual = {
  hero_imagen_url?: string | null;
  /** Fase 10: `video` reproduce el Hero con `<video>`; `imagen` con `<img>`. */
  hero_media_tipo?: HeroMediaTipo;
  galeria_urls?: string[];
  titulo_hero?: string;
  subtitulo_hero?: string;
  paleta?: PaletaCaptacion;
  color_primario?: string;
  color_acento?: string;
  estilo_tarjeta?: EstiloTarjetaCaptacion;
  /** Ampliación: aplicar también el diseño en la página de propuesta/pago. */
  aplicar_en_propuesta?: boolean;
  mensaje_cabecera_propuesta?: string;
  imagen_cabecera_propuesta_url?: string | null;
};

export const PALETAS_CAPTACION: { valor: PaletaCaptacion; etiqueta: string }[] = [
  { valor: 'marfil_oro', etiqueta: 'Marfil / Oro' },
  { valor: 'marino_ibiza', etiqueta: 'Marino Ibiza' },
  { valor: 'atardecer', etiqueta: 'Atardecer' },
  { valor: 'minimal_blanco', etiqueta: 'Minimal Blanco' },
  { valor: 'personalizada', etiqueta: 'Personalizada' },
];

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO = 'Tu propuesta de charter exclusivo';

export const CAPTACION_VISUAL_POR_DEFECTO: Required<CaptacionVisual> = {
  hero_imagen_url: null,
  hero_media_tipo: 'imagen',
  galeria_urls: [],
  titulo_hero: 'Tu día en el mar, a tu manera.',
  subtitulo_hero: 'Cuéntanos cuándo quieres salir, cuántos venís y qué te apetece. Preparamos una propuesta con barco, tripulación y ruta, sin compromiso.',
  paleta: 'marfil_oro',
  color_primario: '#0284C7',
  color_acento: '#C59B27',
  estilo_tarjeta: 'cristal',
  aplicar_en_propuesta: true,
  mensaje_cabecera_propuesta: MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO,
  imagen_cabecera_propuesta_url: null,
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

  const heroUrl = texto(datos.hero_imagen_url, null);

  return {
    hero_imagen_url: heroUrl,
    // Fase 10: tipo explícito del jsonb o inferido por extensión (legacy).
    hero_media_tipo: resolverHeroMediaTipo(datos.hero_media_tipo, heroUrl),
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
    // Ampliación: solo un `false` explícito desactiva la propuesta; el jsonb
    // legado (sin la clave) se comporta como activado.
    aplicar_en_propuesta: datos.aplicar_en_propuesta !== false,
    mensaje_cabecera_propuesta:
      texto(datos.mensaje_cabecera_propuesta, CAPTACION_VISUAL_POR_DEFECTO.mensaje_cabecera_propuesta) ??
      CAPTACION_VISUAL_POR_DEFECTO.mensaje_cabecera_propuesta,
    imagen_cabecera_propuesta_url: texto(datos.imagen_cabecera_propuesta_url, null),
  };
}

/** Diseño efectivo que recibe la página de propuesta/pago del cliente. */
export type DisenoPropuesta = {
  aplicar: boolean;
  colorPrimario: string;
  colorAcento: string;
  estiloTarjeta: EstiloTarjetaCaptacion;
  imagenCabecera: string | null;
  mensajeCabecera: string;
  /** Fase 10: si la cabecera es un vídeo, el portal lo pinta con `<video>`. */
  cabeceraEsVideo: boolean;
};

/**
 * Resuelve el diseño de la propuesta desde el jsonb (crudo o ya parseado).
 *
 * La imagen de cabecera propia tiene prioridad; si no hay, se reutiliza la
 * imagen Hero de captación. El color primario solo manda con la paleta
 * `personalizada` —igual que en `/inquire`—, y en el resto se usa el color de
 * marca de la agencia (`brand_color`) o el azul de plataforma. Con el toggle
 * desactivado se devuelve el diseño de plataforma sin aplicar.
 */
export function resolverDisenoPropuesta(valor: unknown, colorBaseAgencia?: string | null): DisenoPropuesta {
  const visual = parsearCaptacionVisual(valor);

  if (!visual.aplicar_en_propuesta) {
    return {
      aplicar: false,
      colorPrimario: CAPTACION_VISUAL_POR_DEFECTO.color_primario,
      colorAcento: CAPTACION_VISUAL_POR_DEFECTO.color_acento,
      estiloTarjeta: CAPTACION_VISUAL_POR_DEFECTO.estilo_tarjeta,
      imagenCabecera: null,
      mensajeCabecera: MENSAJE_CABECERA_PROPUESTA_POR_DEFECTO,
      cabeceraEsVideo: false,
    };
  }

  const primario =
    visual.paleta === 'personalizada'
      ? visual.color_primario
      : colorValido(colorBaseAgencia, CAPTACION_VISUAL_POR_DEFECTO.color_primario);

  const imagenCabecera = visual.imagen_cabecera_propuesta_url ?? visual.hero_imagen_url;
  const usaImagenPropia = visual.imagen_cabecera_propuesta_url !== null;

  return {
    aplicar: true,
    colorPrimario: primario,
    colorAcento: visual.color_acento,
    estiloTarjeta: visual.estilo_tarjeta,
    imagenCabecera,
    mensajeCabecera: visual.mensaje_cabecera_propuesta,
    // La imagen propia de la propuesta siempre es imagen; reutilizar el Hero
    // solo pinta vídeo cuando el Hero es de tipo vídeo (explícito o por URL).
    cabeceraEsVideo:
      !usaImagenPropia &&
      (visual.hero_media_tipo === 'video' || esUrlDeVideo(imagenCabecera)),
  };
}

/** Clases de superficie según el estilo de tarjeta (sin padding: lo pone cada uso). */
export function claseSuperficieTarjeta(estilo: EstiloTarjetaCaptacion): string {
  if (estilo === 'solido') {
    return 'rounded-3xl bg-white shadow-[0_24px_60px_-24px_rgba(7,26,47,0.35)] ring-1 ring-slate-900/10';
  }
  if (estilo === 'editorial') {
    return 'card-luxury border-t-4';
  }
  return 'card-luxury';
}
