'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { PUESTOS_OPERACION } from '@/utils/operacion';
import type { MetodoCobroSaldo, PuestoOperacion, ResultadoAccion } from '@/utils/operacion';

/**
 * Acciones de operación diaria (v3 §3.2, §5.2 paso 7 y §10).
 *
 * Toda la lógica sensible vive en PostgreSQL para no abrir tablas a los
 * trabajadores (v3 §3.2: un capitán nunca ve precios, comisiones ni pagos):
 *   * `public.asignar_trabajador`  → membresía, documentación, días libres y solapes
 *   * `public.cobrar_saldo_manual` → pago del saldo + reserva completada
 * Aquí solo se valida la entrada con Zod y se traduce el error de la BD.
 */

export type ActionResult<T> = ResultadoAccion<T>;

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador UUID inválido'
  );

const asignarTrabajadorSchema = z.object({
  reservaId: uuidSchema,
  usuarioId: uuidSchema,
  puesto: z.enum(PUESTOS_OPERACION),
});

const pasajeroSchema = z.object({
  nombre: z.string().trim().min(1, 'El nombre del pasajero es obligatorio').max(80),
  apellidos: z.string().trim().min(1, 'Los apellidos del pasajero son obligatorios').max(120),
  documento: z.string().trim().max(40).optional(),
});

const checkInSchema = z.object({
  reservaId: uuidSchema,
  pasajeros: z.array(pasajeroSchema).max(30, 'Demasiados pasajeros para una sola salida'),
  firmante: z
    .string()
    .trim()
    .min(2, 'El nombre del firmante es obligatorio')
    .max(120, 'El nombre del firmante es demasiado largo'),
  contratoUrl: z.string().trim().max(500).optional(),
});

const cobroSaldoSchema = z.object({
  reservaId: uuidSchema,
  metodo: z.enum(['efectivo', 'tpv']),
});

const propinaSchema = z.object({
  reservaId: uuidSchema,
  importe: z
    .number()
    .positive('El importe debe ser mayor que cero')
    .max(100000, 'Importe fuera de rango'),
  notas: z.string().trim().max(300).optional(),
});

const metodoCobroSchema = z.object({
  tipo: z.string().trim().min(2, 'Indica el tipo de método').max(40),
  url: z.string().trim().url('La URL no es válida').max(500),
});

export type AsignarTrabajadorInput = z.input<typeof asignarTrabajadorSchema>;
export type CheckInInput = z.input<typeof checkInSchema>;
export type CobroSaldoInput = z.input<typeof cobroSaldoSchema>;
export type PropinaInput = z.input<typeof propinaSchema>;
export type MetodoCobroInput = z.input<typeof metodoCobroSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

async function clienteAutenticado() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/** Revalida las vistas que muestran el estado de una salida. */
function revalidarOperacion() {
  revalidatePath('/dashboard/operacion');
  revalidatePath('/dashboard/capitan');
  revalidatePath('/dashboard/reservations');
}

/**
 * Asigna un trabajador a una salida.
 * La RPC valida membresía activa, documentación caducada, días libres y los
 * solapes entre empresas (v3 §3.2), y notifica al trabajador asignado.
 */
export async function asignarTrabajadorReserva(
  input: AsignarTrabajadorInput
): Promise<ActionResult<{ asignacionId: string; puesto: PuestoOperacion }>> {
  const parsed = asignarTrabajadorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { reservaId, usuarioId, puesto } = parsed.data;

  const { data, error } = await supabase.rpc('asignar_trabajador', {
    p_reserva_id: reservaId,
    p_usuario_id: usuarioId,
    p_puesto: puesto,
  });

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la asignación.' };

  revalidarOperacion();

  return { ok: true, data: { asignacionId: data, puesto } };
}

/**
 * Check-in de la salida: guarda la lista de pasajeros, firma el contrato y deja
 * la reserva en `en_curso` (v3 §5.1 y §5.2 paso 7).
 */
export async function registrarCheckInYContrato(
  input: CheckInInput
): Promise<
  ActionResult<{ reservaId: string; pasajeros: number; contratoId: string | null; estado: string }>
