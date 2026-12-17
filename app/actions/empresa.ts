'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import {
  ERROR_PUESTO_SIN_PERMISO,
  contextoPuedeMutarFinanzas,
  esTripulacion,
  permisoActivo,
  tieneTipo,
} from '@/utils/sesion';
import { asegurarMembresia, crearOEncontrarUsuario, rolDesdePuesto } from '@/utils/altas';
import { esTelefonoInternacionalValido, limpiarTelefono } from '@/utils/telefonos';
import { resolverCredencialesMeta } from '@/utils/meta-whatsapp';
import { cifrarSecreto, descifrarSecretoSeguro } from '@/utils/crypto';
import { validarPasswordSegura } from '@/utils/passwords';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Acciones de gestión por empresa activa (v3 §3.1–§3.3):
 *   * productos propios de la agencia (villas y packs, §9.2)
 *   * acuerdos armador ↔ agencia (comisión y base comisionable, §7)
 *   * activación/desactivación de trabajadores (§3.2)
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const productoSchema = z.object({
  nombre: z.string().trim().min(2, 'El nombre es obligatorio').max(120),
  tipo: z.enum(['villa', 'pack', 'servicio']),
  precio: z.number().min(0, 'El precio no puede ser negativo').max(1_000_000),
  visibilidad: z.enum(['solo_agencia', 'publico']),
});

const acuerdosSchema = z.object({
  acuerdoId: uuidSchema,
  pctComision: z.number().min(0, 'El porcentaje no puede ser negativo').max(100),
  baseComisionable: z.enum(['solo_barco', 'barco_capitan_combustible_iva']),
});

const membresiaSchema = z.object({
  membresiaId: uuidSchema,
  activo: z.boolean(),
});

