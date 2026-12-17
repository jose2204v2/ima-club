'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import type { ResultadoAccion } from '@/utils/operacion';
import type { ContextoSesion } from '@/utils/sesion';
import { esMecanico, tieneTipo } from '@/utils/sesion';
import type { Json, TablesUpdate } from '@/utils/database.types';
import {
  ESTADOS_FLOTA,
  calcularCierreInventario,
  esEstadoFlota,
  resumenInventario,
  type EstadoFlota,
  type LineaInventario,
  type StockItemBase,
} from '@/utils/brief-v1';
import { importarIcsManual } from '@/utils/canales-sincronizacion';
import {
  COLUMNAS_ACUERDO_FIRMA,
  motivoBloqueoDeposito,
  type AcuerdoParaFirma,
} from '@/utils/acuerdos';

/**
 * Brief Técnico v1.0 · acciones de servidor (migración 0044).
 *
 * - Cierre de inventario del capitán (`barco_inventario_cierre`) con el cálculo
 *   `necesario − sobrante = a cargar` de `utils/brief-v1.ts`.
 * - Depósito del broker declarado por la agencia y verificado por el admin
 *   (`solicitudes_deposito_broker`).
 * - Vista mecánico: estado de flota (`barcos.estado_flota`), incidencias de
 *   flota e historial mecánico (`barco_historial_mecanico`).
 * - Importador manual de `.ics` desde `/dashboard/canales`.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador UUID inválido'
  );

const ESTADOS = ESTADOS_FLOTA.map((e) => e.valor) as [EstadoFlota, ...EstadoFlota[]];

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

function hoyISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function revalidarBrief() {
  revalidatePath('/dashboard/capitan');
  revalidatePath('/dashboard/mecanico');
  revalidatePath('/dashboard/operacion');
  revalidatePath('/dashboard/canales');
  revalidatePath('/dashboard/admin');
}

/** Empresas donde el usuario tiene membresía activa. */
function empresasPermitidas(contexto: ContextoSesion): string[] {
  return contexto.membresias.filter((m) => m.activo).map((m) => m.empresaId);
}

/** ¿Puede gestionar la flota (estado, mecánico, incidencias) de `empresaId`? */
function puedeGestionarFlota(contexto: ContextoSesion, empresaId: string): boolean {
  if (contexto.esAdminPlataforma) return true;
  const membresia = contexto.membresias.find((m) => m.activo && m.empresaId === empresaId);
  if (!membresia) return false;
  if (esMecanico(membresia.puesto) || contexto.rol === 'mecanico') return true;
  return tieneTipo(membresia, 'armador');
}

/* -------------------------------------------------------------------------- */
/* 1 · Cierre de inventario del capitán                                        */
/* -------------------------------------------------------------------------- */

const cierreInventarioSchema = z.object({
  barcoId: uuidSchema,
  reservaId: uuidSchema.optional().nullable(),
  pasajeros: z.coerce.number().int().min(0).max(2000),
  sobrantes: z.record(z.string(), z.coerce.number().min(0)).default({}),
  cargados: z.record(z.string(), z.boolean()).default({}),
  sustitutos: z.record(z.string(), z.string().trim().max(200)).default({}),
  notas: z.string().trim().max(2000).optional(),
  notasEspeciales: z.string().trim().max(2000).optional(),
});

export type CierreInventarioInput = z.input<typeof cierreInventarioSchema>;

export async function cerrarInventarioBarco(
  input: CierreInventarioInput
): Promise<
  ResultadoAccion<{
    cierreId: string;
    completo: boolean;
    porcentaje: number;
    pendientes: string[];
    total_a_cargar: number;
  }>