> {
  const parsed = checkInSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { reservaId, pasajeros, firmante, contratoUrl } = parsed.data;

  const { data: reserva, error: reservaError } = await supabase
    .from('reservas')
    .select('id, status')
    .eq('id', reservaId)
    .maybeSingle();

  if (reservaError) return { ok: false, error: reservaError.message };
  if (!reserva) return { ok: false, error: 'No tienes acceso a esta reserva.' };
  if (reserva.status === 'cancelada') {
    return { ok: false, error: 'La reserva está cancelada: no se puede hacer el check-in.' };
  }

  // 1. Pasajeros de la salida (`pasajeros`, columnas todavía en inglés: §6.6).
  const filas = pasajeros
    .filter((p) => p.nombre.trim() !== '' && p.apellidos.trim() !== '')
    .map((p) => ({
      reserva_id: reservaId,
      first_name: p.nombre,
      last_name: p.apellidos,
      document_id: p.documento && p.documento.trim() !== '' ? p.documento : null,
    }));

  if (filas.length > 0) {
    const { error: pasajerosError } = await supabase.from('pasajeros').insert(filas);
    if (pasajerosError) {
      return { ok: false, error: 'No se pudieron guardar los pasajeros: ' + pasajerosError.message };
    }
  }

  // 2. Contrato firmado (`contratos`, columnas todavía en inglés: §6.6).
  const firma = {
    status: 'firmado',
    signed_at: new Date().toISOString(),
    signed_by: firmante,
    version: 'v1.0',
    document_url: contratoUrl && contratoUrl.trim() !== '' ? contratoUrl : null,
  };

  const { data: contratoExistente, error: contratoError } = await supabase
    .from('contratos')
    .select('id')
    .eq('reservation_id', reservaId)
    .maybeSingle();

  if (contratoError) return { ok: false, error: contratoError.message };

  let contratoId: string | null = contratoExistente?.id ?? null;

  if (contratoId) {
    const { error } = await supabase.from('contratos').update(firma).eq('id', contratoId);
    if (error) return { ok: false, error: 'No se pudo firmar el contrato: ' + error.message };
  } else {
    const { data, error } = await supabase
      .from('contratos')
      .insert({ reservation_id: reservaId, ...firma })
      .select('id')
      .single();

    if (error) return { ok: false, error: 'No se pudo firmar el contrato: ' + error.message };
    contratoId = data?.id ?? null;
  }

  // 3. La salida pasa a `en_curso` (v3 §5.1).
  const { error: estadoError } = await supabase
    .from('reservas')
    .update({ status: 'en_curso' })
    .eq('id', reservaId);

  if (estadoError) {
    return {
      ok: false,
      error: 'Contrato y pasajeros guardados, pero no se pudo abrir la salida: ' + estadoError.message,
    };
  }

  revalidarOperacion();

  return {
    ok: true,
    data: { reservaId, pasajeros: filas.length, contratoId, estado: 'en_curso' },
  };
}

/**
 * Cobra el saldo pendiente en efectivo o TPV.
 * La RPC calcula el pendiente, registra `pagos` (tipo `saldo`) y pasa la reserva
 * a `completada` sin exponer la tabla `pagos` al capitán (v3 §3.2 y §10).
 */
export async function cobrarSaldoManual(
  input: CobroSaldoInput
): Promise<ActionResult<{ pagoId: string; importe: number; metodo: MetodoCobroSaldo }>> {
  const parsed = cobroSaldoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { reservaId, metodo } = parsed.data;

  const { data, error } = await supabase.rpc('cobrar_saldo_manual', {
    p_reserva_id: reservaId,
    p_metodo: metodo,
  });

  if (error) return { ok: false, error: error.message };

  const fila = data?.[0];
  if (!fila) return { ok: false, error: 'La base de datos no devolvió el cobro del saldo.' };

  revalidarOperacion();
  revalidatePath('/dashboard/payments');

  return { ok: true, data: { pagoId: fila.pago_id, importe: Number(fila.importe), metodo } };
}

/**
 * Registra una propina en efectivo del capitán.
 * `propinas` solo es visible para su `capitan_id` (v3 §10 y RLS de 0003).
 */
export async function registrarPropinaCapitan(
  input: PropinaInput
): Promise<ActionResult<{ propinaId: string; importe: number }>> {
  const parsed = propinaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { reservaId, importe, notas } = parsed.data;

  const { data, error } = await supabase
    .from('propinas')
    .insert({
      reserva_id: reservaId,
      importe,
      notas: notas && notas.trim() !== '' ? notas : null,
      metodo: 'efectivo',
    })
    .select('id, importe')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la propina.' };

  revalidatePath('/dashboard/capitan');
  revalidatePath('/dashboard/reservations');

  return { ok: true, data: { propinaId: data.id, importe: Number(data.importe) } };
}

/**
 * Guarda el método de cobro del propio trabajador (PayPal, Revolut, Stripe link…)
 * que la vista capitán muestra como QR/link de propinas (v3 §10). La plataforma
 * no procesa ese dinero.
 */
export async function guardarMetodoCobroTrabajador(
  input: MetodoCobroInput
): Promise<ActionResult<{ metodoId: string; tipo: string; url: string }>> {
  const parsed = metodoCobroSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const { supabase, user } = await clienteAutenticado();
  if (!user) return { ok: false, error: 'Sesión no válida.' };

  const { data: perfil, error: perfilError } = await supabase
    .from('usuarios')
    .select('id')
    .eq('auth_id', user.id)
    .maybeSingle();

  if (perfilError) return { ok: false, error: perfilError.message };
  if (!perfil) return { ok: false, error: 'No se encontró tu perfil de usuario.' };

  const { tipo, url } = parsed.data;

  const { data: existente } = await supabase
    .from('metodos_cobro_trabajador')
    .select('id')
    .eq('usuario_id', perfil.id)
    .eq('tipo', tipo)
    .maybeSingle();

  if (existente) {
    const { error } = await supabase
      .from('metodos_cobro_trabajador')
      .update({ url })
      .eq('id', existente.id);

    if (error) return { ok: false, error: error.message };

    revalidatePath('/dashboard/capitan');
    return { ok: true, data: { metodoId: existente.id, tipo, url } };
  }

  const { data, error } = await supabase
    .from('metodos_cobro_trabajador')
    .insert({ usuario_id: perfil.id, tipo, url })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió el método de cobro.' };

  revalidatePath('/dashboard/capitan');

  return { ok: true, data: { metodoId: data.id, tipo, url } };
}
