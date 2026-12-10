/**
 * Tema personalizable del dashboard por empresa (Fase 10).
 *
 * Se guarda dentro del jsonb `empresas.captacion_visual` bajo la clave
 * `tema_dashboard`, junto al diseño de captación/propuesta, para no requerir
 * migración nueva: la lectura fusiona con los valores por defecto y la
 * escritura preserva el resto de claves del jsonb.
 *
 * Las paletas fijan sidebar, color primario y acento; el estilo ajusta la
 * densidad/superficie de las tarjetas. Los colores propios solo se aplican
 * con la paleta `personalizada`; el resto usa los valores de la paleta.
 */

export type PaletaDashboard =
  | 'superyacht_clasico'
  | 'mediterraneo_esmeralda'
  | 'oceano_profundo'
  | 'borgona_lujo'
  | 'personalizada';

export type EstiloDashboard = 'editorial_cristal' | 'solido_elevado' | 'compacto_ejecutivo';

export type TemaDashboard = {
  paleta: PaletaDashboard;
  estilo: EstiloDashboard;
  color_sidebar: string;
  color_primario: string;
  color_acento: string;
};

export type PaletaDashboardDef = {
  valor: PaletaDashboard;
  etiqueta: string;
  descripcion: string;
  sidebar: string;
  primario: string;
  acento: string;
};

export const PALETAS_DASHBOARD: PaletaDashboardDef[] = [
  {
    valor: 'superyacht_clasico',
    etiqueta: 'Superyacht Clásico',
    descripcion: 'Marino abisal, turquesa Ibiza y oro champán: el diseño de plataforma.',
    sidebar: '#071A2F',
    primario: '#0284C7',
    acento: '#C59B27',
  },
  {
    valor: 'mediterraneo_esmeralda',
    etiqueta: 'Mediterráneo Esmeralda',
    descripcion: 'Verde profundo con dorado cálido, fresco y editorial.',
    sidebar: '#06231D',
    primario: '#0E7C66',
    acento: '#D4A94E',
  },
  {
    valor: 'oceano_profundo',
    etiqueta: 'Océano Profundo',
    descripcion: 'Azul noche intenso con cian eléctrico y plata.',
    sidebar: '#04142B',
    primario: '#2563EB',
    acento: '#7DD3FC',
  },
  {
    valor: 'borgona_lujo',
    etiqueta: 'Borgoña de Lujo',
    descripcion: 'Granate burdeos con champán, sobrio y exclusivo.',
    sidebar: '#2B0B16',
    primario: '#881337',
    acento: '#C59B27',
  },
  {
    valor: 'personalizada',
    etiqueta: 'Personalizada',
    descripcion: 'Tus tres colores: sidebar, primario y acento a tu gusto.',
    sidebar: '#071A2F',
    primario: '#0284C7',
    acento: '#C59B27',
  },
];

export const ESTILOS_DASHBOARD: { valor: EstiloDashboard; etiqueta: string; descripcion: string }[] = [
  {
    valor: 'editorial_cristal',
    etiqueta: 'Editorial Cristal',
    descripcion: 'Tarjetas blancas elevadas con cristal esmerilado y sombras profundas.',
  },
  {
    valor: 'solido_elevado',
    etiqueta: 'Sólido Elevado',
    descripcion: 'Superficies sólidas con bordes marcados y botones del primario.',
  },
  {
    valor: 'compacto_ejecutivo',
    etiqueta: 'Compacto Ejecutivo',
    descripcion: 'Densidad reducida, cabecera sólida y acentos discretos.',
  },
];

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

export const TEMA_DASHBOARD_POR_DEFECTO: TemaDashboard = {
  paleta: 'superyacht_clasico',
  estilo: 'editorial_cristal',
  color_sidebar: '#071A2F',
  color_primario: '#0284C7',
  color_acento: '#C59B27',
};

const PALETAS = PALETAS_DASHBOARD.map((paleta) => paleta.valor);
const ESTILOS = ESTILOS_DASHBOARD.map((estilo) => estilo.valor);

function colorValido(valor: unknown, fallback: string): string {
  return typeof valor === 'string' && COLOR_RE.test(valor.trim()) ? valor.trim() : fallback;
}

/** Defecto de paleta por valor (la personalizada usa los colores de plataforma). */
export function paletaDashboardPorValor(valor: PaletaDashboard): PaletaDashboardDef {
  return PALETAS_DASHBOARD.find((paleta) => paleta.valor === valor) ?? PALETAS_DASHBOARD[0];
}

/**
 * Parsea `captacion_visual.tema_dashboard` (objeto crudo). Cualquier campo
 * ausente o inválido cae al defecto correspondiente: nunca lanza.
 */
export function parsearTemaDashboard(valor: unknown): TemaDashboard {
  if (!valor || typeof valor !== 'object') return { ...TEMA_DASHBOARD_POR_DEFECTO };
  const datos = valor as Record<string, unknown>;
  const paleta = (PALETAS as string[]).includes(String(datos.paleta))
    ? (datos.paleta as PaletaDashboard)
    : TEMA_DASHBOARD_POR_DEFECTO.paleta;
  const defectoPaleta = paletaDashboardPorValor(paleta);

  return {
    paleta,
    estilo: (ESTILOS as string[]).includes(String(datos.estilo))
      ? (datos.estilo as EstiloDashboard)
      : TEMA_DASHBOARD_POR_DEFECTO.estilo,
    color_sidebar: colorValido(datos.color_sidebar, defectoPaleta.sidebar),
    color_primario: colorValido(datos.color_primario, defectoPaleta.primario),
    color_acento: colorValido(datos.color_acento, defectoPaleta.acento),
  };
}

/** Tema guardado en el jsonb de una empresa (crudo o ya parseado). */
export function resolverTemaDashboard(captacionVisual: unknown): TemaDashboard {
  if (!captacionVisual || typeof captacionVisual !== 'object') {
    return { ...TEMA_DASHBOARD_POR_DEFECTO };
  }
  return parsearTemaDashboard((captacionVisual as Record<string, unknown>).tema_dashboard);
}

/**
 * Colores efectivos que se pintan: con paleta predefinida mandan los de la
 * paleta; con `personalizada`, los tres colores guardados por la empresa.
 */
export function coloresEfectivosTema(tema: TemaDashboard): {
  sidebar: string;
  primario: string;
  acento: string;
} {
  if (tema.paleta === 'personalizada') {
    return {
      sidebar: tema.color_sidebar,
      primario: tema.color_primario,
      acento: tema.color_acento,
    };
  }
  const defecto = paletaDashboardPorValor(tema.paleta);
  return { sidebar: defecto.sidebar, primario: defecto.primario, acento: defecto.acento };
}

/** Variables CSS que el layout inyecta en el shell del dashboard (Fase 10). */
export function variablesCssTemaDashboard(tema: TemaDashboard): Record<string, string> {
  const colores = coloresEfectivosTema(tema);
  return {
    '--lux-sidebar': colores.sidebar,
    '--lux-primary': colores.primario,
    '--lux-accent': colores.acento,
    '--lux-tema-estilo': tema.estilo,
  };
}