> {
  const parsed = cierreInventarioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const admin = createAdminClient();
  const { barcoId, reservaId, pasajeros, sobrantes, cargados, sustitutos, notas, notasEspeciales } =
    parsed.data;

  const { data: barco, error: barcoError } = await admin
    .from('barcos')
    .select('id, nombre, empresa_id')
    .eq('id', barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco) return { ok: false, error: 'Barco no encontrado.' };
  if (!barco.empresa_id) return { ok: false, error: 'El barco no tiene empresa asignada.' };

  if (!contexto.esAdminPlataforma && !empresasPermitidas(contexto).includes(barco.empresa_id)) {
    return { ok: false, error: 'No tienes acceso a este barco.' };
  }

  const { data: stock, error: stockError } = await admin
    .from('stock_paquete_base')
    .select('id, nombre, unidad, modo_calculo, cantidad_por_pasajero, cantidad_fija')
    .eq('empresa_id', barco.empresa_id)
    .eq('activo', true)
    .order('orden', { ascending: true });

  if (stockError) return { ok: false, error: stockError.message };

  const itemsStock: StockItemBase[] = (stock ?? []).map((fila) => ({
    id: fila.id,
    nombre: fila.nombre,
    unidad: fila.unidad ?? 'uds',
    modo_calculo: fila.modo_calculo === 'fijo_barco' ? 'fijo_barco' : 'por_pasajero',
    cantidad_por_pasajero: fila.cantidad_por_pasajero,
    cantidad_fija: fila.cantidad_fija,
  }));

  if (itemsStock.length === 0) {
    return { ok: false, error: 'La empresa no tiene stock de paquete base configurado.' };
  }

  const lineas: LineaInventario[] = calcularCierreInventario(itemsStock, pasajeros, sobrantes).map(
    (linea) => ({
      ...linea,
      cargado: cargados[linea.stock_id] === true || linea.a_cargar === 0,
      sustituto: sustitutos[linea.stock_id] || null,
    })
  );

  const resumen = resumenInventario(lineas);
  const sello = new Date().toISOString();

  const { data: cierre, error: cierreError } = await admin
    .from('barco_inventario_cierre')
    .insert({
      empresa_id: barco.empresa_id,
      barco_id: barco.id,
      reserva_id: reservaId ?? null,
      fecha: hoyISO(),
      pasajeros,
      items: lineas as unknown as Json,
      total_a_cargar: resumen.total_a_cargar,
      completo: resumen.completo,
      reposicion_solicitada: !resumen.completo,
      reposicion_notas: resumen.pendientes.length > 0 ? resumen.pendientes.join(', ') : null,
      notas: notas && notas.length > 0 ? notas : null,
      cerrado_por: contexto.usuarioId,
      cerrado_el: sello,
      updated_at: sello,
    })
    .select('id')
    .single();

  if (cierreError) return { ok: false, error: cierreError.message };
  if (!cierre) return { ok: false, error: 'La base de datos no devolvió el cierre.' };

  if (reservaId) {
    const parche: TablesUpdate<'reservas'> = {};
    if (notasEspeciales !== undefined) parche.notas_especiales = notasEspeciales || null;
    const sustituciones = lineas.filter((l) => l.sustituto);
    if (sustituciones.length > 0) {
      parche.sustituciones_stock = sustituciones.map((l) => ({
        stock_id: l.stock_id,
        nombre: l.nombre,
        sustituto: l.sustituto,
      }));
    }
    if (Object.keys(parche).length > 0) {
      await admin.from('reservas').update(parche).eq('id', reservaId);
    }
  }

  revalidarBrief();

  return {
    ok: true,
    data: {
      cierreId: cierre.id,
      completo: resumen.completo,
      porcentaje: resumen.porcentaje,
      pendientes: resumen.pendientes,
      total_a_cargar: resumen.total_a_cargar,
    },
  };
}

