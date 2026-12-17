'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createAdminClient } from '@/utils/supabase-admin';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { asegurarMembresia, crearOEncontrarUsuario, esRolPlataforma, rolDesdePuesto } from '@/utils/altas';
import {
  ERROR_PUESTO_SIN_PERMISO,
  puestoPuedeMutarFinanzas,
} from '@/utils/sesion';
import {
  PASSWORD_MAX_LONGITUD,
  PASSWORD_MIN_LONGITUD,
  validarPasswordSegura,
} from '@/utils/passwords';
import {
  TIPOS_EMPRESA,
  PUESTOS_EMPRESA,
  TIPOS_TASA_RESERVA_VALORES,
  NIVELES_AGENTE_VALORES,
} from '@/utils/admin';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Autoservicio de plataforma (Fase 4, v3 §3.1–§3.3 y §4 #1–#5).
 *
 * Todas las acciones están reservadas a `usuarios.role = 'admin'` y usan la
 * **service role** para poder crear empresas, usuarios de Auth, membresías N:M,
 * acuerdos y parámetros sin abrir políticas nuevas de RLS.
 *
 * Regla §8: la tasa de reserva, el % de extras y la configuración del armador
 * **no se fijan en el código**; los formularios los envían y esta capa los valida.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const emailSchema = z
  .string()
  .trim()
  .min(5, 'El email es obligatorio')
  .max(160, 'El email es demasiado largo')
  .refine((valor) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor), 'El email no es válido');

const emailOpcional = z
  .string()
  .trim()
  .max(160, 'El email es demasiado largo')
  .refine(
    (valor) => valor === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor),
    'El email no es válido'
  )
  .optional()
  .default('');

const passwordSchema = z
  .string()
  .min(
    PASSWORD_MIN_LONGITUD,
    `La contraseña debe tener al menos ${PASSWORD_MIN_LONGITUD} caracteres`
  )
  .max(PASSWORD_MAX_LONGITUD, 'La contraseña es demasiado larga')
  // Fase 8: mayúscula, minúscula, número y fuera de la lista de filtradas.
  .refine(
    (valor) => validarPasswordSegura(valor).ok,
    'La contraseña debe incluir mayúscula, minúscula y número, y no aparecer en filtraciones conocidas'
  );

export type TipoEmpresaPlataforma = (typeof TIPOS_EMPRESA)[number];

const empresaSchema = z.object({
  nombre: z.string().trim().min(2, 'El nombre de la empresa es obligatorio').max(120),
  tipos: z.array(z.enum(TIPOS_EMPRESA)).min(1, 'Elige al menos un tipo de empresa'),
  // THE TRIBE (0033/0034): vip = agencia completa de Joel; simple = agente
  // externo de Marc con menú esencial. Solo aplica a empresas agencia.
  nivelAgente: z.enum(NIVELES_AGENTE_VALORES).optional().default('simple'),
  razonSocial: z.string().trim().max(160).optional().default(''),
  cif: z.string().trim().max(40).optional().default(''),
  direccionFiscal: z.string().trim().max(200).optional().default(''),
  emailContacto: emailOpcional,
  telefonoContacto: z.string().trim().max(40).optional().default(''),
  brandColor: z
    .string()
    .trim()
    .regex(/^#[0-9a-fA-F]{6}$/, 'El color debe tener formato #RRGGBB')
    .optional()
    .default('#0284C7'),
  brandLogoUrl: z.string().trim().max(300).optional().default(''),
  pctDeposito: z.number().min(0, 'El depósito no puede ser negativo').max(100).default(30),
  minutosTbc: z.number().int().min(5, 'El TBC mínimo son 5 minutos').max(1440).default(60),
});

const usuarioSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  nombre: z.string().trim().min(2, 'El nombre es obligatorio').max(120),
  apellidos: z.string().trim().max(160).optional().default(''),
  empresaId: uuidSchema,
  puesto: z.enum(PUESTOS_EMPRESA),
  permisos: z.record(z.string(), z.boolean()).optional().default({}),
  rol: z.string().trim().optional().default(''),
});

const acuerdosGlobalSchema = z.object({
  armadorId: uuidSchema,
  agenciaId: uuidSchema,
  flotaCompleta: z.boolean().default(true),
  pctComision: z.number().min(0, 'El porcentaje no puede ser negativo').max(100),
  baseComisionable: z.enum(['solo_barco', 'barco_capitan_combustible_iva']),
  conceptosExcluidos: z.array(z.string().trim().min(2).max(40)).max(10).optional().default([]),
});

