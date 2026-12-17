import { z } from "zod";

/**
 * Ficha técnica extendida y seguro privado del barco (migración 0048).
 *
 * - `barcos.ficha_extendida` (jsonb, público): eslora, manga, calado, año, motor,
 *   potencia, velocidad crucero, puerto base, amenidades, incluye, no incluye,
 *   rutas de combustible y camarotes. Se pinta en `/dashboard/boats` y en el
 *   modal de detalle del calendario.
 * - `barcos.seguro_privado` (jsonb, solo armador/admin): aseguradora, póliza,
 *   vencimiento, cobertura, teléfono de asistencia y notas.
 *
 * Módulo puro (sin Supabase) para importarse en cliente y servidor, igual que
 * `utils/franjas.ts` o `utils/acuerdos.ts`.
 */

export const UUID_BARCO =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Amenidades sugeridas (el armador puede escribir otras a mano). */
export const AMENIDADES_SUGERIDAS = [
  "Aire acondicionado",
  "Solárium",
  "Flybridge",
  "Jacuzzi",
  "Toldo/Bimini",
  "Nevera",
  "Wi-Fi",
  "Equipo de sonido",
  "Ducha de cubierta",
  "Plataforma de baño",
  "Seabob",
  "Paddle surf",
  "Snorkel",
  "Toallas",
] as const;

/** Ruta con su consumo estimado de combustible. */
export type RutaCombustible = {
  ruta: string;
  millas: number | null;
  litros: number | null;
};

export type FichaExtendida = {
  eslora: number | null;
  manga: number | null;
  calado: number | null;
  anio: number | null;
  motor: string | null;
  potencia: string | null;
  velocidad_crucero: number | null;
  puerto_base: string | null;
  amenidades: string[];
  incluye: string[];
  no_incluye: string[];
  camarotes: number | null;
  rutas_combustible: RutaCombustible[];
};

export const FICHA_EXTENDIDA_VACIA: FichaExtendida = {
  eslora: null,
  manga: null,
  calado: null,
  anio: null,
  motor: null,
  potencia: null,
  velocidad_crucero: null,
  puerto_base: null,
  amenidades: [],
  incluye: [],
  no_incluye: [],
  camarotes: null,
  rutas_combustible: [],
};

export type SeguroPrivado = {
  aseguradora: string | null;
  poliza: string | null;
  vencimiento: string | null;
  cobertura: string | null;
  telefono_asistencia: string | null;
  notas: string | null;
};

export const SEGURO_PRIVADO_VACIO: SeguroPrivado = {
  aseguradora: null,
  poliza: null,
  vencimiento: null,
  cobertura: null,
  telefono_asistencia: null,
  notas: null,
};

/* -----------------------------------------------------------------------------
 * Lectura tolerante del jsonb
 * -------------------------------------------------------------------------- */

function numeroTolerante(
  valor: unknown,
  min: number,
  max: number,
  entero = false,
): number | null {
  let numero = Number.NaN;
  if (typeof valor === "number") numero = valor;
  else if (typeof valor === "string" && valor.trim() !== "") {
    numero = Number(valor.replace(",", "."));
  }
  if (!Number.isFinite(numero)) return null;

  const redondeado = entero ? Math.round(numero) : Math.round(numero * 100) / 100;
  if (redondeado < min || redondeado > max) return null;
  return redondeado;
}

function textoTolerante(valor: unknown, max: number): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim().slice(0, max);
  return limpio === "" ? null : limpio;
}

function fechaTolerante(valor: unknown): string | null {
  if (typeof valor !== "string") return null;
  const limpio = valor.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(limpio) ? limpio : null;
}

function listaTolerante(valor: unknown, maxItems = 60, maxLargo = 100): string[] {
  if (!Array.isArray(valor)) return [];
  const vistos = new Set<string>();
  const salida: string[] = [];
  for (const item of valor) {
    const texto = textoTolerante(item, maxLargo);
    if (!texto) continue;
    const clave = texto.toLowerCase();
    if (vistos.has(clave)) continue;
    vistos.add(clave);
    salida.push(texto);
    if (salida.length >= maxItems) break;
  }
  return salida;
}

