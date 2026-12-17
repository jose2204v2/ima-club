/**
 * Botón «Contactar por WhatsApp» de las agencias (migración 0046).
 *
 * El número comercial vive en `empresas.whatsapp_comercial` (0024) y es
 * editable en `/dashboard/config` tanto para agencias `vip` como `simple`.
 * Cuando una agencia aún no lo ha rellenado, se usa su teléfono de contacto
 * público (`empresas.cliente_contacto_telefono`) para que el botón siga
 * funcionando.
 *
 * `wa.me` exige solo dígitos en formato internacional (sin `+`, espacios ni
 * guiones), así que los números heredados se normalizan con
 * `normalizarTelefono` (prefijo `+34` por defecto, `00…` → `+…`).
 *
 * Módulo puro (sin `next/*`): lo usan Server Components, Server Actions y
 * componentes de cliente.
 */

import { normalizarTelefono } from '@/utils/telefonos';

export type ContactoWhatsappAgencia = {
  whatsapp_comercial?: string | null;
  cliente_contacto_telefono?: string | null;
};

/** Mínimo de dígitos para considerar un número de WhatsApp utilizable. */
const MIN_DIGITOS_WHATSAPP = 7;
/** Máximo razonable (E.164 admite hasta 15; se deja margen por prefijos mal copiados). */
const MAX_DIGITOS_WHATSAPP = 20;

/**
 * Solo dígitos internacionales de un número guardado; `null` si está vacío o no
 * es un teléfono plausible.
 */
export function digitosWhatsapp(numero: string | null | undefined): string | null {
  const limpio = normalizarTelefono(numero ?? '');
  const digitos = limpio.replace(/\D/g, '');
  if (digitos.length < MIN_DIGITOS_WHATSAPP || digitos.length > MAX_DIGITOS_WHATSAPP) return null;
  return digitos;
}

/**
 * Número de WhatsApp de una agencia: `whatsapp_comercial` y, si no consta o no
 * es válido, `cliente_contacto_telefono`. Devuelve dígitos sin `+`.
 */
export function digitosWhatsappAgencia(
  empresa: ContactoWhatsappAgencia | null | undefined
): string | null {
  return (
    digitosWhatsapp(empresa?.whatsapp_comercial) ??
    digitosWhatsapp(empresa?.cliente_contacto_telefono)
  );
}

/**
 * Enlace `https://wa.me/<numero>?text=…` a partir de un número o de dígitos ya
 * resueltos. El mensaje es opcional; si va vacío, el enlace abre el chat sin
 * texto pre-rellenado.
 */
export function enlaceWhatsapp(numero: string, mensaje?: string | null): string {
  const digitos = numero.replace(/\D/g, '');
  const texto = (mensaje ?? '').trim();
  return texto
    ? `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`
    : `https://wa.me/${digitos}`;
}

/**
 * Atajo para los portales públicos: resuelve el número de la agencia (con
 * respaldo en `cliente_contacto_telefono`) y devuelve el enlace `wa.me` listo
 * para pintar, o `null` si la agencia no tiene ningún teléfono válido.
 */
export function enlaceWhatsappAgencia(
  empresa: ContactoWhatsappAgencia | null | undefined,
  mensaje?: string | null
): string | null {
  const digitos = digitosWhatsappAgencia(empresa);
  if (!digitos) return null;
  return enlaceWhatsapp(digitos, mensaje);
}