const configPlataformaSchema = z.object({
  tasaReserva: z.number().min(0, 'La tasa no puede ser negativa').max(10_000),
  pctComisionExtras: z.number().min(0, 'El porcentaje no puede ser negativo').max(100),
  quienAsumeStripe: z.enum(['empresa', 'cliente', 'plataforma']),
  // Tasa de plataforma flexible (`0022`): importe fijo en € o porcentaje sobre
  // (precio base del barco + margen de agencia).
  tipoTasaReserva: z.enum(TIPOS_TASA_RESERVA_VALORES).default('fijo'),
  pctTasaReserva: z
    .number()
    .min(0, 'El porcentaje de la tasa no puede ser negativo')
    .max(100, 'El porcentaje de la tasa no puede superar el 100 %')
    .default(0),
  // THE TRIBE 0036: si es false, la tarifa/extras van 100% al armador (Marc).
  exigirStripeAgencia: z.boolean().default(false),
  // Migración 0043: true = modo «cobro directo». Los cargos se hacen en la
  // cuenta maestra de la plataforma (sin Stripe Connect, sin application fee);
  // el flag lo lee `/api/stripe/cobrar` en cada cobro.
  stripeCobroDirecto: z.boolean().default(false),
});

export type NuevaEmpresaInput = z.input<typeof empresaSchema>;
export type NuevoUsuarioInput = z.input<typeof usuarioSchema>;
export type AcuerdoGlobalInput = z.input<typeof acuerdosGlobalSchema>;
export type ConfigPlataformaInput = z.input<typeof configPlataformaSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** Guard: solo el administrador de plataforma (y, si tiene empresa activa, con puesto directivo). */
async function exigirAdmin() {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false as const, error: 'Sesión no válida.' };
  if (!contexto.esAdminPlataforma) {
    return {
      ok: false as const,
      error: 'Solo el administrador de la plataforma puede gestionar empresas y usuarios.',
    };
  }
  // Fase 8 (defensa en profundidad): un admin con una membresía de puesto
  // restringido (comercial, tripulación…) no puede usar el panel de plataforma.
  if (contexto.empresaActiva && !puestoPuedeMutarFinanzas(contexto.empresaActiva.puesto)) {
    return { ok: false as const, error: ERROR_PUESTO_SIN_PERMISO };
  }
  return { ok: true as const, contexto };
}

/**
 * Politica de cancelación de arranque para una empresa nueva (editable después
 * en `/dashboard/config`). Reproduce la semilla de `0010` (30/15/7/0 días).
 */
const POLITICA_INICIAL = {
  tramos: [
    { dias_antes: 30, pct_reembolso: 100 },
    { dias_antes: 15, pct_reembolso: 50 },
    { dias_antes: 7, pct_reembolso: 25 },
    { dias_antes: 0, pct_reembolso: 0 },
  ],
  causas_fuerza_mayor: ['Meteorología adversa', 'Avería del barco', 'Emergencia médica'],
  texto_cliente:
    'La política de cancelación de esta empresa se aplica desde el momento del pago.',
};

const textoONull = (valor: string) => {
  const limpio = valor.trim();
  return limpio === '' ? null : limpio;
};

/** Crea una empresa (agencia, armador, proveedor o mixta) con su configuración base. */
export async function crearEmpresaPlataforma(
  input: NuevaEmpresaInput
): Promise<ResultadoAccion<{ empresaId: string }>> {
  const parsed = empresaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const datos = parsed.data;
  const admin = createAdminClient();

  const { data: empresa, error } = await admin
    .from('empresas')
    .insert({
      nombre: datos.nombre,
      tipos: datos.tipos,
      nivel_agente: datos.tipos.includes('agencia') ? datos.nivelAgente : 'simple',
      razon_social: textoONull(datos.razonSocial),
      cif: textoONull(datos.cif),
      direccion_fiscal: textoONull(datos.direccionFiscal),
      email_from: textoONull(datos.emailContacto),
      cliente_contacto_email: textoONull(datos.emailContacto),
      cliente_contacto_telefono: textoONull(datos.telefonoContacto),
      brand_color: datos.brandColor,
      brand_logo_url: textoONull(datos.brandLogoUrl),
    })
    .select('id')
    .single();

  if (error || !empresa) {
    return { ok: false, error: error?.message ?? 'No se pudo crear la empresa.' };
  }

  // Configuración de armador (depósito y TBC) solo si vende flota propia.
  if (datos.tipos.includes('armador')) {
    const { error: errorConfig } = await admin.from('config_armador').insert({
      empresa_id: empresa.id,
      pct_deposito: datos.pctDeposito,
      minutos_tbc: datos.minutosTbc,
    });
    if (errorConfig) {
      return {
        ok: false,
        error: `La empresa se creó, pero falló su configuración de armador: ${errorConfig.message}`,
      };
    }
  }

  // Política de cancelación inicial (editable en /dashboard/config, v3 §8).
  const { error: errorPolitica } = await admin.from('politicas_cancelacion').insert({
    empresa_id: empresa.id,
    tramos: POLITICA_INICIAL.tramos,
    causas_fuerza_mayor: POLITICA_INICIAL.causas_fuerza_mayor,
    texto_cliente: POLITICA_INICIAL.texto_cliente,
  });
  if (errorPolitica) {
    console.error('politicas_cancelacion inicial:', errorPolitica.message);
  }

  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard');

  return { ok: true, data: { empresaId: empresa.id } };
}