/** Convierte cualquier jsonb de `barcos.ficha_extendida` a la forma canónica. */
export function normalizarFichaExtendida(valor: unknown): FichaExtendida {
  const origen =
    valor && typeof valor === "object" && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : {};

  const rutasCombustible: RutaCombustible[] = [];
  const rutas = Array.isArray(origen.rutas_combustible) ? origen.rutas_combustible : [];
  for (const fila of rutas) {
    if (!fila || typeof fila !== "object") continue;
    const registro = fila as Record<string, unknown>;
    const ruta = textoTolerante(registro.ruta, 140);
    if (!ruta) continue;
    rutasCombustible.push({
      ruta,
      millas: numeroTolerante(registro.millas, 0, 5000),
      litros: numeroTolerante(registro.litros, 0, 20000),
    });
    if (rutasCombustible.length >= 40) break;
  }

  return {
    eslora: numeroTolerante(origen.eslora, 0, 200),
    manga: numeroTolerante(origen.manga, 0, 60),
    calado: numeroTolerante(origen.calado, 0, 20),
    anio: numeroTolerante(origen.anio, 1900, 2100, true),
    motor: textoTolerante(origen.motor, 140),
    potencia: textoTolerante(origen.potencia, 80),
    velocidad_crucero: numeroTolerante(origen.velocidad_crucero, 0, 80),
    puerto_base: textoTolerante(origen.puerto_base, 120),
    amenidades: listaTolerante(origen.amenidades),
    incluye: listaTolerante(origen.incluye),
    no_incluye: listaTolerante(origen.no_incluye),
    camarotes: numeroTolerante(origen.camarotes, 0, 30, true),
    rutas_combustible: rutasCombustible,
  };
}

/** Convierte cualquier jsonb de `barcos.seguro_privado` a la forma canónica. */
export function normalizarSeguroPrivado(valor: unknown): SeguroPrivado {
  const origen =
    valor && typeof valor === "object" && !Array.isArray(valor)
      ? (valor as Record<string, unknown>)
      : {};

  return {
    aseguradora: textoTolerante(origen.aseguradora, 140),
    poliza: textoTolerante(origen.poliza, 80),
    vencimiento: fechaTolerante(origen.vencimiento),
    cobertura: textoTolerante(origen.cobertura, 600),
    telefono_asistencia: textoTolerante(origen.telefono_asistencia, 60),
    notas: textoTolerante(origen.notas, 1000),
  };
}

/** ¿Hay algo escrito en la ficha técnica? */
export function fichaTieneDatos(ficha: FichaExtendida): boolean {
  return (
    ficha.eslora !== null ||
    ficha.manga !== null ||
    ficha.calado !== null ||
    ficha.anio !== null ||
    ficha.motor !== null ||
    ficha.potencia !== null ||
    ficha.velocidad_crucero !== null ||
    ficha.puerto_base !== null ||
    ficha.camarotes !== null ||
    ficha.amenidades.length > 0 ||
    ficha.incluye.length > 0 ||
    ficha.no_incluye.length > 0 ||
    ficha.rutas_combustible.length > 0
  );
}

/** ¿Hay algo escrito en el seguro privado? */
export function seguroTieneDatos(seguro: SeguroPrivado): boolean {
  return Boolean(
    seguro.aseguradora ||
      seguro.poliza ||
      seguro.vencimiento ||
      seguro.cobertura ||
      seguro.telefono_asistencia ||
      seguro.notas,
  );
}

/** Filas etiqueta/valor para el modal de detalle del calendario. */
export function resumenFichaTecnica(
  ficha: FichaExtendida,
): { etiqueta: string; valor: string }[] {
  const filas: { etiqueta: string; valor: string }[] = [];
  if (ficha.eslora !== null) filas.push({ etiqueta: "Eslora", valor: `${ficha.eslora} m` });
  if (ficha.manga !== null) filas.push({ etiqueta: "Manga", valor: `${ficha.manga} m` });
  if (ficha.calado !== null) filas.push({ etiqueta: "Calado", valor: `${ficha.calado} m` });
  if (ficha.anio !== null) filas.push({ etiqueta: "Año", valor: String(ficha.anio) });
  if (ficha.motor) filas.push({ etiqueta: "Motor", valor: ficha.motor });
  if (ficha.potencia) filas.push({ etiqueta: "Potencia", valor: ficha.potencia });
  if (ficha.velocidad_crucero !== null) {
    filas.push({ etiqueta: "Velocidad crucero", valor: `${ficha.velocidad_crucero} nudos` });
  }
  if (ficha.puerto_base) filas.push({ etiqueta: "Puerto base", valor: ficha.puerto_base });
  if (ficha.camarotes !== null) {
    filas.push({ etiqueta: "Camarotes", valor: String(ficha.camarotes) });
  }
  return filas;
}

/* -----------------------------------------------------------------------------
 * Listas en texto (los formularios editan «coma, coma»)
 * -------------------------------------------------------------------------- */

/** `['Toallas', 'Wi-Fi']` → `Toallas, Wi-Fi`. */
export function listaATexto(lista: string[]): string {
  return lista.join(", ");
}