export type NuevoProductoInput = z.input<typeof productoSchema>;
export type AcuerdoInput = z.input<typeof acuerdosSchema>;
export type MembresiaEstadoInput = z.input<typeof membresiaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Crea un producto propio de la agencia activa (villa, pack o servicio). */
export async function crearProductoAgencia(
  input: NuevoProductoInput
): Promise<ResultadoAccion<{ productoId: string }>> {
  const parsed = productoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa || !tieneTipo(empresa, 'agencia')) {
    return { ok: false, error: 'Solo una agencia puede crear productos propios.' };
  }
  if (empresa.permisos?.crear_productos === false) {
    return { ok: false, error: 'Tu usuario no tiene permiso para crear productos.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('productos_agencia')
    .insert({
      agencia_id: empresa.empresaId,
      nombre: parsed.data.nombre,
      tipo: parsed.data.tipo,
      precio: parsed.data.precio,
      visibilidad: parsed.data.visibilidad,
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió el producto.' };

  revalidatePath('/dashboard/productos');

  return { ok: true, data: { productoId: data.id } };
}

/** Actualiza la comisión de un acuerdo del armador activo (v3 §7). */
export async function actualizarAcuerdo(
  input: AcuerdoInput
): Promise<ResultadoAccion<{ acuerdoId: string }>> {
  const parsed = acuerdosSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { acuerdoId, pctComision, baseComisionable } = parsed.data;

  // Fase 8: el porcentaje de comisión es un dato financiero del acuerdo.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const { data: acuerdo, error: acuerdoError } = await supabase
    .from('acuerdos_agencia')
    .select('id, armador_id')
    .eq('id', acuerdoId)
    .maybeSingle();

  if (acuerdoError) return { ok: false, error: acuerdoError.message };
  if (!acuerdo) return { ok: false, error: 'No tienes acceso a este acuerdo.' };

  const esArmador = contexto.membresias.some((m) => m.empresaId === acuerdo.armador_id);
  if (!esArmador && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo el armador puede modificar las condiciones del acuerdo.' };
  }

  const { error } = await supabase
    .from('acuerdos_agencia')
    .update({ pct_comision: pctComision, base_comisionable: baseComisionable })
    .eq('id', acuerdoId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/acuerdos');

  return { ok: true, data: { acuerdoId } };
}

const comisionAcuerdoSchema = z.object({ barcoId: uuidSchema });

export type ComisionAcuerdoInput = z.input<typeof comisionAcuerdoSchema>;

export type ComisionAcuerdoVigente = {
  acuerdoId: string;
  pctComision: number;
  baseComisionable: string | null;
};

/**
 * Comisión por defecto del acuerdo vigente entre la agencia activa y el armador
 * del barco seleccionado (v3 §7). Vista previa interna del alta de propuestas:
 * solo lee el acuerdo, no guarda nada y nunca se expone en `/client/[id]`.
 */
export async function consultarComisionAcuerdo(
  input: ComisionAcuerdoInput
): Promise<ResultadoAccion<ComisionAcuerdoVigente | null>> {
  const parsed = comisionAcuerdoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const agenciaId = contexto.empresaActivaId;
  if (!agenciaId) return { ok: true, data: null };

  const supabase = await createClient();
  const { data: barco, error: barcoError } = await supabase
    .from('barcos')
    .select('id, empresa_id')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  if (barcoError) return { ok: false, error: barcoError.message };
  if (!barco?.empresa_id) return { ok: true, data: null };

  const { data: acuerdo, error: acuerdoError } = await supabase
    .from('acuerdos_agencia')
    .select('id, pct_comision, base_comisionable')
    .eq('agencia_id', agenciaId)
    .eq('armador_id', barco.empresa_id)
    .limit(1)
    .maybeSingle();

  if (acuerdoError) return { ok: false, error: acuerdoError.message };
  if (!acuerdo || acuerdo.pct_comision === null) return { ok: true, data: null };

  return {
    ok: true,
    data: {
      acuerdoId: acuerdo.id,
      pctComision: Number(acuerdo.pct_comision),
      baseComisionable: acuerdo.base_comisionable,
    },
  };
}

/** Activa o desactiva la membresía de un trabajador de la empresa activa. */
export async function cambiarActivoMembresia(
  input: MembresiaEstadoInput
): Promise<ResultadoAccion<{ membresiaId: string; activo: boolean }>> {
  const parsed = membresiaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { membresiaId, activo } = parsed.data;

  const { data: membresia, error: membresiaError } = await supabase
    .from('membresias')
    .select('id, usuario_id, empresa_id')
    .eq('id', membresiaId)
    .maybeSingle();

  if (membresiaError) return { ok: false, error: membresiaError.message };
  if (!membresia) return { ok: false, error: 'Membresía no encontrada.' };

  const esMiEmpresa = contexto.membresias.some((m) => m.empresaId === membresia.empresa_id);
  if (!esMiEmpresa && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'No puedes modificar trabajadores de otra empresa.' };
  }
  if (membresia.usuario_id === contexto.usuarioId) {
    return { ok: false, error: 'No puedes desactivar tu propia membresía.' };
  }

  const { error } = await supabase
    .from('membresias')
    .update({ activo })
    .eq('id', membresiaId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/trabajadores');

  return { ok: true, data: { membresiaId, activo } };
}

const urlFotoSchema = z
  .string()
  .trim()
  .max(1024, 'La URL de la foto es demasiado larga')
  .refine(
    (valor) => valor === '' || /^https?:\/\//i.test(valor),
    'La foto debe ser una URL válida del almacenamiento'
  )
  .nullable();

const perfilFotoSchema = z.object({
  avatarUrl: urlFotoSchema,
  nombre: z.string().trim().max(80, 'El nombre es demasiado largo').optional(),
  apellidos: z.string().trim().max(120, 'Los apellidos son demasiado largos').optional(),
});

export type PerfilFotoInput = z.input<typeof perfilFotoSchema>;

/**
 * Foto de perfil profesional del usuario autenticado (Fase 5, v3 §3.2–§3.3).
 *
 * Guarda `usuarios.avatar_url` (URL pública del bucket `avatares`) y, si llegan,
 * el nombre y los apellidos del perfil (`first_name` / `last_name`, las columnas
 * de nombre completo de `usuarios`). El RLS de `usuarios` solo permite editar la
 * fila propia, así que basta el cliente de servidor con cookies: no se usa la
 * service role. `revalidatePath` del layout refresca el avatar del shell.
 */
export async function actualizarAvatarPerfil(
  input: PerfilFotoInput
): Promise<ResultadoAccion<{ avatarUrl: string | null }>> {
  const parsed = perfilFotoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const avatarUrl =
    parsed.data.avatarUrl && parsed.data.avatarUrl !== '' ? parsed.data.avatarUrl : null;

  const cambios: { avatar_url: string | null; first_name?: string; last_name?: string | null } = {
    avatar_url: avatarUrl,
  };

  if (parsed.data.nombre) cambios.first_name = parsed.data.nombre;
  if (typeof parsed.data.apellidos === 'string') {
    cambios.last_name = parsed.data.apellidos === '' ? null : parsed.data.apellidos;
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('usuarios')
    .update(cambios)
    .eq('id', contexto.usuarioId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard', 'layout');
  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard/trabajadores');

  return { ok: true, data: { avatarUrl } };
}

/**
 * Guarda el idioma del usuario autenticado (Fase 12).
 */
export async function guardarIdiomaUsuario(
  idioma: 'es' | 'en'
): Promise<ResultadoAccion<{ idioma: 'es' | 'en' }>> {
  const parsed = z.enum(['es', 'en']).safeParse(idioma);
  if (!parsed.success) return { ok: false, error: 'Idioma inválido.' };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const supabase = await createClient();
  const { error } = await supabase
    .from('usuarios')
    .update({ idioma: parsed.data })
    .eq('id', contexto.usuarioId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard', 'layout');
  return { ok: true, data: { idioma: parsed.data } };
}

const tramoSchema = z.object({
  diasAntes: z.number().int().min(0, 'Los días no pueden ser negativos').max(365),
  porcentaje: z.number().min(0).max(100),
});

const politicaSchema = z.object({
  tramos: z.array(tramoSchema).min(1, 'Añade al menos un tramo de cancelación').max(8),
  causas: z.array(z.string().trim().min(2, 'Causa demasiado corta').max(40)).max(10),
  textoCliente: z.string().trim().max(600).optional(),
});

const documentoSchema = z.object({
  usuarioId: uuidSchema,
  tipo: z.enum(['Titulación náutica', 'Certificado médico', 'Seguro']),
  caducaEl: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La caducidad debe tener formato YYYY-MM-DD'),
  archivo: z.string().trim().max(300, 'La URL del archivo es demasiado larga').optional(),
});

const diasLibresSchema = z
  .object({
    usuarioId: uuidSchema,
    fechaDesde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha desde inválida'),
    fechaHasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha hasta inválida'),
  })
  .refine((datos) => datos.fechaHasta >= datos.fechaDesde, {
    message: 'La fecha final no puede ser anterior a la inicial',
    path: ['fechaHasta'],
  });

const diasLibresIdSchema = z.object({ diasLibresId: uuidSchema });

export type PoliticaCancelacionInput = z.input<typeof politicaSchema>;
export type DocumentoTrabajadorInput = z.input<typeof documentoSchema>;
export type DiasLibresInput = z.input<typeof diasLibresSchema>;

/** Guarda los tramos y causas de fuerza mayor de la empresa activa (v3 §8). */
export async function guardarPoliticaCancelacion(
  input: PoliticaCancelacionInput
): Promise<ResultadoAccion<{ empresaId: string }>> {
  const parsed = politicaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  // Fase 8: la política de cancelación mueve dinero en los reembolsos.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const supabase = await createClient();

  const tramos = [...parsed.data.tramos]
    .sort((a, b) => b.diasAntes - a.diasAntes)
    .map((tramo) => ({ dias_antes: tramo.diasAntes, pct_reembolso: tramo.porcentaje }));

  const { data: existente } = await supabase
    .from('politicas_cancelacion')
    .select('id')
    .eq('empresa_id', empresa.empresaId)
    .maybeSingle();

  const valores = {
    empresa_id: empresa.empresaId,
    tramos,
    causas_fuerza_mayor: parsed.data.causas,
    texto_cliente:
      parsed.data.textoCliente && parsed.data.textoCliente !== '' ? parsed.data.textoCliente : null,
  };

  const { error } = existente
    ? await supabase.from('politicas_cancelacion').update(valores).eq('id', existente.id)
    : await supabase.from('politicas_cancelacion').insert(valores);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard/reservations');

  return { ok: true, data: { empresaId: empresa.empresaId } };
}

/** Registra o renueva un documento del trabajador (v3 §3.2). */
export async function registrarDocumentoTrabajador(
  input: DocumentoTrabajadorInput
): Promise<ResultadoAccion<{ documentoId: string }>> {
  const parsed = documentoSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  const supabase = await createClient();
  const { usuarioId, tipo, caducaEl, archivo } = parsed.data;

  const { data: membresia } = await supabase
    .from('membresias')
    .select('id')
    .eq('usuario_id', usuarioId)
    .eq('empresa_id', empresa.empresaId)
    .eq('activo', true)
    .maybeSingle();

  if (!membresia) {
    return { ok: false, error: 'Ese trabajador no tiene una membresía activa en tu empresa.' };
  }

  const { data, error } = await supabase
    .from('documentos_trabajador')
    .insert({
      membresia_id: membresia.id,
      usuario_id: usuarioId,
      tipo,
      caduca_el: caducaEl,
      archivo: archivo && archivo !== '' ? archivo : null,
    })
    .select('id')
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: 'La base de datos no devolvió el documento.' };

  revalidatePath('/dashboard/trabajadores');

  return { ok: true, data: { documentoId: data.id } };
}

/** Asigna días libres a un trabajador de la empresa activa (v3 §3.2). */
export async function asignarDiasLibres(
  input: DiasLibresInput
): Promise<ResultadoAccion<{ diasLibresId: string }>> {
  const parsed = diasLibresSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  const supabase = await createClient();
  const { usuarioId, fechaDesde, fechaHasta } = parsed.data;

  const { data: membresia } = await supabase
    .from("membresias")
    .select("id")
    .eq("usuario_id", usuarioId)
    .eq("empresa_id", empresa.empresaId)
    .eq("activo", true)
    .maybeSingle();

  if (!membresia) {
    return { ok: false, error: "Ese trabajador no tiene una membresía activa en tu empresa." };
  }

  const { data, error } = await supabase
    .from("dias_libres")
    .insert({
      usuario_id: usuarioId,
      empresa_id: empresa.empresaId,
      fecha_desde: fechaDesde,
      fecha_hasta: fechaHasta,
    })
    .select("id")
    .single();

  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "La base de datos no devolvió los días libres." };

  revalidatePath("/dashboard/trabajadores");

  return { ok: true, data: { diasLibresId: data.id } };
}

/** Elimina un periodo de días libres de la empresa activa. */
export async function eliminarDiasLibres(
  input: z.input<typeof diasLibresIdSchema>
): Promise<ResultadoAccion<{ diasLibresId: string }>> {
  const parsed = diasLibresIdSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: "Sesión no válida." };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: "No tienes una empresa activa." };

  const supabase = await createClient();
  const { diasLibresId } = parsed.data;

  const { error } = await supabase
    .from("dias_libres")
    .delete()
    .eq("id", diasLibresId)
    .eq("empresa_id", empresa.empresaId);

  if (error) return { ok: false, error: error.message };

  revalidatePath("/dashboard/trabajadores");

  return { ok: true, data: { diasLibresId } };
}

/**
 * Alta de un colaborador (capitán, marinero/azafata, comercial…) en la empresa
 * activa, sin pasar por SQL (Fase 4, v3 §3.2).
 *
 * El coordinador de cualquier empresa puede invitar a su equipo: se crea el
 * usuario en Auth con la service role, se asegura su perfil y se vincula la
 * membresía N:M en **su propia empresa** con puesto y permisos. Si el email ya
 * existía se reutiliza el usuario y solo se añade la nueva membresía.
 */
const colaboradorSchema = z.object({
  email: z
    .string()
    .trim()
    .min(5, 'El email es obligatorio')
    .max(160, 'El email es demasiado largo')
    .refine((valor) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor), 'El email no es válido'),
  password: z
    .string()
    .min(10, 'La contraseña debe tener al menos 10 caracteres')
    .max(72, 'La contraseña es demasiado larga'),
  nombre: z.string().trim().min(2, 'El nombre es obligatorio').max(120),
  apellidos: z.string().trim().max(160).optional().default(''),
  puesto: z.enum([
    'capitán',
    'marinero/azafata',
    'coordinador de oficina',
    'comercial',
    'mantenimiento/limpieza',
    'personal de servicio',
  ]),
  permisos: z.record(z.string(), z.boolean()).optional().default({}),
});

export type ColaboradorInput = z.input<typeof colaboradorSchema>;

export async function invitarOCrearColaboradorEmpresa(
  input: ColaboradorInput
): Promise<ResultadoAccion<{ usuarioId: string; membresiaId: string; creado: boolean }>> {
  const parsed = colaboradorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  if (esTripulacion(empresa.puesto)) {
    return { ok: false, error: 'La tripulación no puede dar de alta personal.' };
  }
  if (!permisoActivo(empresa, 'asignar_trabajadores')) {
    return { ok: false, error: 'Tu usuario no tiene permiso para gestionar trabajadores.' };
  }
  // Fase 8: dar de alta personal crea usuarios de Auth con la service role.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }

  const password = validarPasswordSegura(parsed.data.password);
  if (!password.ok) return { ok: false, error: password.error };

  const usuario = await crearOEncontrarUsuario({
    email: parsed.data.email,
    password: parsed.data.password,
    nombre: parsed.data.nombre,
    apellidos: parsed.data.apellidos,
    rol: rolDesdePuesto(parsed.data.puesto),
  });

  if (!usuario.ok) return { ok: false, error: usuario.error };

  const membresia = await asegurarMembresia({
    usuarioId: usuario.data.usuarioId,
    empresaId: empresa.empresaId,
    puesto: parsed.data.puesto,
    permisos: parsed.data.permisos,
  });

  if (!membresia.ok) return { ok: false, error: membresia.error };

  revalidatePath('/dashboard/trabajadores');

  return {
    ok: true,
    data: {
      usuarioId: usuario.data.usuarioId,
      membresiaId: membresia.data.membresiaId,
      creado: usuario.data.creado,
    },
  };
}

const contactoAgenciaSchema = z.object({
  whatsappComercial: z
    .string()
    .trim()
    .max(40, 'El número de WhatsApp es demasiado largo')
    .refine(
      (valor) => valor === '' || esTelefonoInternacionalValido(valor),
      'Escribe el WhatsApp con prefijo internacional (7 a 20 caracteres, p. ej. +34 600 000 000)'
    )
    .optional()
    .default(''),
  plantillaBienvenida: z
    .string()
    .trim()
    .max(600, 'La plantilla de bienvenida es demasiado larga')
    .optional()
    .default(''),
  // Meta WhatsApp Cloud API (Bloque 3). Todos opcionales: si la agencia no los
  // configura se usan las variables de entorno globales de la plataforma.
  metaPhoneNumberId: z
    .string()
    .trim()
    .max(60, 'El Phone Number ID es demasiado largo')
    .optional()
    .default(''),
  metaWhatsappToken: z
    .string()
    .trim()
    .max(600, 'El token de Meta es demasiado largo')
    .optional()
    .default(''),
  metaTemplateBienvenida: z
    .string()
    .trim()
    .max(120, 'El nombre de la plantilla es demasiado largo')
    .optional()
    .default(''),
  /** Borra el token guardado (para desconectar la API de Meta). */
  eliminarMetaToken: z.boolean().optional().default(false),
  // Resend por empresa (Fase 10). La API key se guarda **cifrada** y nunca
  // vuelve al navegador; el remitente verificado manda sobre `email_from`.
  resendApiKey: z
    .string()
    .trim()
    .max(400, 'La API key de Resend es demasiado larga')
    .optional()
    .default(''),
  resendFromEmail: z
    .string()
    .trim()
    .max(320, 'El remitente de Resend es demasiado largo')
    .refine(
      (valor) => valor === '' || /^[^@\s<>]+@[^@\s<>]+\.[^@\s<>]+$/.test(valor),
      'Escribe un email remitente válido (p. ej. reservas@tuagencia.com)'
    )
    .optional()
    .default(''),
  /** Borra la API key guardada (vuelve a la clave global del entorno). */
  eliminarResendKey: z.boolean().optional().default(false),
});

export type ContactoAgenciaInput = z.input<typeof contactoAgenciaSchema>;

/**
 * WhatsApp comercial y mensaje de bienvenida de la agencia (Bloque 1).
 *
 * `empresas.whatsapp_comercial` es el destino del botón «WhatsApp Directo» del
 * portal `/client/[id]` y `empresas.plantilla_bienvenida_lead` el texto con el
 * que la agencia abre la conversación con un lead nuevo. El número se guarda en
 * formato internacional `+<prefijo><dígitos>` (sin espacios) y el RLS de
 * `empresas` limita la escritura a la propia empresa.
 */
export async function guardarContactoAgencia(
  input: ContactoAgenciaInput
): Promise<
  ResultadoAccion<{
    empresaId: string;
    whatsappComercial: string | null;
    metaPhoneNumberId: string | null;
  }>
> {
  const parsed = contactoAgenciaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  // Fase 8: el puesto debe autorizar la mutación (nunca comercial ni tripulación).
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }
  if (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo una agencia puede definir su WhatsApp comercial.' };
  }

  const whatsappLimpio = limpiarTelefono(parsed.data.whatsappComercial);
  const whatsappComercial = whatsappLimpio === '' ? null : whatsappLimpio;
  const plantilla = parsed.data.plantillaBienvenida.trim();
  const metaPhoneNumberId = parsed.data.metaPhoneNumberId.trim();
  const metaTemplate = parsed.data.metaTemplateBienvenida.trim();
  const metaToken = parsed.data.metaWhatsappToken.trim();

  // Fase 8: el token de Meta se guarda **cifrado** con AES-256-GCM. Si el
  // servidor no tiene clave de cifrado se avisa en vez de guardar el secreto en
  // claro (los tokens legacy ya guardados se siguen leyendo).
  let metaTokenCifrado: string | null = null;
  if (metaToken !== '') {
    try {
      metaTokenCifrado = cifrarSecreto(metaToken);
    } catch (fallo) {
      return {
        ok: false,
        error:
          fallo instanceof Error
            ? fallo.message
            : 'No se pudo cifrar el token de Meta en el servidor.',
      };
    }
  }

  // Fase 10: la API key de Resend se guarda **cifrada** igual que el token de
  // Meta. Si el servidor no tiene clave de cifrado se avisa en vez de guardar
  // el secreto en claro.
  const resendKey = parsed.data.resendApiKey.trim();
  const resendFromEmail = parsed.data.resendFromEmail.trim();
  let resendKeyCifrada: string | null = null;
  if (resendKey !== '') {
    try {
      resendKeyCifrada = cifrarSecreto(resendKey);
    } catch (fallo) {
      return {
        ok: false,
        error:
          fallo instanceof Error
            ? fallo.message
            : 'No se pudo cifrar la API key de Resend en el servidor.',
      };
    }
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from('empresas')
    .update({
      whatsapp_comercial: whatsappComercial,
      plantilla_bienvenida_lead: plantilla === '' ? null : plantilla,
      meta_phone_number_id: metaPhoneNumberId === '' ? null : metaPhoneNumberId,
      meta_template_bienvenida: metaTemplate === '' ? null : metaTemplate,
      // El token solo se sobrescribe cuando la agencia escribe uno nuevo (y
      // siempre cifrado): puede cambiar el número o la plantilla sin volver a
      // pegar el secreto.
      ...(metaTokenCifrado ? { meta_whatsapp_token: metaTokenCifrado } : {}),
      ...(parsed.data.eliminarMetaToken ? { meta_whatsapp_token: null } : {}),
      // Resend (Fase 10): la key solo se sobrescribe cuando la agencia escribe
      // una nueva (cifrada); el remitente se guarda tal cual (NULL si vacío).
      resend_from_email: resendFromEmail === '' ? null : resendFromEmail,
      ...(resendKeyCifrada ? { resend_api_key: resendKeyCifrada } : {}),
      ...(parsed.data.eliminarResendKey ? { resend_api_key: null } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', empresa.empresaId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard/leads');

  return {
    ok: true,
    data: { empresaId: empresa.empresaId, whatsappComercial, metaPhoneNumberId: metaPhoneNumberId || null },
  };
}

/** Configuración de contacto/Meta que consume `/dashboard/config`. */
export type ContactoAgenciaActual = {
  empresaId: string;
  empresaNombre: string;
  whatsappComercial: string | null;
  plantillaBienvenida: string | null;
  metaPhoneNumberId: string | null;
  metaTemplateBienvenida: string | null;
  /** ¿Hay token guardado? El secreto nunca viaja al navegador. */
  /** THE TRIBE 0036: `simple` oculta Meta/Resend en Configuración. */
  nivelAgente: 'vip' | 'simple';
  tieneMetaToken: boolean;
  /** El token guardado no se pudo descifrar (clave de cifrado rotada). */
  tokenIlegibleMeta: boolean;
  /** De dónde saldrán las credenciales al enviar el WhatsApp de bienvenida. */
  origenCredencialesMeta: 'agencia' | 'entorno' | 'sin_configurar';
  // Resend por empresa (Fase 10). La key **nunca** viaja al navegador.
  resendFromEmail: string | null;
  /** ¿Hay API key de Resend guardada (cifrada)? */
  tieneResendKey: boolean;
  /** La key guardada no se pudo descifrar (clave de cifrado rotada). */
  resendKeyIlegible: boolean;
  /** De dónde saldrá la API key al enviar el correo transaccional. */
  origenResend: 'agencia' | 'entorno' | 'sin_configurar';
};

/**
 * Lee la configuración de contacto de la agencia activa (Bloque 3).
 *
 * Devuelve el WhatsApp comercial, la plantilla de bienvenida y los campos de
 * Meta Cloud API **sin el token**: el navegador solo sabe si existe
 * (`tieneMetaToken`) y qué credenciales se usarán (`origenCredencialesMeta`).
 */
export async function obtenerContactoAgencia(): Promise<ResultadoAccion<ContactoAgenciaActual>> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  if (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo una agencia tiene contacto comercial.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('empresas')
    .select(
      'nombre, whatsapp_comercial, plantilla_bienvenida_lead, meta_phone_number_id, meta_whatsapp_token, meta_template_bienvenida, resend_api_key, resend_from_email'
    )
    .eq('id', empresa.empresaId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };

  const credenciales = resolverCredencialesMeta({
    meta_phone_number_id: data?.meta_phone_number_id ?? null,
    meta_whatsapp_token: data?.meta_whatsapp_token ?? null,
  });

  // Resend (Fase 10): la key guardada se descifra **solo en el servidor** para
  // saber si es legible; al navegador solo viaja `tieneResendKey` + el origen.
  const resendGuardada = data?.resend_api_key?.trim() || null;
  const resendDescifrada = resendGuardada ? descifrarSecretoSeguro(resendGuardada) : null;
  const resendKeyIlegible = Boolean(resendGuardada) && resendDescifrada === null;
  const origenResend: ContactoAgenciaActual['origenResend'] = resendDescifrada
    ? 'agencia'
    : resendKeyIlegible
      ? 'sin_configurar'
      : process.env.RESEND_API_KEY
        ? 'entorno'
        : 'sin_configurar';

  return {
    ok: true,
    data: {
      empresaId: empresa.empresaId,
      empresaNombre: data?.nombre ?? empresa.empresaNombre,
      nivelAgente: empresa.nivelAgente === 'vip' ? 'vip' : 'simple',
      whatsappComercial: data?.whatsapp_comercial ?? null,
      plantillaBienvenida: data?.plantilla_bienvenida_lead ?? null,
      metaPhoneNumberId: data?.meta_phone_number_id ?? null,
      metaTemplateBienvenida: data?.meta_template_bienvenida ?? null,
      tieneMetaToken: Boolean(data?.meta_whatsapp_token),
      tokenIlegibleMeta: credenciales.tokenIlegible,
      origenCredencialesMeta: credenciales.origen,
      resendFromEmail: data?.resend_from_email ?? null,
      tieneResendKey: Boolean(resendGuardada),
      resendKeyIlegible,
      origenResend,
    },
  };
}
const configArmadorSchema = z.object({
  pctDeposito: z
    .number()
    .min(1, 'El enganche mínimo es del 1 %')
    .max(100, 'El enganche máximo es del 100 %'),
  minutosTbc: z
    .number()
    .int('Los minutos de retención deben ser un número entero')
    .min(5, 'La retención mínima es de 5 minutos')
    .max(1440, 'La retención máxima es de 24 horas (1440 minutos)'),
  // Bloque D (`0038`): texto del contrato a nombre del capitán. Opcional: si el
  // cliente no lo envía, la plantilla vigente no se toca (compatibilidad).
  plantillaContrato: z
    .string()
    .max(20000, 'El texto del contrato es demasiado largo')
    .optional(),
});

export type ConfigArmadorInput = z.input<typeof configArmadorSchema>;

/**
 * Condiciones de reserva del armador (Bloque 2, v3 §5 y §6).
 *
 * `config_armador.pct_deposito` es el **enganche** que se cobra en la página de
 * pago única y `config_armador.minutos_tbc` la retención de la franja. Ninguno
 * de los dos está fijo en el código: `private.lineas_propuesta` y
 * `public.reservar_tbc` los leen de esta fila.
 *
 * El importe del enganche va **directo al Stripe del armador**; la plataforma
 * solo retiene su tasa de servicio como *application fee* (§6.2).
 */
export async function guardarConfigArmador(
  input: ConfigArmadorInput
): Promise<ResultadoAccion<{ empresaId: string; pctDeposito: number; minutosTbc: number }>> {
  const parsed = configArmadorSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  // Fase 8: solo puestos directivos cambian el enganche y la retención del TBC.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: ERROR_PUESTO_SIN_PERMISO };
  }
  if (!tieneTipo(empresa, 'armador') && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo una empresa armadora puede definir sus condiciones de reserva.' };
  }

  // Plantilla del contrato (Bloque D): solo se guarda si llega con texto útil;
  // vacío o ausente conserva la vigente (nunca se borra por accidente).
  const plantillaContrato = parsed.data.plantillaContrato?.trim() ?? '';
  if (parsed.data.plantillaContrato !== undefined && plantillaContrato.length > 0 && plantillaContrato.length < 20) {
    return { ok: false, error: 'El texto del contrato es demasiado corto (mínimo 20 caracteres).' };
  }

  const supabase = await createClient();
  const { error } = await supabase.from('config_armador').upsert(
    {
      empresa_id: empresa.empresaId,
      pct_deposito: parsed.data.pctDeposito,
      minutos_tbc: parsed.data.minutosTbc,
      ...(plantillaContrato.length >= 20 ? { plantilla_contrato: plantillaContrato } : {}),
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'empresa_id' }
  );

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard/boats');
  revalidatePath('/dashboard/proposals');
  revalidatePath('/dashboard/rates');

  return {
    ok: true,
    data: {
      empresaId: empresa.empresaId,
      pctDeposito: parsed.data.pctDeposito,
      minutosTbc: parsed.data.minutosTbc,
    },
  };
}