/** Marca el cierre como pendiente de reposición con una nota para el armador. */
export async function solicitarReposicionStock(input: {
  cierreId: string;
  notas: string;
}): Promise<ResultadoAccion<{ cierreId: string }>> {
  const parsed = z
    .object({ cierreId: uuidSchema, notas: z.string().trim().min(3).max(2000) })
    .safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const admin = createAdminClient();
  const { data: cierre } = await admin
    .from('barco_inventario_cierre')
    .select('id, empresa_id')
    .eq('id', parsed.data.cierreId)
    .maybeSingle();

  if (!cierre) return { ok: false, error: 'Cierre no encontrado.' };
  if (!contexto.esAdminPlataforma && !empresasPermitidas(contexto).includes(cierre.empresa_id)) {
    return { ok: false, error: 'No tienes acceso a este cierre.' };
  }

  const { error } = await admin
    .from('barco_inventario_cierre')
    .update({
      reposicion_solicitada: true,
      reposicion_notas: parsed.data.notas,
      updated_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.cierreId);

  if (error) return { ok: false, error: error.message };

  revalidarBrief();
  return { ok: true, data: { cierreId: parsed.data.cierreId } };
}

/* -------------------------------------------------------------------------- */
/* 2 · Depósito del broker (verificación del admin)                            */
/* -------------------------------------------------------------------------- */

const depositoBrokerSchema = z.object({
  reservaId: uuidSchema.optional().nullable(),
  barcoId: uuidSchema.optional().nullable(),
  clienteNombre: z.string().trim().max(160).optional(),
  importe: z.coerce.number().positive('El importe debe ser mayor que 0'),
  metodo: z.string().trim().min(2).max(60).default('efectivo'),
  referencia: z.string().trim().max(160).optional(),
  fechaCobro: z.string().trim().max(10).optional(),
});

export type DepositoBrokerInput = z.input<typeof depositoBrokerSchema>;

/**
 * 0047: un broker solo declara depósitos si tiene un acuerdo **firmado** con el
 * armador del barco que además incluya `puede_cobrar_deposito = true`. Si no se
 * identifica el barco (declaración sin reserva ni barco), basta con que alguno
 * de sus acuerdos lo autorice.
 */
async function comprobarPermisoDepositoBroker(
  admin: ReturnType<typeof createAdminClient>,
  agenciaId: string,
  reservaId: string | null,
  barcoId: string | null
): Promise<string | null> {
  let barco = barcoId;
  if (!barco && reservaId) {
    const { data: reserva } = await admin
      .from('reservas')
      .select('barco_id')
      .eq('id', reservaId)
      .maybeSingle();
    barco = reserva?.barco_id ?? null;
  }

  const { data: acuerdos } = await admin
    .from('acuerdos_agencia')
    .select(COLUMNAS_ACUERDO_FIRMA)
    .eq('agencia_id', agenciaId);

  const filas = (acuerdos ?? []) as AcuerdoParaFirma[];
  return barco ? motivoBloqueoDeposito(filas, barco) : motivoBloqueoDeposito(filas);
}

export async function registrarDepositoBroker(
  input: DepositoBrokerInput
): Promise<ResultadoAccion<{ solicitudId: string; estado: string }>> {
  const parsed = depositoBrokerSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contexto.empresaActivaId) {
    return { ok: false, error: 'Selecciona una empresa activa antes de declarar el depósito.' };
  }

  const empresa = contexto.empresaActiva;
  const esAgencia = empresa ? tieneTipo(empresa, 'agencia') : false;
  if (!contexto.esAdminPlataforma && !esAgencia) {
    return {
      ok: false,
      error: 'Solo la agencia (broker) o el administrador pueden declarar el depósito.',
    };
  }

  const admin = createAdminClient();
  if (!contexto.esAdminPlataforma) {
    const bloqueo = await comprobarPermisoDepositoBroker(
      admin,
      contexto.empresaActivaId,
      parsed.data.reservaId ?? null,
      parsed.data.barcoId ?? null
    );
    if (bloqueo) return { ok: false, error: bloqueo };
  }

  const { data, error } = await admin
    .from('solicitudes_deposito_broker')
    .insert({
      empresa_id: contexto.empresaActivaId,
      agencia_id: esAgencia ? contexto.empresaActivaId : null,
      reserva_id: parsed.data.reservaId ?? null,
      barco_id: parsed.data.barcoId ?? null,
      cliente_nombre: parsed.data.clienteNombre || null,
      importe: parsed.data.importe,
      metodo: parsed.data.metodo,
      referencia: parsed.data.referencia || null,
      fecha_cobro: parsed.data.fechaCobro || hoyISO(),
      estado: 'pendiente_verificacion_admin',
      created_by: contexto.usuarioId,
    })
    .select('id, estado')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la solicitud.' };

  revalidarBrief();
  return { ok: true, data: { solicitudId: data.id, estado: data.estado } };
}

const verificacionDepositoSchema = z.object({
  solicitudId: uuidSchema,
  decision: z.enum(['aprobada', 'rechazada']),
  saldoRecalculado: z.coerce.number().min(0).optional().nullable(),
  motivoRechazo: z.string().trim().max(500).optional(),
});

export type VerificacionDepositoInput = z.input<typeof verificacionDepositoSchema>;

