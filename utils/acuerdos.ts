/**
 * Acuerdos armador ↔ agencia firmables (migración 0047).
 *
 * Lógica pura compartida por las Server Actions (`app/actions/acuerdos.ts`,
 * `app/actions/brief-v1.ts`, `app/actions/disponibilidad.ts`) y las pantallas
 * (`/dashboard/acuerdos`, propuestas, reservas). Sin dependencias de Supabase
 * para poder importarse tanto en cliente como en servidor.
 */

/** Columnas mínimas para evaluar firma, cobertura de barco y permiso de depósito. */
export const COLUMNAS_ACUERDO_FIRMA =
  'armador_id, agencia_id, flota_completa, barcos, firmado_armador_el, firmado_agencia_el, puede_cobrar_deposito' as const;

export type AcuerdoParaFirma = {
  armador_id: string;
  agencia_id: string;
  flota_completa: boolean;
  barcos: string[] | null;
  firmado_armador_el: string | null;
  firmado_agencia_el: string | null;
  puede_cobrar_deposito: boolean;
};

export type BaseComisionableAgencia = "solo_barco" | "barco_capitan_combustible_iva";

export const BASES_COMISIONABLES: { valor: BaseComisionableAgencia; es: string; en: string }[] = [
  { valor: "solo_barco", es: "Solo barco", en: "Boat only" },
  {
    valor: "barco_capitan_combustible_iva",
    es: "Barco + capitán + combustible + IVA",
    en: "Boat + captain + fuel + VAT",
  },
];

export function etiquetaBaseComisionable(valor: string | null | undefined, idioma: "es" | "en"): string {
  const encontrada = BASES_COMISIONABLES.find((b) => b.valor === valor);
  if (!encontrada) return valor ?? "";
  return idioma === "en" ? encontrada.en : encontrada.es;
}

/** ¿El acuerdo cubre el barco indicado (flota completa o listado explícito)? */
export function acuerdoCubreBarco(
  acuerdo: Pick<AcuerdoParaFirma, "flota_completa" | "barcos">,
  barcoId: string,
): boolean {
  if (acuerdo.flota_completa) return true;
  return (acuerdo.barcos ?? []).includes(barcoId);
}

export function acuerdoFirmadoPorArmador(acuerdo: Pick<AcuerdoParaFirma, "firmado_armador_el">): boolean {
  return Boolean(acuerdo.firmado_armador_el);
}

export function acuerdoFirmadoPorAgencia(acuerdo: Pick<AcuerdoParaFirma, "firmado_agencia_el">): boolean {
  return Boolean(acuerdo.firmado_agencia_el);
}

/** El acuerdo solo es válido cuando lo han firmado armador y agencia. */
export function acuerdoFirmado(
  acuerdo: Pick<AcuerdoParaFirma, "firmado_armador_el" | "firmado_agencia_el">,
): boolean {
  return acuerdoFirmadoPorArmador(acuerdo) && acuerdoFirmadoPorAgencia(acuerdo);
}

/** El broker solo puede declarar depósitos con el acuerdo firmado y con autorización expresa. */
export function acuerdoAutorizaDeposito(
  acuerdo: Pick<AcuerdoParaFirma, "firmado_armador_el" | "firmado_agencia_el" | "puede_cobrar_deposito">,
): boolean {
  return acuerdoFirmado(acuerdo) && acuerdo.puede_cobrar_deposito === true;
}

export function acuerdoPendienteFirmaArmador(acuerdo: Pick<AcuerdoParaFirma, "firmado_armador_el">): boolean {
  return !acuerdoFirmadoPorArmador(acuerdo);
}

export function acuerdoPendienteFirmaAgencia(acuerdo: Pick<AcuerdoParaFirma, "firmado_agencia_el">): boolean {
  return !acuerdoFirmadoPorAgencia(acuerdo);
}

/* -----------------------------------------------------------------------------
 * Mensajes de bloqueo del depósito del broker (0047)
 * -------------------------------------------------------------------------- */

export const MOTIVO_DEPOSITO_SIN_ACUERDO =
  "Tu agencia todavía no tiene acuerdos firmados con armadores. Firma las condiciones en «Acuerdos» para poder declarar depósitos.";

export const MOTIVO_DEPOSITO_PENDIENTE_FIRMA =
  "El acuerdo con el armador está pendiente de firma: no puedes declarar depósitos hasta que firmen armador y agencia.";

export const MOTIVO_DEPOSITO_NO_AUTORIZADO =
  "Tu acuerdo firmado con el armador no incluye la autorización para cobrar el depósito del cliente. Pídele que active «puede cobrar el depósito» y vuelve a firmar en «Acuerdos».";

/**
 * Evalúa si un conjunto de acuerdos de la agencia permite declarar el depósito
 * del **barco concreto** (usado en servidor al registrar el depósito) o, si no
 * se pasa barco, de cualquiera de sus acuerdos (usado en la pantalla).
 * Devuelve `null` si está permitido o el motivo legible del bloqueo.
 */
export function motivoBloqueoDeposito(
  acuerdos: AcuerdoParaFirma[],
  barcoId?: string | null,
): string | null {
  const candidatos = barcoId
    ? acuerdos.filter((a) => acuerdoCubreBarco(a, barcoId))
    : acuerdos;

  if (candidatos.length === 0) return MOTIVO_DEPOSITO_SIN_ACUERDO;
  if (candidatos.some(acuerdoAutorizaDeposito)) return null;
  if (candidatos.some(acuerdoFirmado)) return MOTIVO_DEPOSITO_NO_AUTORIZADO;
  return MOTIVO_DEPOSITO_PENDIENTE_FIRMA;
}
