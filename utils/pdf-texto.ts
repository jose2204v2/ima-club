/**
 * Extractor de texto de PDF **sin dependencias externas** (solo Node, `node:zlib`).
 *
 * Se usa desde `POST /api/reservas/extraer-pdf` para volcar un libro de reservas
 * (PDF de Word/Excel/Chrome) a texto plano y pasárselo a `parsearTextoReservas`.
 * No es un lector de PDF completo: cubre lo que produce un PDF de oficina moderno:
 *
 * - objetos `N 0 obj … endobj` con stream opcional;
 * - streams sin filtro o `FlateDecode` (el resto —imágenes, cifrado— se ignora);
 * - una línea de texto aproximada por fila visual, guiándose por las
 *   coordenadas de `Td`/`TD`/`Tm`;
 * - fuentes con `ToUnicode` (`beginbfchar`/`beginbfrange`) para PDFs con
 *   subconjuntos CID (`Identity-H`), que son la mayoría de los generados por
 *   Chrome o Word;
 * - cadenas literales `( … )` con escapes y cadenas hex `< … >`.
 *
 * Si el documento es un escaneo (sin capa de texto), está cifrado o el texto
 * extraído no es legible, devuelve `{ valida: false, texto: '' }` y la pantalla
 * ofrece pegar las reservas a mano. Este módulo es **solo servidor**: importa
 * `node:zlib`, así que no debe importarse desde componentes de cliente.
 */

import { inflateRawSync, inflateSync } from 'node:zlib';

export type ResultadoExtraccionPdf = {
  /** Texto plano, una línea aproximada por fila visual del PDF. */
  texto: string;
  /** `true` cuando el texto tiene pinta de legible y se puede previsualizar. */
  valida: boolean;
  /** Aviso para el admin cuando no se ha podido extraer texto. */
  aviso: string | null;
};

const MAX_TEXTO_EXTRAIDO = 400_000;
const MIN_CARACTERES_UTILES = 20;
const MAX_PROPORCION_BASURA = 0.25;

/** Mapa `código → texto` de una fuente CID (`ToUnicode`). */
type MapaFuente = {
  mapa: Map<number, string>;
  bytesPorCodigo: 1 | 2;
};

type ObjetoPdf = {
  numero: number;
  dic: string;
  streamInicio: number | null;
  streamFin: number | null;
};

const RE_FILTRO =
  /\/(FlateDecode|ASCIIHexDecode|ASCII85Decode|LZWDecode|RunLengthDecode|DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode|Crypt)\b/g;

function filtrosDeDic(dic: string): string[] {
  return [...dic.matchAll(RE_FILTRO)].map((hallado) => hallado[1]);
}

function esEspacioPdf(caracter: string): boolean {
  return (
    caracter === ' ' ||
    caracter === '\n' ||
    caracter === '\r' ||
    caracter === '\t' ||
    caracter === '\f' ||
    caracter === '\0'
  );
}

function esDelimitadorPdf(caracter: string): boolean {
  return (
    esEspacioPdf(caracter) ||
    caracter === '(' ||
    caracter === ')' ||
    caracter === '<' ||
    caracter === '>' ||
    caracter === '[' ||
    caracter === ']' ||
    caracter === '{' ||
    caracter === '}' ||
    caracter === '/' ||
    caracter === '%'
  );
}

/** Localiza los objetos `N 0 obj … endobj` del archivo (en crudo, latin1). */
function leerObjetos(latin1: string): Map<number, ObjetoPdf> {
  const objetos = new Map<number, ObjetoPdf>();
  const patron = /(\d+)\s+\d+\s+obj\b/g;
  let hallado: RegExpExecArray | null;
  while ((hallado = patron.exec(latin1)) !== null) {
    const inicio = hallado.index + hallado[0].length;
    const fin = latin1.indexOf('endobj', inicio);
    if (fin < 0) break;
    const cuerpo = latin1.slice(inicio, fin);
    const posStream = cuerpo.search(/\bstream(?:\r\n|\n|\r)/);
    let dic = cuerpo;
    let streamInicio: number | null = null;
    let streamFin: number | null = null;
    if (posStream >= 0) {
      dic = cuerpo.slice(0, posStream);
      const tras = cuerpo.slice(posStream + 'stream'.length);
      const salto = /^(?:\r\n|\n|\r)/.exec(tras);
      streamInicio = inicio + posStream + 'stream'.length + (salto ? salto[0].length : 0);
      const posFin = latin1.indexOf('endstream', streamInicio);
      streamFin = posFin >= 0 ? Math.min(posFin, fin) : fin;
      if (streamFin < streamInicio) streamFin = streamInicio;
    }
    const numero = Number(hallado[1]);
    objetos.set(numero, { numero, dic, streamInicio, streamFin });
    patron.lastIndex = fin;
  }
  return objetos;
}

