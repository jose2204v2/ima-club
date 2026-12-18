/**
 * Importador de reservas históricas (migración `0051`).
 *
 * Utilidades **puras** (se ejecutan igual en servidor y en el navegador) para
 * convertir el texto de un libro de reservas —extraído de un PDF o pegado a
 * mano— en filas editables antes de importarlas. No hay dependencias de red ni
 * de Node: el extractor de PDF vive aparte (`utils/pdf-texto.ts`).
 *
 * El parseo es heurístico por línea (una reserva = una línea con fecha). El
 * admin siempre revisa y corrige en la tabla del importador; los avisos
 * (`avisos`) señalan lo que conviene mirar.
 */

export type EstadoImportado = 'completada' | 'pagada' | 'cancelada';

/** Estados que acepta el importador (una histórica nunca queda `pendiente_pago`). */
export const ESTADOS_IMPORTADOS: readonly EstadoImportado[] = [
  'completada',
  'pagada',
  'cancelada',
];

export type BarcoImportable = { id: string; nombre: string };

/** Fila en edición dentro del revisor del importador (texto de formulario). */
export type FilaImportada = {
  id: string;
  /** `YYYY-MM-DD`. */
  fecha: string;
  barcoId: string | null;
  /** Nombre de barco detectado en el texto (para avisar si no cruza con la flota). */
  barcoTexto: string;
  claveFranja: string;
  clienteNombre: string;
  clienteApellidos: string;
  clienteEmail: string;
  clienteTelefono: string;
  total: string;
  estado: EstadoImportado;
  notas: string;
  /** Línea cruda del libro original: se guarda en `reservas.notas_migracion`. */
  lineaOriginal: string;
  avisos: string[];
};

/** Años del histórico que se importa desde PDF (2023-2026). */
export const ANIO_HISTORICO_DESDE = 2023;
export const ANIO_HISTORICO_HASTA = 2026;