/**
 * Crea un usuario en Auth (o reutiliza el existente) y lo vincula a una empresa
 * con puesto y permisos (v3 §3.1–§3.3). Base del alta multiempresa/freelance.
 */
export async function crearUsuarioYMembresia(
  input: NuevoUsuarioInput
): Promise<ResultadoAccion<{ usuarioId: string; membresiaId: string; creado: boolean }>> {
  const parsed = usuarioSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const datos = parsed.data;
  const admin = createAdminClient();

  const { data: empresa } = await admin
    .from('empresas')
    .select('id, nombre')
    .eq('id', datos.empresaId)
    .maybeSingle();

  if (!empresa) return { ok: false, error: 'La empresa seleccionada no existe.' };

  const rol = esRolPlataforma(datos.rol) ? datos.rol : rolDesdePuesto(datos.puesto);

  const usuario = await crearOEncontrarUsuario({
    email: datos.email,
    password: datos.password,
    nombre: datos.nombre,
    apellidos: datos.apellidos,
    rol,
  });

  if (!usuario.ok) return { ok: false, error: usuario.error };

  const membresia = await asegurarMembresia({
    usuarioId: usuario.data.usuarioId,
    empresaId: empresa.id,
    puesto: datos.puesto,
    permisos: datos.permisos,
  });

  if (!membresia.ok) return { ok: false, error: membresia.error };

  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard');

  return {
    ok: true,
    data: {
      usuarioId: usuario.data.usuarioId,
      membresiaId: membresia.data.membresiaId,
      creado: usuario.data.creado,
    },
  };
}

/**
 * Vincula cualquier agencia con cualquier armador (v3 §7): flota completa o
 * barcos concretos, porcentaje y base comisionable. Idempotente por pareja.
 */
export async function crearAcuerdoGlobal(
  input: AcuerdoGlobalInput
): Promise<ResultadoAccion<{ acuerdoId: string; actualizado: boolean }>> {
  const parsed = acuerdosGlobalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const { armadorId, agenciaId, flotaCompleta, pctComision, baseComisionable, conceptosExcluidos } =
    parsed.data;

  if (armadorId === agenciaId) {
    return { ok: false, error: 'El armador y la agencia deben ser empresas distintas.' };
  }

  const admin = createAdminClient();
  const { data: empresas } = await admin
    .from('empresas')
    .select('id, nombre, tipos')
    .in('id', [armadorId, agenciaId]);

  const armador = empresas?.find((empresa) => empresa.id === armadorId);
  const agencia = empresas?.find((empresa) => empresa.id === agenciaId);

  if (!armador || !agencia) return { ok: false, error: 'Alguna de las empresas no existe.' };
  if (!(armador.tipos ?? []).includes('armador')) {
    return { ok: false, error: `${armador.nombre} no está dada de alta como armador.` };
  }
  if (!(agencia.tipos ?? []).includes('agencia')) {
    return { ok: false, error: `${agencia.nombre} no está dada de alta como agencia.` };
  }

  const { data: existente } = await admin
    .from('acuerdos_agencia')
    .select('id')
    .eq('armador_id', armadorId)
    .eq('agencia_id', agenciaId)
    .maybeSingle();

  const valores = {
    armador_id: armadorId,
    agencia_id: agenciaId,
    flota_completa: flotaCompleta,
    pct_comision: pctComision,
    base_comisionable: baseComisionable,
    conceptos_excluidos: conceptosExcluidos,
  };

  const { data, error } = existente
    ? await admin
        .from('acuerdos_agencia')
        .update(valores)
        .eq('id', existente.id)
        .select('id')
        .single()
    : await admin.from('acuerdos_agencia').insert(valores).select('id').single();

  if (error || !data) {
    return { ok: false, error: error?.message ?? 'No se pudo guardar el acuerdo.' };
  }

  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard/acuerdos');

  return { ok: true, data: { acuerdoId: data.id, actualizado: Boolean(existente) } };
}

/**
 * Edita los parámetros globales de la plataforma (v3 §4 #33 y §6.4), incluida la
 * tasa de reserva en **monto fijo (€)** o **porcentaje (%)** (`0022`).
 */
