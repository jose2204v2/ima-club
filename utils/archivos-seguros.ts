/**
 * Validación de archivos por **Magic Bytes** (Fase 8, hardening de ciberseguridad).
 *
 * El `File.type` que envía el navegador es solo una declaración del cliente:
 * renombrar `malware.exe` a `foto.jpg` basta para engañar a la validación por
 * MIME. Antes de subir nada a Supabase Storage se inspeccionan los **primeros
 * bytes reales** del archivo y se exige que correspondan a un formato permitido:
 *
 *   * JPEG → `FF D8 FF`
 *   * PNG  → `89 50 4E 47 0D 0A 1A 0A`
 *   * WEBP → `RIFF` … `WEBP`
 *   * AVIF → `ftypavif` (o `ftypavis`, AVIF en secuencia)
 *   * PDF  → `%PDF-`
 *   * MP4  → caja ISO-BMFF `ftyp` + marca `mp4*`/`isom`/`iso2`/`avc1`/`M4V*` (Fase 10)
 *   * WEBM → firma EBML `1A 45 DF A3` (contenedor Matroska/WebM)
 *
 * Cualquier otro contenido (ejecutables `MZ`, scripts, ZIP renombrados…) se
 * rechaza. Además se comprueba la coherencia entre el MIME declarado y el real,
 * así un archivo «disfrazado» tampoco pasa.
 *
 * Módulo **puro** (usa `Blob`/`ArrayBuffer`): se ejecuta en el navegador justo
 * antes del `upload()` y podría reutilizarse en una Server Action.
 */

export type TipoArchivoSeguro = 'jpeg' | 'png' | 'webp' | 'avif' | 'pdf' | 'mp4' | 'webm';

export const MIME_POR_TIPO: Record<TipoArchivoSeguro, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  pdf: 'application/pdf',
  mp4: 'video/mp4',
  webm: 'video/webm',
};

export const EXTENSION_POR_TIPO: Record<TipoArchivoSeguro, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  pdf: 'pdf',
  mp4: 'mp4',
  webm: 'webm',
};

/** Tipos admitidos por cada flujo de subida de la app. */
export const TIPOS_IMAGEN: TipoArchivoSeguro[] = ['jpeg', 'png', 'webp', 'avif'];
export const TIPOS_DOCUMENTO: TipoArchivoSeguro[] = ['pdf'];
/** Hero de captación (Fase 10): imagen o video corto MP4/WebM. */
export const TIPOS_HERO: TipoArchivoSeguro[] = ['jpeg', 'png', 'webp', 'avif', 'mp4', 'webm'];
export const TIPOS_VIDEO: TipoArchivoSeguro[] = ['mp4', 'webm'];
export const ES_VIDEO: Record<TipoArchivoSeguro, boolean> = {
  jpeg: false,
  png: false,
  webp: false,
  avif: false,
  pdf: false,
  mp4: true,
  webm: true,
};

/**
 * Límites de media en alta resolución (THE TRIBE Bloque D, migración 0038):
 * imágenes hasta 25 MB y vídeos MP4/WebM hasta 50 MB en el bucket
 * `barcos-media` (límite de bucket: 50 MiB). La foto de perfil (`avatares`,
 * 5 MiB) mantiene su propio límite en su componente.
 */
export const TAMANO_MAXIMO_IMAGEN_BYTES = 25 * 1024 * 1024;
export const TAMANO_MAXIMO_VIDEO_BYTES = 50 * 1024 * 1024;

/** Etiqueta legible para los mensajes de error. */
export const ETIQUETA_TIPO: Record<TipoArchivoSeguro, string> = {
  jpeg: 'JPG',
  png: 'PNG',
  webp: 'WEBP',
  avif: 'AVIF',
  pdf: 'PDF',
  mp4: 'MP4',
  webm: 'WEBM',
};

export type ResultadoArchivo =
  | { ok: true; tipo: TipoArchivoSeguro }
  | { ok: false; error: string };

const ascii = (bytes: Uint8Array, inicio: number, longitud: number): string =>
  String.fromCharCode(...bytes.subarray(inicio, inicio + longitud));

const empiezaPor = (bytes: Uint8Array, firma: number[], desplazamiento = 0): boolean =>
  firma.every((valor, indice) => bytes[desplazamiento + indice] === valor);

