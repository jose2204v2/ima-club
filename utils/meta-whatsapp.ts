import 'server-only';

import { descifrarSecretoSeguro } from '@/utils/crypto';

/**
 * Meta WhatsApp Cloud API (Bloque 3 de la Fase 7, endurecido en la Fase 8).
 *
 * Envía el mensaje de bienvenida al lead en cuanto se registra el formulario
 * público. El endpoint es el oficial de Meta
 * (`https://graph.facebook.com/v21.0/<phoneNumberId>/messages`) y las
 * credenciales se resuelven en este orden:
 *
 *   1. La configuración de la agencia (`empresas.meta_phone_number_id` y
 *      `empresas.meta_whatsapp_token`, editables en `/dashboard/config`). El
 *      token se guarda **cifrado con AES-256-GCM** y aquí se descifra solo en
 *      memoria; los tokens legacy en claro se aceptan sin cambios.
 *   2. Las variables de entorno globales `META_PHONE_NUMBER_ID` y
 *      `META_WHATSAPP_TOKEN`.
 *
 * Si no hay credenciales —o Meta responde con error— el envío **degrada
 * elegantemente**: devuelve `{ enviado: false, motivo }` y nunca lanza, así el
 * alta del lead (y su email de agradecimiento) siguen funcionando aunque la
 * agencia todavía no haya conectado su número.
 */

const VERSION_API = 'v21.0';
const URL_GRAFO = `https://graph.facebook.com/${VERSION_API}`;
const TIMEOUT_MS = 10_000;

export type EmpresaMeta = {
  meta_phone_number_id?: string | null;
  meta_whatsapp_token?: string | null;
} | null;

export type CredencialesMeta = {
  phoneNumberId: string | null;
  token: string | null;
  /** De dónde salen las credenciales: agencia, entorno global o ninguna. */
  origen: 'agencia' | 'entorno' | 'sin_configurar';
  /** La agencia guardó un token pero no se pudo descifrar (clave rotada). */
  tokenIlegible: boolean;
};

export type ResultadoWhatsApp = {
  enviado: boolean;
  motivo?: string;
  /** `wamid` devuelto por Meta. */
  id?: string | null;
  /** Teléfono de destino normalizado (para `automatizaciones_log`). */
  destinatario?: string | null;
};

export type PlantillaMeta = {
  /** Nombre de la plantilla aprobada en Meta, p. ej. `bienvenida_charter`. */
  nombre: string;
  /** Código de idioma de la plantilla (por defecto `es`). */
  idioma?: string;
  /** Variables del cuerpo de la plantilla, en orden. */
  parametros?: string[];
};

export type MensajeWhatsApp = {
  /** Teléfono en formato internacional (`+34600000000`). */
  telefono: string;
  /** Texto libre: solo válido dentro de la ventana de 24 h de conversación. */
  texto: string;
  /** Plantilla aprobada. Tiene prioridad sobre `texto` cuando existe. */
  plantilla?: PlantillaMeta | null;
};

/** Teléfono → solo dígitos con prefijo internacional (formato de Meta). */
export function normalizarTelefonoMeta(telefono: string | null | undefined): string {
  return (telefono ?? '').replace(/\D/g, '');
}

/**
 * Credenciales efectivas para enviar: la agencia gana al entorno global, pero
 * si la agencia solo configuró el `phoneNumberId`, el token se toma del entorno
 * (y viceversa). Así se puede compartir el token de la plataforma y usar el
 * número propio de cada agencia.
 */
export function resolverCredencialesMeta(empresa?: EmpresaMeta): CredencialesMeta {
  const phoneAgencia = empresa?.meta_phone_number_id?.trim() || null;
  const tokenGuardado = empresa?.meta_whatsapp_token?.trim() || null;
  // Fase 8: el token se guarda cifrado (`enc:v1:`); se descifra solo en memoria.
  // Los tokens legacy en claro se devuelven tal cual para no romper el envío.
  const tokenAgencia = tokenGuardado ? descifrarSecretoSeguro(tokenGuardado) : null;
  const tokenIlegible = Boolean(tokenGuardado) && tokenAgencia === null;

  const phoneEntorno = process.env.META_PHONE_NUMBER_ID?.trim() || null;
  const tokenEntorno = process.env.META_WHATSAPP_TOKEN?.trim() || null;

  const phoneNumberId = phoneAgencia ?? phoneEntorno;
  // Un token de la agencia ilegible no debe caer silenciosamente al global: se
  // informa en el motivo del envío para que el administrador lo vuelva a pegar.
  const token = tokenAgencia ?? (tokenIlegible ? null : tokenEntorno);
  const usaAgencia = Boolean(phoneAgencia || tokenAgencia);

  return {
    phoneNumberId,
    token,
    origen: !phoneNumberId || !token ? 'sin_configurar' : usaAgencia ? 'agencia' : 'entorno',
    tokenIlegible,
  };
}