/** `Toallas, Wi-Fi` → `['Toallas', 'Wi-Fi']` (admite comas, punto y coma y saltos). */
export function textoALista(texto: string): string[] {
  return listaTolerante(
    (texto ?? "")
      .split(/[,;\n]/)
      .map((parte) => parte.trim())
      .filter((parte) => parte !== ""),
  );
}

/* -----------------------------------------------------------------------------
 * Entrada de los formularios (server actions)
 * -------------------------------------------------------------------------- */

const numeroEntrada = (min: number, max: number, entero = false) =>
  z
    .union([z.number(), z.string(), z.null(), z.undefined()])
    .transform((valor) => numeroTolerante(valor, min, max, entero));

const textoEntrada = (max: number) =>
  z.union([z.string(), z.null(), z.undefined()]).transform((valor) => textoTolerante(valor, max));

const listaEntrada = z
  .union([z.array(z.string()), z.string(), z.null(), z.undefined()])
  .transform((valor) => (typeof valor === "string" ? textoALista(valor) : listaTolerante(valor)));

/** Payload que envía `FichaBarcoPanel` a `guardarFichaBarco`. */
export type FichaBarcoInput = {
  barcoId: string;
  eslora?: number | string | null;
  manga?: number | string | null;
  calado?: number | string | null;
  anio?: number | string | null;
  motor?: string | null;
  potencia?: string | null;
  velocidadCrucero?: number | string | null;
  puertoBase?: string | null;
  amenidades?: string[] | string | null;
  incluye?: string[] | string | null;
  noIncluye?: string[] | string | null;
  camarotes?: number | string | null;
  rutasCombustible?: { ruta: string; millas?: number | string | null; litros?: number | string | null }[];
};

export const fichaBarcoSchema = z.object({
  barcoId: z.string().regex(UUID_BARCO, "Identificador de barco inválido"),
  eslora: numeroEntrada(0, 200),
  manga: numeroEntrada(0, 60),
  calado: numeroEntrada(0, 20),
  anio: numeroEntrada(1900, 2100, true),
  motor: textoEntrada(140),
  potencia: textoEntrada(80),
  velocidadCrucero: numeroEntrada(0, 80),
  puertoBase: textoEntrada(120),
  amenidades: listaEntrada,
  incluye: listaEntrada,
  noIncluye: listaEntrada,
  camarotes: numeroEntrada(0, 30, true),
  rutasCombustible: z
    .array(
      z.object({
        ruta: z.string().trim().min(1, "Indica el nombre de la ruta").max(140),
        millas: numeroEntrada(0, 5000),
        litros: numeroEntrada(0, 20000),
      }),
    )
    .max(40),
});

/** Salida ya normalizada de `fichaBarcoSchema`. */
export type DatosFichaBarco = z.output<typeof fichaBarcoSchema>;

/** Payload que envía `FichaBarcoPanel` a `guardarSeguroPrivado`. */
export type SeguroPrivadoInput = {
  barcoId: string;
  aseguradora?: string | null;
  poliza?: string | null;
  vencimiento?: string | null;
  cobertura?: string | null;
  telefonoAsistencia?: string | null;
  notas?: string | null;
};

export const seguroPrivadoSchema = z.object({
  barcoId: z.string().regex(UUID_BARCO, "Identificador de barco inválido"),
  aseguradora: textoEntrada(140),
  poliza: textoEntrada(80),
  vencimiento: z.union([z.string(), z.null(), z.undefined()]).transform((v) => fechaTolerante(v)),
  cobertura: textoEntrada(600),
  telefonoAsistencia: textoEntrada(60),
  notas: textoEntrada(1000),
});

/** Salida ya normalizada de `seguroPrivadoSchema`. */
export type DatosSeguroPrivado = z.output<typeof seguroPrivadoSchema>;

/** Objeto canónico que se guarda en `barcos.ficha_extendida`. */
export function fichaAJson(datos: DatosFichaBarco): FichaExtendida {
  return {
    eslora: datos.eslora,
    manga: datos.manga,
    calado: datos.calado,
    anio: datos.anio,
    motor: datos.motor,
    potencia: datos.potencia,
    velocidad_crucero: datos.velocidadCrucero,
    puerto_base: datos.puertoBase,
    amenidades: datos.amenidades,
    incluye: datos.incluye,
    no_incluye: datos.noIncluye,
    camarotes: datos.camarotes,
    rutas_combustible: datos.rutasCombustible,
  };
}

/** Objeto canónico que se guarda en `barcos.seguro_privado`. */
export function seguroAJson(datos: DatosSeguroPrivado): SeguroPrivado {
  return {
    aseguradora: datos.aseguradora,
    poliza: datos.poliza,
    vencimiento: datos.vencimiento,
    cobertura: datos.cobertura,
    telefono_asistencia: datos.telefonoAsistencia,
    notas: datos.notas,
  };
}