/** JPEG: SOI `FF D8` seguido de un marcador `FF`. */
const FIRMA_JPEG = [0xff, 0xd8, 0xff];
/** PNG: firma completa de 8 bytes. */
const FIRMA_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** WEBM/Matroska: firma EBML de 4 bytes. */
const FIRMA_WEBM = [0x1a, 0x45, 0xdf, 0xa3];
/** Marcas `ftyp` de MP4 válidas (no se aceptan otras cajas BMFF). */
const MARCAS_MP4 = new Set([
  'mp41',
  'mp42',
  'isom',
  'iso2',
  'iso5',
  'iso6',
  'avc1',
  'dash',
  'M4V ',
  'M4V',
  'mp4v',
]);

/**
 * Detecta el formato real por contenido leyendo solo la cabecera.
 * Devuelve `null` cuando no es ninguno de los formatos admitidos.
 */
export async function detectarTipoPorContenido(archivo: Blob): Promise<TipoArchivoSeguro | null> {
  // 64 bytes bastan para JPEG, PNG, WEBP, AVIF, PDF, MP4 y WEBM. Solo se lee la
  // cabecera (sin cargar el archivo entero): un vídeo de 50 MB no se vuelca en memoria.
  const cabecera = new Uint8Array(await archivo.slice(0, 64).arrayBuffer());
  if (cabecera.length < 4) return null;

  if (empiezaPor(cabecera, FIRMA_PNG)) return 'png';
  if (empiezaPor(cabecera, FIRMA_JPEG)) return 'jpeg';

  // WEBM/Matroska: firma EBML.
  if (empiezaPor(cabecera, FIRMA_WEBM)) return 'webm';

  // WEBP: contenedor RIFF con la marca WEBP en el offset 8.
  if (ascii(cabecera, 0, 4) === 'RIFF' && ascii(cabecera, 8, 4) === 'WEBP') return 'webp';

  // Caja ISO-BMFF `ftyp`: AVIF (avif/avis) o MP4 (marcas de video conocidas).
  if (ascii(cabecera, 4, 4) === 'ftyp') {
    const marca = ascii(cabecera, 8, 4);
    if (marca === 'avif' || marca === 'avis') return 'avif';
    if (MARCAS_MP4.has(marca)) return 'mp4';
  }

  if (ascii(cabecera, 0, 5) === '%PDF-') return 'pdf';

  return null;
}

/**
 * Valida un archivo antes de subirlo a Storage.
 *
 * @param archivo        Archivo elegido por el usuario.
 * @param tiposPermitidos Formatos admitidos en ese flujo (por defecto, imágenes).
 * @param tamanoMaximo    Límite en bytes (opcional; los buckets ya lo imponen).
 */
export async function validarArchivoSeguro(
  archivo: File,
  opciones: { tiposPermitidos?: TipoArchivoSeguro[]; tamanoMaximo?: number } = {}
): Promise<ResultadoArchivo> {
  const { tiposPermitidos = TIPOS_IMAGEN, tamanoMaximo } = opciones;

  if (!archivo || archivo.size === 0) {
    return { ok: false, error: 'El archivo está vacío.' };
  }
  if (tamanoMaximo !== undefined && archivo.size > tamanoMaximo) {
    return { ok: false, error: 'El archivo supera el tamaño máximo permitido.' };
  }

  const tipoReal = await detectarTipoPorContenido(archivo);

  if (!tipoReal) {
    return {
      ok: false,
      error: `«${archivo.name}» no es un archivo válido (${tiposPermitidos
        .map((tipo) => ETIQUETA_TIPO[tipo])
        .join(', ')}).`,
    };
  }

  if (!tiposPermitidos.includes(tipoReal)) {
    return {
      ok: false,
      error: `«${archivo.name}» es un ${ETIQUETA_TIPO[tipoReal]} y aquí solo se admiten ${tiposPermitidos
        .map((tipo) => ETIQUETA_TIPO[tipo])
        .join(', ')}.`,
    };
  }

  // MIME declarado frente a contenido real: si no coinciden, el archivo viene
  // disfrazado (renombrado a mano o manipulado) y se rechaza.
  const mimeDeclarado = (archivo.type ?? '').toLowerCase();
  const mimeReal = MIME_POR_TIPO[tipoReal];
  if (mimeDeclarado !== '' && mimeDeclarado !== mimeReal) {
    return {
      ok: false,
      error: `«${archivo.name}» declara un tipo que no corresponde a su contenido real.`,
    };
  }

  return { ok: true, tipo: tipoReal };
}

/** Extensión canónica del contenido real (para construir la ruta del bucket). */
export function extensionSegura(tipo: TipoArchivoSeguro): string {
  return EXTENSION_POR_TIPO[tipo];
}