/** Minúsculas, sin acentos y con espacios colapsados. */
export function normalizarTexto(valor: string): string {
  return valor
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const MESES: Record<string, number> = {
  ene: 1, enero: 1, jan: 1, january: 1,
  feb: 2, febrero: 2, february: 2,
  mar: 3, marzo: 3, march: 3,
  abr: 4, abril: 4, apr: 4, april: 4,
  may: 5, mayo: 5,
  jun: 6, junio: 6, june: 6,
  jul: 7, julio: 7, july: 7,
  ago: 8, agosto: 8, aug: 8, august: 8,
  sep: 9, sept: 9, septiembre: 9, september: 9,
  oct: 10, octubre: 10, october: 10,
  nov: 11, noviembre: 11, november: 11,
  dic: 12, diciembre: 12, dec: 12, december: 12,
};

/** Valida una fecha de calendario real y la devuelve como `YYYY-MM-DD`. */
function fechaValida(anio: number, mes: number, dia: number): string | null {
  if (!Number.isInteger(anio) || !Number.isInteger(mes) || !Number.isInteger(dia)) return null;
  if (anio < 2000 || anio > 2100 || mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  const fecha = new Date(Date.UTC(anio, mes - 1, dia));
  if (
    fecha.getUTCFullYear() !== anio ||
    fecha.getUTCMonth() !== mes - 1 ||
    fecha.getUTCDate() !== dia
  ) {
    return null;
  }
  return `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
}

/** Convierte `12/07/2024`, `2024-07-12`, `12 jul 2024`… en `YYYY-MM-DD`. */
export function normalizarFecha(texto: string): string | null {
  const limpio = normalizarTexto(texto);

  const iso = /\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(limpio);
  if (iso) return fechaValida(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  const dmy = /\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})\b/.exec(limpio);
  if (dmy) {
    const anio = Number(dmy[3]);
    return fechaValida(anio < 100 ? 2000 + anio : anio, Number(dmy[2]), Number(dmy[1]));
  }

  const textoMes = /\b(\d{1,2})\s*(?:de\s+)?([a-z]{3,10})\.?\s*(?:de\s+|,?\s*)(\d{4})\b/.exec(limpio);
  if (textoMes) {
    const mes = MESES[textoMes[2]];
    if (mes) return fechaValida(Number(textoMes[3]), mes, Number(textoMes[1]));
  }

  return null;
}

/** Corta un tramo de texto y devuelve el resto con los espacios normalizados. */
function quitar(texto: string, desde: number, longitud: number): string {
  return `${texto.slice(0, desde)} ${texto.slice(desde + longitud)}`
    .replace(/\s+/g, ' ')
    .trim();
}

const RE_FECHA_ISO = /\b\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\b/;
const RE_FECHA_DMY = /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{2,4}\b/;
const RE_FECHA_TEXTO = /\b\d{1,2}\s*(?:de\s+)?[a-zA-Z]{3,10}\.?\s*(?:de\s+|,?\s*)\d{4}\b/;

/** Localiza la fecha de la línea y devuelve también la línea sin esa fecha. */
export function extraerFechaDeLinea(linea: string): { fecha: string | null; resto: string } {
  for (const patron of [RE_FECHA_ISO, RE_FECHA_DMY, RE_FECHA_TEXTO]) {
    const hallado = patron.exec(linea);
    if (!hallado) continue;
    const fecha = normalizarFecha(hallado[0]);
    if (!fecha) continue;
    return { fecha, resto: quitar(linea, hallado.index, hallado[0].length) };
  }
  return { fecha: null, resto: linea };
}

/**
 * Importe en formato español (`1.250,50 €`), inglés (`1,250.50`) o plano
 * (`1250`). Devuelve `null` si no hay número.
 */
export function parsearImporte(crudo: string): number | null {
  const limpio = crudo.replace(/[^\d.,-]/g, '').trim();
  if (limpio === '') return null;
  let numero = limpio;
  const ultimaComa = numero.lastIndexOf(',');
  const ultimoPunto = numero.lastIndexOf('.');
  if (ultimaComa >= 0 && ultimoPunto >= 0) {
    numero =
      ultimaComa > ultimoPunto
        ? numero.replace(/\./g, '').replace(',', '.')
        : numero.replace(/,/g, '');
  } else if (ultimaComa >= 0) {
    numero = numero.length - ultimaComa - 1 === 3 ? numero.replace(/,/g, '') : numero.replace(/,/g, '.');
  } else if (ultimoPunto >= 0) {
    numero = numero.length - ultimoPunto - 1 === 3 ? numero.replace(/\./g, '') : numero;
  }
  const valor = Number(numero);
  if (!Number.isFinite(valor)) return null;
  return Math.round(valor * 100) / 100;
}

const RE_NUMERO = /\d{1,3}(?:[.\s]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g;

/**
 * Elige el importe de la línea: primero el número junto a `€`/`eur`, después
 * el que lleve céntimos y, si no, el último número razonable (≥ 50).
 */
export function extraerImporteDeLinea(linea: string): { total: string; resto: string } {
  const candidatos: Array<{
    crudo: string;
    indice: number;
    conMoneda: boolean;
    conDecimales: boolean;
    valor: number;
  }> = [];

  for (const hallado of linea.matchAll(RE_NUMERO)) {
    const crudo = hallado[0];
    const indice = hallado.index ?? 0;
    const valor = parsearImporte(crudo);
    if (valor === null) continue;
    const antes = linea.slice(Math.max(0, indice - 2), indice).toLowerCase();
    const despues = linea.slice(indice + crudo.length, indice + crudo.length + 5).toLowerCase();
    candidatos.push({
      crudo,
      indice,
      valor,
      conMoneda: antes.includes('€') || despues.includes('€') || despues.includes('eur'),
      conDecimales: /[.,]\d{1,2}$/.test(crudo),
    });
  }

  if (candidatos.length === 0) return { total: '', resto: linea };

  const alReves = [...candidatos].reverse();
  const elegido =
    alReves.find((candidato) => candidato.conMoneda) ??
    alReves.find((candidato) => candidato.conDecimales) ??
    alReves.find((candidato) => candidato.valor >= 50) ??
    candidatos[candidatos.length - 1];

  return { total: String(elegido.valor), resto: quitar(linea, elegido.indice, elegido.crudo.length) };
}

const RE_EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** Primer email de la línea (si lo hay), quitado del resto. */
export function extraerEmail(texto: string): { email: string; resto: string } {
  const hallado = RE_EMAIL.exec(texto);
  if (!hallado) return { email: '', resto: texto };
  return { email: hallado[0], resto: quitar(texto, hallado.index, hallado[0].length) };
}

const RE_TELEFONO = /\+?\d[\d\s().-]{6,}\d/g;

/**
 * Primer teléfono de la línea (7-15 dígitos). Se ejecuta **después** de sacar
 * fecha e importe para no confundir céntimos con un número de teléfono.
 */
export function extraerTelefono(texto: string): { telefono: string; resto: string } {
  for (const hallado of texto.matchAll(RE_TELEFONO)) {
    const crudo = hallado[0];
    const digitos = crudo.replace(/\D/g, '');
    if (digitos.length < 7 || digitos.length > 15) continue;
    return { telefono: crudo.trim(), resto: quitar(texto, hallado.index ?? 0, crudo.length) };
  }
  return { telefono: '', resto: texto };
}

function tokensNormalizados(texto: string): string[] {
  return normalizarTexto(texto).split(' ').filter(Boolean);
}

/** ¿Aparece la frase `objetivo` (normalizada) como secuencia de palabras? */
function contienePorNormalizacion(texto: string, objetivo: string): boolean {
  const aguja = tokensNormalizados(objetivo);
  if (aguja.length === 0) return false;
  const tokens = tokensNormalizados(texto);
  for (let i = 0; i + aguja.length <= tokens.length; i += 1) {
    if (aguja.every((palabra, desplazamiento) => tokens[i + desplazamiento] === palabra)) {
      return true;
    }
  }
  return false;
}

/** Quita del texto la secuencia de palabras que coincide (sin mirar acentos). */
function quitarPorNormalizacion(texto: string, objetivo: string): string {
  const aguja = tokensNormalizados(objetivo);
  if (aguja.length === 0) return texto;
  const tokens = texto.split(' ');
  const salida: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const bloque = tokens
      .slice(i, i + aguja.length)
      .map((token) => normalizarTexto(token).replace(/[^a-z0-9]/g, ''))
      .join(' ');
    if (i + aguja.length <= tokens.length && bloque === aguja.join(' ')) {
      i += aguja.length;
      continue;
    }
    salida.push(tokens[i]);
    i += 1;
  }
  return salida.join(' ').replace(/\s+/g, ' ').trim();
}

/** Barco de la flota cuyo nombre aparece en el texto (gana el nombre más largo). */
export function detectarBarco(texto: string, barcos: BarcoImportable[]): BarcoImportable | null {
  let mejor: BarcoImportable | null = null;
  let mejorLargo = 0;
  for (const barco of barcos) {
    const objetivo = normalizarTexto(barco.nombre);
    if (objetivo.length < 3) continue;
    if (objetivo.length > mejorLargo && contienePorNormalizacion(texto, objetivo)) {
      mejor = barco;
      mejorLargo = objetivo.length;
    }
  }
  return mejor;
}

const RE_RANGO_HORAS =
  /\b(\d{1,2})(?::(\d{2}))?\s*h?\s*(?:-|–|—|\ba\b|\bto\b)\s*(\d{1,2})(?::(\d{2}))?\s*h?\b/i;

const FRANJAS_POR_PALABRA: Array<{ patron: RegExp; clave: string }> = [
  { patron: /\b(?:full\s*day|dia\s+completo|jornada\s+completa)\b/, clave: 'Full Day' },
  { patron: /\b(?:sunset|atardecer|puesta\s+de\s+sol)\b/, clave: 'Sunset' },
  { patron: /\b(?:morning|manana)\b/, clave: 'Mañana' },
  { patron: /\b(?:afternoon|tarde)\b/, clave: 'Tarde' },
  { patron: /\b(?:night|noche)\b/, clave: 'Noche' },
];

/**
 * Franja de la línea: rango horario (`10:00-17:00`) o palabra clave
 * (`Full Day`, `Morning`, `Tarde`…). Devuelve clave vacía si no encuentra nada
 * (la fila queda marcada para revisar en el importador).
 */
export function detectarFranja(texto: string): { clave: string; resto: string } {
  const normalizado = normalizarTexto(texto);

  const rango = RE_RANGO_HORAS.exec(normalizado);
  if (rango) {
    const horaInicio = Number(rango[1]);
    const horaFin = Number(rango[3]);
    if (horaInicio >= 5 && horaInicio <= 23 && horaFin >= 6 && horaFin <= 24 && horaFin > horaInicio) {
      const minutosInicio = rango[2] ?? '00';
      const minutosFin = rango[4] ?? '00';
      const clave = `${String(horaInicio).padStart(2, '0')}:${minutosInicio}-${String(horaFin).padStart(2, '0')}:${minutosFin}`;
      const original = RE_RANGO_HORAS.exec(texto);
      return original
        ? { clave, resto: quitar(texto, original.index, original[0].length) }
        : { clave, resto: texto };
    }
  }

  for (const { patron, clave } of FRANJAS_POR_PALABRA) {
    const hallado = patron.exec(normalizado);
    if (!hallado) continue;
    return { clave, resto: quitarPorNormalizacion(texto, hallado[0]) };
  }

  return { clave: '', resto: texto };
}

/** Estado de la reserva importada según palabras clave de la línea. */
export function detectarEstado(texto: string): EstadoImportado {
  const normalizado = normalizarTexto(texto);
  if (/\bcancel/.test(normalizado)) return 'cancelada';
  if (/\b(?:pagad|paid|cobrad)/.test(normalizado)) return 'pagada';
  return 'completada';
}

/** Palabras de cabecera/estado que no forman parte del nombre del cliente. */
const PALABRAS_RUIDO = new Set([
  'reserva', 'reservas', 'cliente', 'clientes', 'barco', 'barcos', 'fecha', 'importe',
  'total', 'precio', 'estado', 'pagado', 'pagada', 'pendiente', 'cancelada', 'cancelado',
  'confirmada', 'confirmado', 'completada', 'completado', 'reservada', 'reservado',
  'paid', 'cancelled', 'canceled', 'booked', 'ref', 'referencia', 'eur', 'euro', 'euros',
  'dia', 'completo', 'full', 'morning', 'afternoon', 'evening', 'tarde', 'manana',
  'noche', 'sunset', 'atardecer', 'am', 'pm', 'iva', 'neto', 'base',
]);

let secuenciaFila = 0;

/** Identificador local para editar/eliminar la fila en el revisor. */
export function nuevoIdFila(): string {
  secuenciaFila += 1;
  return `fila-${Date.now().toString(36)}-${secuenciaFila}`;
}

/** Fila en blanco para añadir una reserva a mano dentro del importador. */
export function nuevaFilaVacia(barcoId: string | null = null): FilaImportada {
  return {
    id: nuevoIdFila(),
    fecha: '',
    barcoId,
    barcoTexto: '',
    claveFranja: 'Full Day',
    clienteNombre: '',
    clienteApellidos: '',
    clienteEmail: '',
    clienteTelefono: '',
    total: '',
    estado: 'completada',
    notas: '',
    lineaOriginal: '',
    avisos: [],
  };
}

/**
 * Parsea el texto de un libro de reservas: una fila por línea con fecha.
 * Las líneas sin fecha (cabeceras, totales, notas sueltas) se ignoran.
 */
export function parsearTextoReservas(texto: string, barcos: BarcoImportable[]): FilaImportada[] {
  const filas: FilaImportada[] = [];
  const lineas = texto
    .split(/\r?\n/)
    .map((linea) => linea.replace(/\s+/g, ' ').trim())
    .filter((linea) => linea.length >= 5);

  for (const linea of lineas) {
    const { fecha, resto: sinFecha } = extraerFechaDeLinea(linea);
    if (!fecha) continue;

    let resto = sinFecha;

    const barco = detectarBarco(resto, barcos);
    if (barco) resto = quitarPorNormalizacion(resto, barco.nombre);

    const { clave, resto: sinFranja } = detectarFranja(resto);
    resto = sinFranja;

    const { total, resto: sinImporte } = extraerImporteDeLinea(resto);
    resto = sinImporte;

    const { email, resto: sinEmail } = extraerEmail(resto);
    resto = sinEmail;

    const { telefono, resto: sinTelefono } = extraerTelefono(resto);
    resto = sinTelefono;

    const tokensNombre = resto
      .split(' ')
      .map((token) => token.replace(/^[,;:·|]+|[,;:·|]+$/g, ''))
      .filter((token) => /[a-zA-ZÀ-ÿ]/.test(token))
      .filter((token) => !PALABRAS_RUIDO.has(normalizarTexto(token)));

    const clienteNombre = tokensNombre[0] ?? '';
    const clienteApellidos = tokensNombre.slice(1).join(' ');

    const avisos: string[] = [];
    if (!barco) avisos.push('Barco no reconocido en tu flota');
    if (!clave) avisos.push('Sin franja detectada');
    if (!total) avisos.push('Sin importe detectado');
    if (!clienteNombre) avisos.push('Sin nombre de cliente');
    const anio = Number(fecha.slice(0, 4));
    if (anio < ANIO_HISTORICO_DESDE || anio > ANIO_HISTORICO_HASTA) {
      avisos.push(`Fecha fuera del histórico ${ANIO_HISTORICO_DESDE}-${ANIO_HISTORICO_HASTA}`);
    }

    filas.push({
      id: nuevoIdFila(),
      fecha,
      barcoId: barco?.id ?? null,
      barcoTexto: barco?.nombre ?? '',
      claveFranja: clave,
      clienteNombre,
      clienteApellidos,
      clienteEmail: email,
      clienteTelefono: telefono,
      total,
      estado: detectarEstado(linea),
      notas: '',
      lineaOriginal: linea.slice(0, 500),
      avisos,
    });
  }

  return filas;
}