/** Admin de plataforma verifica (o rechaza) el depósito declarado por el broker. */
export async function verificarDepositoBroker(
  input: VerificacionDepositoInput
): Promise<ResultadoAccion<{ solicitudId: string; estado: string }>> {
  const parsed = verificacionDepositoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo el administrador de plataforma verifica los depósitos.' };
  }

  if (parsed.data.decision === 'rechazada' && !parsed.data.motivoRechazo) {
    return { ok: false, error: 'Indica el motivo del rechazo.' };
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from('solicitudes_deposito_broker')
    .update({
      estado: parsed.data.decision,
      saldo_recalculado: parsed.data.saldoRecalculado ?? null,
      motivo_rechazo: parsed.data.decision === 'rechazada' ? parsed.data.motivoRechazo : null,
      verificado_por: contexto.usuarioId,
      verificado_el: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', parsed.data.solicitudId)
    .select('id, estado')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la solicitud.' };

  revalidarBrief();
  return { ok: true, data: { solicitudId: data.id, estado: data.estado } };
}

/* -------------------------------------------------------------------------- */
/* 3 · Vista mecánico: estado de flota e incidencias                           */
/* -------------------------------------------------------------------------- */

const estadoFlotaSchema = z.object({
  barcoId: uuidSchema,
  estado: z.enum(ESTADOS),
  notas: z.string().trim().max(600).optional(),
});

export type EstadoFlotaInput = z.input<typeof estadoFlotaSchema>;

/** Cambia `barcos.estado_flota` (operativo / en_mantenimiento / fuera_de_servicio). */
export async function actualizarEstadoFlota(
  input: EstadoFlotaInput
): Promise<ResultadoAccion<{ barcoId: string; estado: EstadoFlota }>> {
  const parsed = estadoFlotaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };
  if (!esEstadoFlota(parsed.data.estado)) {
    return { ok: false, error: 'Estado de flota no válido.' };
  }

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const admin = createAdminClient();
  const { data: barco } = await admin
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  if (!barco) return { ok: false, error: 'Barco no encontrado.' };
  if (!barco.empresa_id) return { ok: false, error: 'El barco no tiene empresa asignada.' };
  if (!puedeGestionarFlota(contexto, barco.empresa_id)) {
    return { ok: false, error: 'No tienes permiso para cambiar el estado de esta flota.' };
  }

  const { error } = await admin
    .from('barcos')
    .update({
      estado_flota: parsed.data.estado,
      estado_flota_notas: parsed.data.notas || null,
      estado_flota_desde: new Date().toISOString(),
    })
    .eq('id', barco.id);

  if (error) return { ok: false, error: error.message };

  revalidarBrief();
  return { ok: true, data: { barcoId: barco.id, estado: parsed.data.estado } };
}

const TIPOS_FLOTA = ['averia', 'meteorologia', 'no_show', 'retraso_cliente', 'otro'] as const;

const incidenciaFlotaSchema = z.object({
  barcoId: uuidSchema,
  reservaId: uuidSchema.optional().nullable(),
  tipo: z.enum(TIPOS_FLOTA).default('averia'),
  descripcion: z.string().trim().min(5, 'Describe la incidencia (mínimo 5 caracteres)').max(2000),
});

export type IncidenciaFlotaInput = z.input<typeof incidenciaFlotaSchema>;

/** El mecánico (o el armador) abre una incidencia de flota sin reserva asociada. */
export async function registrarIncidenciaFlota(
  input: IncidenciaFlotaInput
): Promise<ResultadoAccion<{ incidenciaId: string }>> {
  const parsed = incidenciaFlotaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const admin = createAdminClient();
  const { data: barco } = await admin
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  if (!barco) return { ok: false, error: 'Barco no encontrado.' };
  if (!barco.empresa_id) return { ok: false, error: 'El barco no tiene empresa asignada.' };
  if (!puedeGestionarFlota(contexto, barco.empresa_id)) {
    return { ok: false, error: 'No tienes permiso sobre la flota de este barco.' };
  }

  const { data, error } = await admin
    .from('incidencias')
    .insert({
      reservation_id: parsed.data.reservaId ?? null,
      usuario_id: contexto.usuarioId,
      description: parsed.data.descripcion,
      tipo: parsed.data.tipo,
      es_fuerza_mayor: parsed.data.tipo === 'meteorologia',
      resolucion: 'pendiente',
      status: 'abierta',
      barco_id: barco.id,
      origen: 'flota',
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió la incidencia.' };

  revalidarBrief();
  return { ok: true, data: { incidenciaId: data.id } };
}

const cierreMecanicoSchema = z.object({
  incidenciaId: uuidSchema,
  titulo: z.string().trim().min(3, 'Indica un título para el historial').max(180),
  detalle: z.string().trim().max(2000).optional(),
  coste: z.coerce.number().min(0).optional().nullable(),
  mediaUrls: z.array(z.string().trim().url()).max(8).optional().default([]),
  estadoFlota: z.enum(ESTADOS).optional(),
});

export type CierreMecanicoInput = z.input<typeof cierreMecanicoSchema>;

/**
 * Cierra la incidencia (`status = 'resuelta'`, `cerrada_el`, `coste_reparacion`)
 * y la archiva en `barco_historial_mecanico` con sus fotos y coste.
 */
export async function cerrarIncidenciaMecanica(
  input: CierreMecanicoInput
): Promise<ResultadoAccion<{ incidenciaId: string; historialId: string }>> {
  const parsed = cierreMecanicoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const admin = createAdminClient();
  const { data: incidencia } = await admin
    .from('incidencias')
    .select('id, barco_id, reservation_id, tipo, description, status')
    .eq('id', parsed.data.incidenciaId)
    .maybeSingle();

  if (!incidencia) return { ok: false, error: 'Incidencia no encontrada.' };
  if (incidencia.status === 'resuelta') {
    return { ok: false, error: 'La incidencia ya está cerrada.' };
  }

  const barcoId = incidencia.barco_id;
  let empresaId: string | null = null;
  if (barcoId) {
    const { data: barco } = await admin
      .from('barcos')
      .select('empresa_id')
      .eq('id', barcoId)
      .maybeSingle();
    empresaId = barco?.empresa_id ?? null;
  }
  if (!barcoId || !empresaId) {
    return { ok: false, error: 'La incidencia no está vinculada a un barco de la flota.' };
  }
  if (!puedeGestionarFlota(contexto, empresaId)) {
    return { ok: false, error: 'No tienes permiso sobre la flota de este barco.' };
  }

  const sello = new Date().toISOString();
  const { error: incidenciaError } = await admin
    .from('incidencias')
    .update({
      status: 'resuelta',
      resolved_by: contexto.usuarioId,
      cerrada_el: sello,
      coste_reparacion: parsed.data.coste ?? null,
      updated_at: sello,
    })
    .eq('id', incidencia.id);

  if (incidenciaError) return { ok: false, error: incidenciaError.message };

  const { data: historial, error: historialError } = await admin
    .from('barco_historial_mecanico')
    .insert({
      empresa_id: empresaId,
      barco_id: barcoId,
      incidencia_id: incidencia.id,
      tipo: incidencia.tipo,
      titulo: parsed.data.titulo,
      detalle: parsed.data.detalle || incidencia.description || null,
      media_urls: (parsed.data.mediaUrls ?? []) as unknown as Json,
      coste: parsed.data.coste ?? null,
      creado_por: contexto.usuarioId,
    })
    .select('id')
    .single();

  if (historialError) return { ok: false, error: historialError.message };
  if (!historial) return { ok: false, error: 'La base de datos no devolvió el historial.' };

  if (parsed.data.estadoFlota) {
    await admin
      .from('barcos')
      .update({ estado_flota: parsed.data.estadoFlota, estado_flota_desde: sello })
      .eq('id', barcoId);
  }

  revalidarBrief();
  return { ok: true, data: { incidenciaId: incidencia.id, historialId: historial.id } };
}

/* -------------------------------------------------------------------------- */
/* 4 · Importador manual de `.ics` desde /dashboard/canales                     */
/* -------------------------------------------------------------------------- */

const icsManualSchema = z.object({
  barcoId: uuidSchema,
  plataforma: z.string().trim().min(2, 'Indica la plataforma de origen').max(80),
  texto: z.string().trim().min(20, 'Pega el contenido del archivo .ics').max(400_000),
});

export type IcsManualInput = z.input<typeof icsManualSchema>;

export async function importarIcsDesdeCanales(
  input: IcsManualInput
): Promise<ResultadoAccion<{ eventos: number; bloqueos: number; omitidos: number }>> {
  const parsed = icsManualSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };
  if (!contexto.empresaActivaId) {
    return { ok: false, error: 'Selecciona una empresa activa antes de importar.' };
  }

  const empresa = contexto.empresaActiva;
  if (!contexto.esAdminPlataforma && !(empresa && tieneTipo(empresa, 'armador'))) {
    return { ok: false, error: 'Solo el armador o el administrador pueden importar calendarios.' };
  }

  const admin = createAdminClient();
  const { data: barco } = await admin
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  if (!barco) return { ok: false, error: 'Barco no encontrado.' };
  if (!barco.empresa_id) return { ok: false, error: 'El barco no tiene empresa asignada.' };
  if (!contexto.esAdminPlataforma && barco.empresa_id !== contexto.empresaActivaId) {
    return { ok: false, error: 'El barco no pertenece a la empresa activa.' };
  }

  const resultado = await importarIcsManual(admin, {
    empresaId: barco.empresa_id,
    barcoId: barco.id,
    plataforma: parsed.data.plataforma,
    texto: parsed.data.texto,
  });

  revalidarBrief();
  revalidatePath('/dashboard/calendar');

  if (resultado.eventos === 0) {
    return { ok: false, error: resultado.error ?? 'No se pudo importar ningún evento.' };
  }

  return {
    ok: true,
    data: {
      eventos: resultado.eventos,
      bloqueos: resultado.bloqueos,
      omitidos: resultado.omitidos,
    },
  };
}