/** Descomprime un stream: sin filtro o `FlateDecode` (incluso sin cabecera zlib). */
function decodificarStream(bytes: Buffer, filtros: string[]): Buffer | null {
  if (bytes.length === 0) return null;
  if (filtros.length === 0) return bytes;
  if (filtros.length === 1 && filtros[0] === 'FlateDecode') {
    try {
      return inflateSync(bytes);
    } catch {
      try {
        return inflateRawSync(bytes);
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Streams decodificados del documento, indexados por número de objeto. */
function leerStreams(pdf: Buffer, objetos: Map<number, ObjetoPdf>): Map<number, string> {
  const streams = new Map<number, string>();
  for (const objeto of objetos.values()) {
    if (objeto.streamInicio === null || objeto.streamFin === null) continue;
    const filtros = filtrosDeDic(objeto.dic);
    if (filtros.some((filtro) => filtro !== 'FlateDecode')) continue;
    let fin = objeto.streamFin;
    const longitudIndirecta = /\/Length\s+\d+\s+\d+\s+R/.test(objeto.dic);
    const declarada = longitudIndirecta ? null : /\/Length\s+(\d+)/.exec(objeto.dic);
    if (declarada) {
      const candidato = objeto.streamInicio + Number(declarada[1]);
      if (candidato > objeto.streamInicio && candidato <= objeto.streamFin) fin = candidato;
    }
    const bytes = pdf.subarray(objeto.streamInicio, fin);
    const decodificado = decodificarStream(bytes, filtros);
    if (!decodificado) continue;
    streams.set(objeto.numero, decodificado.toString('latin1'));
  }
  return streams;
}

/** `<00410042>` → `"AB"` (destino de un CMap: UTF-16BE, se admiten 2 dígitos). */
function hexAUnicode(hex: string): string {
  let limpio = hex.replace(/[^0-9a-fA-F]/g, '');
  if (limpio === '') return '';
  if (limpio.length % 4 !== 0) limpio = limpio.padStart(Math.ceil(limpio.length / 4) * 4, '0');
  let salida = '';
  for (let i = 0; i < limpio.length; i += 4) {
    salida += String.fromCharCode(parseInt(limpio.slice(i, i + 4), 16));
  }
  return salida;
}

/** `<48656c6c6f>` → `"Hello"` (bytes crudos de una cadena hex de contenido). */
function hexABytes(hex: string): string {
  const limpio = hex.replace(/[^0-9a-fA-F]/g, '');
  const par = limpio.length % 2 === 0 ? limpio : `${limpio}0`;
  let salida = '';
  for (let i = 0; i < par.length; i += 2) {
    salida += String.fromCharCode(parseInt(par.slice(i, i + 2), 16));
  }
  return salida;
}

/** Interpreta el `ToUnicode` de una fuente CID. */
function parsearCMap(texto: string): MapaFuente {
  const mapa = new Map<number, string>();
  let bytesPorCodigo: 1 | 2 = 1;
  const espacio = /begincodespacerange\s*<([0-9a-fA-F]+)>/.exec(texto);
  if (espacio && espacio[1].length >= 4) bytesPorCodigo = 2;

  for (const bloque of texto.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const par of bloque[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) {
      mapa.set(parseInt(par[1], 16), hexAUnicode(par[2]));
    }
  }

  for (const bloque of texto.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const filas = bloque[1].matchAll(
      /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(?:<([0-9a-fA-F]+)>|\[([^\]]*)\])/g,
    );
    for (const fila of filas) {
      const desde = parseInt(fila[1], 16);
      const hasta = parseInt(fila[2], 16);
      if (!Number.isFinite(desde) || !Number.isFinite(hasta) || hasta < desde) continue;
      const tope = Math.min(hasta, desde + 4095);
      if (fila[3] !== undefined) {
        const base = parseInt(fila[3], 16);
        for (let codigo = desde; codigo <= tope; codigo++) {
          mapa.set(codigo, String.fromCharCode(base + (codigo - desde)));
        }
      } else if (fila[4] !== undefined) {
        const destinos = [...fila[4].matchAll(/<([0-9a-fA-F]+)>/g)].map((m) => m[1]);
        destinos.forEach((hex, indice) => {
          if (desde + indice <= tope) mapa.set(desde + indice, hexAUnicode(hex));
        });
      }
    }
  }

  return { mapa, bytesPorCodigo };
}

type ElementoArreglo =
  | { tipo: 'cadena'; bytes: string }
  | { tipo: 'numero'; valor: number };

type EventoContenido =
  | { tipo: 'cadena'; bytes: string }
  | { tipo: 'numero'; valor: number }
  | { tipo: 'nombre'; nombre: string }
  | { tipo: 'arreglo'; elementos: ElementoArreglo[] }
  | { tipo: 'op'; op: string };

/** Lee una cadena literal `( … )` con paréntesis anidados y escapes. */
function leerCadenaLiteral(texto: string, inicio: number): [string, number] {
  let i = inicio + 1;
  let profundidad = 1;
  let salida = '';
  while (i < texto.length) {
    const caracter = texto[i];
    if (caracter === '\\') {
      const siguiente = texto[i + 1];
      i += 2;
      if (siguiente === 'n') salida += '\n';
      else if (siguiente === 'r') salida += '\r';
      else if (siguiente === 't') salida += '\t';
      else if (siguiente === 'b') salida += '\b';
      else if (siguiente === 'f') salida += '\f';
      else if (siguiente === '\r') {
        /* continuación de línea CRLF */
        if (texto[i] === '\n') i++;
      } else if (siguiente === '\n') {
        /* continuación de línea */
      } else if (siguiente !== undefined && /[0-7]/.test(siguiente)) {
        let octal = siguiente;
        for (let k = 0; k < 2 && /[0-7]/.test(texto[i] ?? ''); k++) {
          octal += texto[i];
          i++;
        }
        salida += String.fromCharCode(parseInt(octal, 8) & 0xff);
      } else if (siguiente !== undefined) {
        salida += siguiente;
      }
      continue;
    }
    if (caracter === '(') {
      profundidad++;
      salida += caracter;
      i++;
      continue;
    }
    if (caracter === ')') {
      profundidad--;
      i++;
      if (profundidad === 0) break;
      salida += caracter;
      continue;
    }
    salida += caracter;
    i++;
  }
  return [salida, i];
}

/** Trocea un content stream en eventos (cadenas, números, nombres, arreglos, operadores). */
function analizarContenido(contenido: string): EventoContenido[] {
  const eventos: EventoContenido[] = [];
  const n = contenido.length;
  let i = 0;
  while (i < n) {
    const caracter = contenido[i];
    if (esEspacioPdf(caracter)) {
      i++;
      continue;
    }
    if (caracter === '%') {
      while (i < n && contenido[i] !== '\n' && contenido[i] !== '\r') i++;
      continue;
    }
    if (caracter === '(') {
      const [bytes, siguiente] = leerCadenaLiteral(contenido, i);
      eventos.push({ tipo: 'cadena', bytes });
      i = siguiente;
      continue;
    }
    if (caracter === '<') {
      if (contenido[i + 1] === '<') {
        i += 2;
        continue;
      }
      const fin = contenido.indexOf('>', i);
      if (fin < 0) break;
      eventos.push({ tipo: 'cadena', bytes: hexABytes(contenido.slice(i + 1, fin)) });
      i = fin + 1;
      continue;
    }
    if (caracter === '>' && contenido[i + 1] === '>') {
      i += 2;
      continue;
    }
    if (caracter === '[') {
      const elementos: ElementoArreglo[] = [];
      i++;
      while (i < n && contenido[i] !== ']') {
        const actual = contenido[i];
        if (esEspacioPdf(actual)) {
          i++;
          continue;
        }
        if (actual === '(') {
          const [bytes, siguiente] = leerCadenaLiteral(contenido, i);
          elementos.push({ tipo: 'cadena', bytes });
          i = siguiente;
          continue;
        }
        if (actual === '<') {
          const fin = contenido.indexOf('>', i);
          if (fin < 0) {
            i = n;
            break;
          }
          elementos.push({ tipo: 'cadena', bytes: hexABytes(contenido.slice(i + 1, fin)) });
          i = fin + 1;
          continue;
        }
        let j = i;
        while (j < n && !esDelimitadorPdf(contenido[j])) j++;
        const palabra = contenido.slice(i, j);
        i = j === i ? i + 1 : j;
        const valor = Number(palabra);
        if (palabra !== '' && Number.isFinite(valor)) elementos.push({ tipo: 'numero', valor });
      }
      if (i < n && contenido[i] === ']') i++;
      eventos.push({ tipo: 'arreglo', elementos });
      continue;
    }
    if (caracter === '/') {
      let j = i + 1;
      while (j < n && !esDelimitadorPdf(contenido[j])) j++;
      eventos.push({ tipo: 'nombre', nombre: contenido.slice(i + 1, j) });
      i = j;
      continue;
    }
    if (caracter === ')' || caracter === '>' || caracter === ']' || caracter === '{' || caracter === '}') {
      i++;
      continue;
    }
    let j = i;
    while (j < n && !esDelimitadorPdf(contenido[j])) j++;
    const palabra = contenido.slice(i, j);
    i = j === i ? i + 1 : j;
    if (palabra === '') continue;
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(palabra)) {
      eventos.push({ tipo: 'numero', valor: Number(palabra) });
    } else {
      eventos.push({ tipo: 'op', op: palabra });
    }
  }
  return eventos;
}

/** Convierte los bytes de una cadena PDF a texto con la fuente activa si la hay. */
function decodificarBytes(bytes: string, fuente: MapaFuente | null): string {
  if (fuente) {
    let salida = '';
    if (fuente.bytesPorCodigo === 2) {
      for (let i = 0; i + 1 < bytes.length; i += 2) {
        const codigo = (bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1);
        salida += fuente.mapa.get(codigo) ?? '';
      }
    } else {
      for (let i = 0; i < bytes.length; i++) {
        salida += fuente.mapa.get(bytes.charCodeAt(i)) ?? '';
      }
    }
    return salida;
  }
  if (bytes.startsWith('\xfe\xff')) {
    let salida = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      salida += String.fromCharCode((bytes.charCodeAt(i) << 8) | bytes.charCodeAt(i + 1));
    }
    return salida;
  }
  return bytes.replace(/\0/g, '');
}

/**
 * Extrae el texto de un content stream. Las coordenadas de `Td`/`TD`/`Tm`
 * deciden si el siguiente trozo va en la misma línea (con espacio) o en una
 * línea nueva, de modo que cada fila visual del PDF queda como una línea.
 */
function textoDeContenido(contenido: string, fuentes: Map<string, MapaFuente>): string {
  const eventos = analizarContenido(contenido);
  const salida: string[] = [];
  let fuente: MapaFuente | null = null;
  let lineaX = 0;
  let lineaY = 0;
  let ultimaY: number | null = null;
  let ultimaX = 0;
  let pendientes: string[] = [];
  let ultimoArreglo: ElementoArreglo[] = [];
  let ultimoNombre = '';
  let ultimosNumeros: number[] = [];

  const emitir = (texto: string) => {
    if (texto !== '') salida.push(texto);
  };

  const colocar = (nx: number, ny: number) => {
    if (ultimaY === null) {
      ultimaY = ny;
      ultimaX = nx;
      return;
    }
    if (Math.abs(ny - ultimaY) > 1.5) {
      salida.push('\n');
      ultimaY = ny;
      ultimaX = nx;
      return;
    }
    if (nx - ultimaX > 0.8) salida.push(' ');
    ultimaX = nx;
  };

  for (const evento of eventos) {
    if (evento.tipo === 'cadena') {
      pendientes.push(evento.bytes);
      continue;
    }
    if (evento.tipo === 'arreglo') {
      ultimoArreglo = evento.elementos;
      continue;
    }
    if (evento.tipo === 'nombre') {
      ultimoNombre = evento.nombre;
      continue;
    }
    if (evento.tipo === 'numero') {
      ultimosNumeros.push(evento.valor);
      continue;
    }

    const op = evento.op;
    if (op === 'Tf') {
      fuente = fuentes.get(ultimoNombre) ?? null;
    } else if (op === 'Tj') {
      if (pendientes.length > 0) emitir(decodificarBytes(pendientes[pendientes.length - 1], fuente));
    } else if (op === 'TJ') {
      let texto = '';
      for (const elemento of ultimoArreglo) {
        if (elemento.tipo === 'cadena') texto += decodificarBytes(elemento.bytes, fuente);
        else if (elemento.valor <= -100) texto += ' ';
      }
      emitir(texto);
    } else if (op === "'" || op === '"') {
      salida.push('\n');
      ultimaY = null;
      if (pendientes.length > 0) emitir(decodificarBytes(pendientes[pendientes.length - 1], fuente));
    } else if (op === 'Td' || op === 'TD') {
      const tx = ultimosNumeros[ultimosNumeros.length - 2] ?? 0;
      const ty = ultimosNumeros[ultimosNumeros.length - 1] ?? 0;
      lineaX += tx;
      lineaY += ty;
      colocar(lineaX, lineaY);
    } else if (op === 'Tm') {
      lineaX = ultimosNumeros[ultimosNumeros.length - 2] ?? 0;
      lineaY = ultimosNumeros[ultimosNumeros.length - 1] ?? 0;
      colocar(lineaX, lineaY);
    } else if (op === 'T*') {
      salida.push('\n');
      ultimaY = null;
    }

    pendientes = [];
    ultimoArreglo = [];
    ultimoNombre = '';
    ultimosNumeros = [];
  }

  return salida.join('');
}

/** Normaliza espacios, elimina líneas vacías y acota el tamaño. */
function limpiarTexto(crudo: string): string {
  return crudo
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((linea) => linea.replace(/[ \t\f\v]+/g, ' ').trim())
    .filter((linea) => linea !== '')
    .join('\n')
    .slice(0, MAX_TEXTO_EXTRAIDO);
}

/** ¿El texto extraído parece legible (mayoría de caracteres imprimibles)? */
function esTextoUtil(texto: string): boolean {
  if (texto.length < MIN_CARACTERES_UTILES) return false;
  let basura = 0;
  for (const caracter of texto) {
    if (caracter === '\n') continue;
    const codigo = caracter.codePointAt(0) ?? 0;
    const imprimible = codigo >= 0x20 && codigo <= 0x7e;
    const latin = codigo >= 0xa0 && codigo <= 0x24f;
    const simbolos = codigo >= 0x2010 && codigo <= 0x20ac;
    if (!imprimible && !latin && !simbolos) basura++;
  }
  return basura / texto.length <= MAX_PROPORCION_BASURA;
}

/**
 * Extrae el texto plano de un PDF. Nunca lanza: si no puede, devuelve
 * `valida: false` con un aviso listo para mostrar al admin.
 */
export function extraerTextoPdf(pdf: Buffer): ResultadoExtraccionPdf {
  const avisoGenerico =
    'No se ha podido leer el texto del PDF. Copia las reservas y pégalas en el cuadro de texto.';
  try {
    const latin1 = pdf.toString('latin1');
    if (!latin1.slice(0, 1024).includes('%PDF')) {
      return { texto: '', valida: false, aviso: 'El archivo no parece un PDF válido.' };
    }
    if (/\/Encrypt\s+\d+\s+\d+\s+R/.test(latin1)) {
      return {
        texto: '',
        valida: false,
        aviso:
          'El PDF está protegido con contraseña. Ábrelo, quítale la protección y vuelve a subirlo, o pega las reservas a mano.',
      };
    }

    const objetos = leerObjetos(latin1);
    const streams = leerStreams(pdf, objetos);

    const cmapPorObjeto = new Map<number, MapaFuente>();
    for (const objeto of objetos.values()) {
      const referencia = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(objeto.dic);
      if (!referencia) continue;
      const contenido = streams.get(Number(referencia[1]));
      if (contenido && contenido.includes('begincmap')) {
        cmapPorObjeto.set(objeto.numero, parsearCMap(contenido));
      }
    }

    const fuentesPorNombre = new Map<string, MapaFuente>();
    for (const objeto of objetos.values()) {
      for (const bloque of objeto.dic.matchAll(/\/Font\s*<<([\s\S]*?)>>/g)) {
        for (const par of bloque[1].matchAll(/\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R/g)) {
          const cmap = cmapPorObjeto.get(Number(par[2]));
          if (cmap) fuentesPorNombre.set(par[1], cmap);
        }
      }
    }

    const partes: string[] = [];
    for (const contenido of streams.values()) {
      if (!/\bBT\b/.test(contenido)) continue;
      const texto = textoDeContenido(contenido, fuentesPorNombre);
      if (texto.trim() !== '') partes.push(texto);
    }

    const texto = limpiarTexto(partes.join('\n'));
    if (!esTextoUtil(texto)) {
      return {
        texto: '',
        valida: false,
        aviso:
          'El PDF no tiene una capa de texto legible (puede ser un escaneo). Copia las reservas y pégalas en el cuadro de texto.',
      };
    }
    return { texto, valida: true, aviso: null };
  } catch {
    return { texto: '', valida: false, aviso: avisoGenerico };
  }
}
