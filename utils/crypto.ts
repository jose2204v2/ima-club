import 'server-only';

import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * Cifrado simétrico de secretos en reposo (Fase 8, hardening de ciberseguridad).
 *
 * Los tokens de terceros que la plataforma guarda en Postgres —hoy el token
 * permanente de **Meta WhatsApp Cloud API** (`empresas.meta_whatsapp_token`)— no
 * pueden quedar en claro: cualquiera con acceso de lectura a la fila (backup,
 * consola SQL, un `select *` accidental) podría enviar mensajes en nombre de la
 * agencia.
 *
 * - Algoritmo: **AES-256-GCM** (`node:crypto`), cifrado autenticado: si alguien
 *   manipula el texto cifrado, `descifrarSecreto` falla en vez de devolver basura.
 * - Clave: 32 bytes derivados con SHA-256 de `APP_ENCRYPTION_KEY` y, si no está
 *   definida, de `SUPABASE_SERVICE_ROLE_KEY` (siempre presente en el servidor y
 *   nunca expuesta al navegador).
 * - IV **aleatorio de 12 bytes** en cada cifrado y `authTag` de 16 bytes.
 * - Formato serializado: `enc:v1:<iv>:<authTag>:<cifrado>` en base64.
 *
 * Compatibilidad: `descifrarSecreto` devuelve el valor tal cual cuando **no**
 * lleva el prefijo `enc:v1:` (tokens heredados guardados en claro antes de la
 * Fase 8). Así el envío por WhatsApp sigue funcionando y se recifra la próxima
 * vez que la agencia guarde su configuración.
 */

const ALGORITMO = 'aes-256-gcm';
const PREFIJO = 'enc:v1:';
const BYTES_IV = 12;
const BYTES_TAG = 16;
const BYTES_CLAVE = 32;

/** ¿El valor ya está cifrado con este módulo? */
export function esSecretoCifrado(valor: string | null | undefined): boolean {
  return typeof valor === 'string' && valor.startsWith(PREFIJO);
}

/**
 * Clave de 32 bytes derivada del secreto de entorno.
 * `APP_ENCRYPTION_KEY` es la recomendada (permite rotarla sin tocar Supabase);
 * el `SUPABASE_SERVICE_ROLE_KEY` es el respaldo para no romper entornos ya
 * desplegados que aún no la definen.
 */
function derivarClave(): Buffer {
  const secreto =
    process.env.APP_ENCRYPTION_KEY?.trim() || process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!secreto) {
    throw new Error(
      'Falta APP_ENCRYPTION_KEY (o SUPABASE_SERVICE_ROLE_KEY) para cifrar los secretos del servidor.'
    );
  }

  return createHash('sha256').update(secreto, 'utf8').digest().subarray(0, BYTES_CLAVE);
}

/** Cifra un texto plano y devuelve `enc:v1:<iv>:<tag>:<cifrado>` (base64). */
export function cifrarSecreto(texto: string): string {
  const limpio = (texto ?? '').trim();
  if (limpio === '') throw new Error('No se puede cifrar un secreto vacío.');

  const iv = randomBytes(BYTES_IV);
  const cifrador = createCipheriv(ALGORITMO, derivarClave(), iv);
  const cifrado = Buffer.concat([cifrador.update(limpio, 'utf8'), cifrador.final()]);
  const tag = cifrador.getAuthTag();

  return `${PREFIJO}${iv.toString('base64')}:${tag.toString('base64')}:${cifrado.toString('base64')}`;
}

/**
 * Descifra un valor creado por `cifrarSecreto`.
 *
 * Devuelve el valor original cuando el texto **no** está cifrado (token legacy
 * en claro) para mantener la compatibilidad hacia atrás. Lanza si el texto
 * cifrado está manipulado, truncado o la clave no coincide.
 */
export function descifrarSecreto(textoCifrado: string): string {
  const valor = (textoCifrado ?? '').trim();
  if (valor === '') return '';

  // Legacy: token guardado en claro antes de la Fase 8.
  if (!esSecretoCifrado(valor)) return valor;

  const partes = valor.slice(PREFIJO.length).split(':');
  if (partes.length !== 3) {
    throw new Error('El secreto cifrado no tiene el formato esperado (enc:v1:iv:tag:dato).');
  }

  const [ivBase64, tagBase64, datoBase64] = partes;
  const iv = Buffer.from(ivBase64, 'base64');
  const tag = Buffer.from(tagBase64, 'base64');
  const dato = Buffer.from(datoBase64, 'base64');

  if (iv.length !== BYTES_IV || tag.length !== BYTES_TAG || dato.length === 0) {
    throw new Error('El secreto cifrado está incompleto o corrupto.');
  }

  const descifrador = createDecipheriv(ALGORITMO, derivarClave(), iv);
  descifrador.setAuthTag(tag);

  return Buffer.concat([descifrador.update(dato), descifrador.final()]).toString('utf8');
}

/**
 * Descifra sin lanzar: devuelve `null` si el secreto no se puede recuperar.
 * Pensado para rutas donde un token ilegible debe degradar el envío (WhatsApp)
 * en vez de romper la petición del usuario.
 */
export function descifrarSecretoSeguro(textoCifrado: string | null | undefined): string | null {
  const valor = (textoCifrado ?? '').trim();
  if (valor === '') return null;

  try {
    const plano = descifrarSecreto(valor);
    return plano === '' ? null : plano;
  } catch (error) {
    console.error('No se pudo descifrar el secreto:', error instanceof Error ? error.message : error);
    return null;
  }
}
