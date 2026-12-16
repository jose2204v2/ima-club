import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/utils/database.types';

/**
 * Resolución en servidor del contrato electrónico a nombre del capitán
 * (THE TRIBE Bloque D, `0038`).
 *
 * El cliente NUNCA elige capitán ni texto: ambos se resuelven aquí con service
 * role a partir de la reserva y del armador del barco, y quedan como snapshot
 * en `reserva_contratos` al firmar. Así el portal público no puede manipular
 * ni el firmante «en nombre de» ni las condiciones aceptadas.
 */

export type CapitanResuelto = {
  id: string | null;
  nombre: string;
};

const NOMBRE_CAPITAN_POR_DEFECTO = 'Capitán asignado por THE TRIBE';

type ClienteAdmin = SupabaseClient<Database>;

function nombreDeUsuario(usuario: { first_name?: string | null; last_name?: string | null } | null): string {
  if (!usuario) return '';
  return [usuario.first_name, usuario.last_name]
    .filter((parte): parte is string => Boolean(parte && parte.trim()))
    .join(' ')
    .trim();
}

async function cargarNombreCapitan(admin: ClienteAdmin, usuarioId: string | null): Promise<CapitanResuelto> {
  if (!usuarioId) return { id: null, nombre: NOMBRE_CAPITAN_POR_DEFECTO };

  const { data } = await admin
    .from('usuarios')
    .select('first_name, last_name')
    .eq('id', usuarioId)
    .maybeSingle();

  const nombre = nombreDeUsuario(data);
  return { id: usuarioId, nombre: nombre.length >= 2 ? nombre : NOMBRE_CAPITAN_POR_DEFECTO };
}

/**
 * Capitán de la salida: primero `reservas.assigned_captain_id` (sincronizado
 * por Operación) y, si no hay, la fila `capitan` de `reserva_tripulacion`.
 * Sin asignación todavía, el contrato se firma «a nombre del Capitán asignado
 * por THE TRIBE» (el snapshot conserva el nombre; `capitan_id` queda null).
 */
export async function resolverCapitanContrato(
  admin: ClienteAdmin,
  reserva: { assigned_captain_id?: string | null },
  reservaId: string
): Promise<CapitanResuelto> {
  if (reserva.assigned_captain_id) {
    return cargarNombreCapitan(admin, reserva.assigned_captain_id);
  }

  const { data: tripulante } = await admin
    .from('reserva_tripulacion')
    .select('usuario_id')
    .eq('reserva_id', reservaId)
    .eq('rol_en_salida', 'capitan')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (tripulante?.usuario_id) {
    return cargarNombreCapitan(admin, tripulante.usuario_id);
  }

  return { id: null, nombre: NOMBRE_CAPITAN_POR_DEFECTO };
}

/**
 * Empresa armadora del barco de la reserva: `barcos.empresa_id`. Es la dueña de
 * `config_armador` (enganche, TBC y, desde `0038`, la plantilla de contrato).
 */
export async function resolverArmadorReserva(
  admin: ClienteAdmin,
  barcoId: string | null
): Promise<string | null> {
  if (!barcoId) return null;

  const { data } = await admin
    .from('barcos')
    .select('empresa_id')
    .eq('id', barcoId)
    .maybeSingle();

  return data?.empresa_id ?? null;
}

/**
 * Texto vigente de la plantilla del armador. Si el armador aún no la editó (o
 * no tiene fila en `config_armador`), se devuelve `null` y quien llama decide
 * el fallback (el endpoint nunca guarda un texto manipulado por el cliente).
 */
export async function resolverPlantillaContrato(
  admin: ClienteAdmin,
  armadorId: string | null
): Promise<string | null> {
  if (!armadorId) return null;

  const { data } = await admin
    .from('config_armador')
    .select('plantilla_contrato')
    .eq('empresa_id', armadorId)
    .maybeSingle();

  const texto = data?.plantilla_contrato?.trim() ?? '';
  return texto.length >= 20 ? texto : null;
}

/** ¿Existe ya un contrato firmado para esta reserva? (gate del QR, Bloque D). */
export async function existeContratoFirmado(
  admin: ClienteAdmin,
  reservaId: string
): Promise<boolean> {
  const { data } = await admin
    .from('reserva_contratos')
    .select('id')
    .eq('reserva_id', reservaId)
    .maybeSingle();

  return Boolean(data);
}