export async function actualizarConfigPlataforma(
  input: ConfigPlataformaInput
): Promise<ResultadoAccion<{ actualizado: true }>> {
  const parsed = configPlataformaSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const admin = createAdminClient();
  const { error } = await admin.from('config_plataforma').upsert(
    {
      id: 1,
      tasa_reserva: parsed.data.tasaReserva,
      pct_comision_extras: parsed.data.pctComisionExtras,
      quien_asume_stripe: parsed.data.quienAsumeStripe,
      tipo_tasa_reserva: parsed.data.tipoTasaReserva,
      pct_tasa_reserva: parsed.data.pctTasaReserva,
      exigir_stripe_agencia: parsed.data.exigirStripeAgencia,
      stripe_cobro_directo: parsed.data.stripeCobroDirecto,
    },
    { onConflict: 'id' }
  );

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard');

  return { ok: true, data: { actualizado: true } };
}

const datosLegalesSchema = z.object({
  razonSocial: z.string().trim().max(200).optional().default(''),
  nifCif: z.string().trim().max(40).optional().default(''),
  domicilioFiscal: z.string().trim().max(300).optional().default(''),
  emailLegal: z
    .string()
    .trim()
    .max(160)
    .refine((valor) => valor === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor), 'El email legal no es válido')
    .optional()
    .default(''),
  textoAvisoLegal: z.string().trim().max(20_000).optional().default(''),
  textoPrivacidad: z.string().trim().max(20_000).optional().default(''),
  textoCookies: z.string().trim().max(20_000).optional().default(''),
  textoCondiciones: z.string().trim().max(20_000).optional().default(''),
});

export type DatosLegalesPlataformaInput = z.input<typeof datosLegalesSchema>;

/**
 * Identidad fiscal y textos legales de la plataforma (Fase 15, LSSI-CE art. 10
 * y RGPD/LOPDGDD): se guardan en `config_plataforma` y los lee `/legal/[slug]`
 * sin desplegar código. Un campo vacío se guarda como NULL (vuelve al texto
 * por defecto de la página legal).
 */
export async function actualizarDatosLegalesPlataforma(
  input: DatosLegalesPlataformaInput
): Promise<ResultadoAccion<{ actualizado: true }>> {
  const parsed = datosLegalesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const admin = createAdminClient();
  const { error } = await admin.from('config_plataforma').upsert(
    {
      id: 1,
      razon_social: textoONull(parsed.data.razonSocial),
      nif_cif: textoONull(parsed.data.nifCif),
      domicilio_fiscal: textoONull(parsed.data.domicilioFiscal),
      email_legal: textoONull(parsed.data.emailLegal),
      texto_aviso_legal: textoONull(parsed.data.textoAvisoLegal),
      texto_privacidad: textoONull(parsed.data.textoPrivacidad),
      texto_cookies: textoONull(parsed.data.textoCookies),
      texto_condiciones_plataforma: textoONull(parsed.data.textoCondiciones),
    },
    { onConflict: 'id' }
  );

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/admin');
  revalidatePath('/legal/aviso-legal');
  revalidatePath('/legal/privacidad');
  revalidatePath('/legal/cookies');
  revalidatePath('/legal/condiciones');

  return { ok: true, data: { actualizado: true } };
}

const actualizarNivelAgenteSchema = z.object({
  empresaId: uuidSchema,
  nivelAgente: z.enum(NIVELES_AGENTE_VALORES),
});

export type ActualizarNivelAgenteInput = z.input<typeof actualizarNivelAgenteSchema>;

/**
 * Cambia el nivel de agente THE TRIBE de una empresa agencia (0033/0034):
 * `vip` = agencia completa de Joel; `simple` = agente externo de Marc con
 * menú esencial. Solo el admin de plataforma y solo empresas agencia.
 */
export async function actualizarNivelAgenteEmpresa(
  input: ActualizarNivelAgenteInput
): Promise<ResultadoAccion<{ actualizado: true; nivelAgente: 'vip' | 'simple' }>> {
  const parsed = actualizarNivelAgenteSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const guard = await exigirAdmin();
  if (!guard.ok) return { ok: false, error: guard.error };

  const admin = createAdminClient();
  const { data: empresa } = await admin
    .from('empresas')
    .select('id, tipos')
    .eq('id', parsed.data.empresaId)
    .maybeSingle();

  if (!empresa) return { ok: false, error: 'La empresa seleccionada no existe.' };
  if (!(empresa.tipos ?? []).includes('agencia')) {
    return { ok: false, error: 'El nivel de agente solo aplica a empresas de tipo agencia.' };
  }

  const { error } = await admin
    .from('empresas')
    .update({ nivel_agente: parsed.data.nivelAgente })
    .eq('id', empresa.id);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/admin');
  revalidatePath('/dashboard');

  return { ok: true, data: { actualizado: true, nivelAgente: parsed.data.nivelAgente } };
}