/** ¿Se puede intentar un envío con la configuración actual? */
export function whatsappConfigurado(empresa?: EmpresaMeta): boolean {
  const credenciales = resolverCredencialesMeta(empresa);
  return Boolean(credenciales.phoneNumberId && credenciales.token);
}

type RespuestaMeta = {
  messaging_product?: string;
  contacts?: Array<{ wa_id?: string }>;
  messages?: Array<{ id?: string }>;
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_data?: { details?: string };
  };
};

/**
 * Envía un mensaje de WhatsApp por la Cloud API de Meta.
 *
 * Nunca lanza: cualquier fallo (sin credenciales, teléfono inválido, error de
 * Meta o timeout) se devuelve como `{ enviado: false, motivo }` para poder
 * registrarlo en `automatizaciones_log` sin romper el alta del lead.
 *
 * Cuando la agencia configura `empresas.meta_template_bienvenida` se envía una
 * **plantilla aprobada** (obligatoria fuera de la ventana de 24 h); si no, se
 * envía el texto libre de la plantilla de bienvenida.
 */
export async function enviarWhatsAppCloudApi(
  mensaje: MensajeWhatsApp,
  empresa?: EmpresaMeta
): Promise<ResultadoWhatsApp> {
  const destinatario = normalizarTelefonoMeta(mensaje.telefono);

  if (destinatario.length < 7) {
    return { enviado: false, motivo: 'El cliente no tiene un teléfono válido' };
  }

  const credenciales = resolverCredencialesMeta(empresa);
  if (!credenciales.phoneNumberId || !credenciales.token) {
    return {
      enviado: false,
      motivo: credenciales.tokenIlegible
        ? 'El token de Meta guardado no se pudo descifrar: vuelve a guardarlo en Configuración.'
        : 'Meta WhatsApp Cloud API no configurada (ni en la agencia ni en el entorno)',
      destinatario,
    };
  }

  const parametros = (mensaje.plantilla?.parametros ?? []).filter(
    (parametro) => typeof parametro === 'string' && parametro.trim() !== ''
  );

  const cuerpo = mensaje.plantilla?.nombre
    ? {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: destinatario,
        type: 'template',
        template: {
          name: mensaje.plantilla.nombre,
          language: { code: mensaje.plantilla.idioma || 'es' },
          ...(parametros.length > 0
            ? {
                components: [
                  {
                    type: 'body',
                    parameters: parametros.map((texto) => ({ type: 'text', text: texto })),
                  },
                ],
              }
            : {}),
        },
      }
    : {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: destinatario,
        type: 'text',
        text: { preview_url: false, body: mensaje.texto.slice(0, 4096) },
      };

  try {
    const respuesta = await fetch(`${URL_GRAFO}/${credenciales.phoneNumberId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${credenciales.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    const datos = (await respuesta.json().catch(() => ({}))) as RespuestaMeta;

    if (!respuesta.ok || datos.error) {
      const motivo =
        datos.error?.error_data?.details ??
        datos.error?.message ??
        `Meta respondió ${respuesta.status}`;
      return { enviado: false, motivo, destinatario };
    }

    return { enviado: true, id: datos.messages?.[0]?.id ?? null, destinatario };
  } catch (error) {
    const motivo =
      error instanceof Error
        ? error.name === 'TimeoutError'
          ? 'Meta WhatsApp Cloud API no respondió a tiempo'
          : error.message
        : 'Error desconocido al enviar el WhatsApp';
    return { enviado: false, motivo, destinatario };
  }
}
