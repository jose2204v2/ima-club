/**
 * Brief Técnico v1.0 (THE TRIBE Boats) · helpers compartidos cliente/servidor.
 *
 * Fuente de verdad del cálculo de inventario del paquete base:
 *   necesario = fijo_barco ? cantidad_fija : cantidad_por_pasajero × pasajeros
 *   a_cargar  = max(0, necesario − sobrante declarado en el último cierre)
 * El cierre solo está `completo` cuando todos los `a_cargar` > 0 están cargados;
 * si no, se dispara una alerta interna (email) antes de la salida.
 */

/** Timer TBC por defecto del Brief v1.0: 4320 min = 72 h (migración 0044 §A). */
export const TBC_MINUTOS_DEFECTO = 4320;

/** Horas antes de la salida en que se envía contrato + lista de pasajeros. */
export const HORAS_PREEMBARQUE_48H = 48;

/** Horas antes de la salida en que se alerta si el pre-embarque sigue incompleto. */
export const HORAS_ALERTA_24H = 24;

/* -------------------------------------------------------------------------- */
/* Estados de flota                                                            */
/* -------------------------------------------------------------------------- */

export type EstadoFlota = "operativo" | "en_mantenimiento" | "fuera_de_servicio";

export const ESTADOS_FLOTA: ReadonlyArray<{
  valor: EstadoFlota;
  etiqueta: string;
  tono: string;
}> = [
  {
    valor: "operativo",
    etiqueta: "Operativo",
    tono: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  {
    valor: "en_mantenimiento",
    etiqueta: "En mantenimiento",
    tono: "bg-amber-100 text-amber-900 border-amber-200",
  },
  {
    valor: "fuera_de_servicio",
    etiqueta: "Fuera de servicio",
    tono: "bg-rose-100 text-rose-900 border-rose-200",
  },
];

export function etiquetaEstadoFlota(estado: string | null | undefined): string {
  return ESTADOS_FLOTA.find((e) => e.valor === estado)?.etiqueta ?? "Operativo";
}

export function tonoEstadoFlota(estado: string | null | undefined): string {
  return ESTADOS_FLOTA.find((e) => e.valor === estado)?.tono ?? ESTADOS_FLOTA[0].tono;
}

export function esEstadoFlota(valor: unknown): valor is EstadoFlota {
  return valor === "operativo" || valor === "en_mantenimiento" || valor === "fuera_de_servicio";
}

/* -------------------------------------------------------------------------- */
/* Stock paquete base                                                          */
/* -------------------------------------------------------------------------- */

export type ModoCalculoStock = "por_pasajero" | "fijo_barco";

export type StockItemBase = {
  id: string;
  nombre: string;
  unidad: string;
  modo_calculo: ModoCalculoStock;
  cantidad_por_pasajero: number | null;
  cantidad_fija: number | null;
};

/** Cantidad necesaria para la salida (`necesario`). */
export function necesarioStock(item: StockItemBase, pasajeros: number): number {
  if (item.modo_calculo === "fijo_barco") {
    return Math.max(0, Number(item.cantidad_fija ?? 0));
  }
  const porPasajero = Number(item.cantidad_por_pasajero ?? 0);
  return Math.max(0, Math.ceil(porPasajero * Math.max(0, Math.trunc(pasajeros))));
}

/** Línea serializada en `barco_inventario_cierre.items` (jsonb). */
export type LineaInventario = {
  stock_id: string;
  nombre: string;
  unidad: string;
  necesario: number;
  sobrante: number;
  a_cargar: number;
  cargado: boolean;
  sustituto: string | null;
  nota: string | null;
};

/**
 * `necesario mañana − sobrante último cierre = a cargar`, línea por línea.
 * `sobrantePorStock` viene del último cierre del barco o de lo declarado por
 * el capitán en el formulario.
 */
export function calcularCierreInventario(
  stock: StockItemBase[],
  pasajeros: number,
  sobrantePorStock: Record<string, number> = {}
): LineaInventario[] {
  return stock.map((item) => {
    const necesario = necesarioStock(item, pasajeros);
    const sobrante = Math.max(0, Math.trunc(Number(sobrantePorStock[item.id] ?? 0)));
    return {
      stock_id: item.id,
      nombre: item.nombre,
      unidad: item.unidad,
      necesario,
      sobrante,
      a_cargar: Math.max(0, necesario - sobrante),
      cargado: false,
      sustituto: null,
      nota: null,
    };
  });
}

/** Normaliza el jsonb `items` (array, string o null) de forma segura. */
export function parseLineasInventario(valor: unknown): LineaInventario[] {
  let bruto: unknown = valor;
  if (typeof bruto === "string") {
    try {
      bruto = JSON.parse(bruto);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(bruto)) return [];
  const lineas: LineaInventario[] = [];
  for (const fila of bruto) {
    if (!fila || typeof fila !== "object") continue;
    const f = fila as Record<string, unknown>;
    const stockId = typeof f.stock_id === "string" ? f.stock_id : null;
    if (!stockId) continue;
    lineas.push({
      stock_id: stockId,
      nombre: typeof f.nombre === "string" ? f.nombre : "Item",
      unidad: typeof f.unidad === "string" ? f.unidad : "uds",
      necesario: Math.max(0, Number(f.necesario ?? 0)),
      sobrante: Math.max(0, Number(f.sobrante ?? 0)),
      a_cargar: Math.max(0, Number(f.a_cargar ?? 0)),
      cargado: Boolean(f.cargado),
      sustituto: typeof f.sustituto === "string" ? f.sustituto : null,
      nota: typeof f.nota === "string" ? f.nota : null,
    });
  }
  return lineas;
}

export type ResumenInventario = {
  total_a_cargar: number;
  total_cargado: number;
  porcentaje: number;
  completo: boolean;
  pendientes: string[];
};

/** Avance del checklist de carga antes de la salida. */
export function resumenInventario(items: LineaInventario[]): ResumenInventario {
  const total_a_cargar = items.reduce((acc, i) => acc + i.a_cargar, 0);
  const total_cargado = items.reduce((acc, i) => acc + (i.cargado ? i.a_cargar : 0), 0);
  const pendientes = items.filter((i) => i.a_cargar > 0 && !i.cargado).map((i) => i.nombre);
  const completo = pendientes.length === 0;
  const porcentaje =
    total_a_cargar === 0
      ? 100
      : Math.min(100, Math.round((total_cargado / total_a_cargar) * 100));
  return { total_a_cargar, total_cargado, porcentaje, completo, pendientes };
}

/* -------------------------------------------------------------------------- */
/* Depósito del broker                                                         */
/* -------------------------------------------------------------------------- */

export type EstadoSolicitudDeposito = "pendiente_verificacion_admin" | "aprobada" | "rechazada";

export const ESTADOS_SOLICITUD_DEPOSITO: ReadonlyArray<{
  valor: EstadoSolicitudDeposito;
  etiqueta: string;
  tono: string;
}> = [
  {
    valor: "pendiente_verificacion_admin",
    etiqueta: "Pendiente de verificación",
    tono: "bg-amber-100 text-amber-900 border-amber-200",
  },
  {
    valor: "aprobada",
    etiqueta: "Aprobada",
    tono: "bg-emerald-100 text-emerald-800 border-emerald-200",
  },
  {
    valor: "rechazada",
    etiqueta: "Rechazada",
    tono: "bg-rose-100 text-rose-900 border-rose-200",
  },
];

export function etiquetaEstadoSolicitud(estado: string | null | undefined): string {
  return ESTADOS_SOLICITUD_DEPOSITO.find((e) => e.valor === estado)?.etiqueta ?? "Sin estado";
}

export function tonoEstadoSolicitud(estado: string | null | undefined): string {
  return (
    ESTADOS_SOLICITUD_DEPOSITO.find((e) => e.valor === estado)?.tono ??
    "bg-slate-100 text-slate-700 border-slate-200"
  );
}

/* -------------------------------------------------------------------------- */
/* Pre-embarque T-48h / T-24h                                                  */
/* -------------------------------------------------------------------------- */

/** Ventana ISO [desde, hasta) de reservas que salen en las próximas `horas`. */
export function ventanaSalidas(ahora: Date, horas: number): { desde: string; hasta: string } {
  const desde = new Date(ahora.getTime());
  const hasta = new Date(ahora.getTime() + horas * 60 * 60 * 1000);
  return { desde: desde.toISOString(), hasta: hasta.toISOString() };
}
