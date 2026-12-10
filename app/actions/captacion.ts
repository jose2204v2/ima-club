'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { contextoPuedeMutarFinanzas, tieneTipo } from '@/utils/sesion';
import type { ResultadoAccion } from '@/utils/operacion';
import type { Json } from '@/utils/database.types';
import type { CaptacionVisual } from '@/utils/captacion-visual';
import { resolverTemaDashboard, type TemaDashboard } from '@/utils/tema-dashboard';

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const urlOpcional = (mensaje: string) =>
  z
    .string()
    .trim()
    .max(2048, mensaje)
    .refine((valor) => valor === '' || /^https?:\/\/[^\s]+$/i.test(valor), mensaje)
    .optional()
    .default('');

const captacionVisualSchema = z.object({
  hero_imagen_url: urlOpcional('La URL del Hero no es válida'),
  // Fase 10: el Hero puede ser una imagen o un vídeo corto (MP4/WebM).
  hero_media_tipo: z.enum(['imagen', 'video']).optional().default('imagen'),
  galeria_urls: z
    .array(
      z
        .string()
        .trim()
        .max(2048, 'Una URL de la galería es demasiado larga')
        .refine((valor) => /^https?:\/\/[^\s]+$/i.test(valor), 'Cada foto de la galería debe ser una URL http(s) válida')
    )
    .max(8, 'Máximo 8 fotos en la galería')
    .optional()
    .default([]),
  titulo_hero: z.string().trim().max(160, 'El titular es demasiado largo').optional().default(''),
  subtitulo_hero: z.string().trim().max(320, 'El subtítulo es demasiado largo').optional().default(''),
  paleta: z
    .enum(['marfil_oro', 'marino_ibiza', 'atardecer', 'minimal_blanco', 'personalizada'])
    .optional()
    .default('marfil_oro'),
  color_primario: z.string().trim().refine((valor) => COLOR_RE.test(valor), 'Elige un color primario válido').optional().default('#0284C7'),
  color_acento: z.string().trim().refine((valor) => COLOR_RE.test(valor), 'Elige un color de acento válido').optional().default('#C59B27'),
  estilo_tarjeta: z.enum(['cristal', 'solido', 'editorial']).optional().default('cristal'),
  // Ampliación: el mismo diseño se puede aplicar en la página de propuesta/pago.
  aplicar_en_propuesta: z.boolean().optional().default(true),
  mensaje_cabecera_propuesta: z
    .string()
    .trim()
    .max(280, 'El mensaje de la propuesta es demasiado largo')
    .optional()
    .default(''),
  imagen_cabecera_propuesta_url: urlOpcional('La URL de la imagen de la propuesta no es válida'),
});

export type CaptacionVisualInput = z.input<typeof captacionVisualSchema>;

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

export async function obtenerDisenoCaptacionActiva(): Promise<
  ResultadoAccion<{ empresaId: string; empresaNombre: string; captacionVisual: CaptacionVisual }>
> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  if (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo una agencia tiene formulario público de captación.' };
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('empresas')
    .select('captacion_visual')
    .eq('id', empresa.empresaId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    data: {
      empresaId: empresa.empresaId,
      empresaNombre: empresa.empresaNombre,
      captacionVisual: (data?.captacion_visual ?? {}) as CaptacionVisual,
    },
  };
}

const temaDashboardSchema = z.object({
  paleta: z
    .enum([
      'superyacht_clasico',
      'mediterraneo_esmeralda',
      'oceano_profundo',
      'borgona_lujo',
      'personalizada',
    ])
    .optional()
    .default('superyacht_clasico'),
  estilo: z
    .enum(['editorial_cristal', 'solido_elevado', 'compacto_ejecutivo'])
    .optional()
    .default('editorial_cristal'),
  color_sidebar: z
    .string()
    .trim()
    .refine((valor) => COLOR_RE.test(valor), 'Elige un color de sidebar válido')
    .optional()
    .default('#071A2F'),
  color_primario: z
    .string()
    .trim()
    .refine((valor) => COLOR_RE.test(valor), 'Elige un color primario válido')
    .optional()
    .default('#0284C7'),
  color_acento: z
    .string()
    .trim()
    .refine((valor) => COLOR_RE.test(valor), 'Elige un color de acento válido')
    .optional()
    .default('#C59B27'),
});

/**
 * Guarda el tema del dashboard de la empresa activa (Fase 10) dentro de
 * `empresas.captacion_visual.tema_dashboard`, fusionando el jsonb actual para
 * no pisar el diseño de captación/propuesta. Vale para cualquier empresa
 * activa (agencia, armador o proveedor), no solo agencias.
 */
export async function guardarTemaDashboard(
  input: TemaDashboard
): Promise<ResultadoAccion<{ empresaId: string; temaDashboard: TemaDashboard }>> {
  const parsed = temaDashboardSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  // Cambiar el aspecto del panel es configuración de empresa (igual que el
  // diseño de captación): exige puesto con permiso de mutación.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: 'Tu usuario no tiene permiso para cambiar el tema del panel.' };
  }

  const supabase = await createClient();
  const { data, error: errorLectura } = await supabase
    .from('empresas')
    .select('captacion_visual')
    .eq('id', empresa.empresaId)
    .maybeSingle();

  if (errorLectura) return { ok: false, error: errorLectura.message };

  const actual =
    data?.captacion_visual && typeof data.captacion_visual === 'object'
      ? (data.captacion_visual as Record<string, unknown>)
      : {};
  const temaDashboard: TemaDashboard = {
    paleta: parsed.data.paleta,
    estilo: parsed.data.estilo,
    color_sidebar: parsed.data.color_sidebar.trim(),
    color_primario: parsed.data.color_primario.trim(),
    color_acento: parsed.data.color_acento.trim(),
  };
  const fusionado: Record<string, unknown> = { ...actual, tema_dashboard: temaDashboard };

  const { error } = await supabase
    .from('empresas')
    .update({
      captacion_visual: fusionado as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', empresa.empresaId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/config');
  revalidatePath('/dashboard', 'layout');

  return { ok: true, data: { empresaId: empresa.empresaId, temaDashboard } };
}

/** Tema actual de la empresa activa (para el panel de configuración). */
export async function obtenerTemaDashboardActiva(): Promise<
  ResultadoAccion<{ empresaId: string; empresaNombre: string; temaDashboard: TemaDashboard }>
> {
  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('empresas')
    .select('captacion_visual')
    .eq('id', empresa.empresaId)
    .maybeSingle();

  if (error) return { ok: false, error: error.message };

  return {
    ok: true,
    data: {
      empresaId: empresa.empresaId,
      empresaNombre: empresa.empresaNombre,
      temaDashboard: resolverTemaDashboard(data?.captacion_visual ?? {}),
    },
  };
}

export async function guardarDisenoCaptacion(
  input: CaptacionVisualInput
): Promise<ResultadoAccion<{ empresaId: string; captacionVisual: CaptacionVisual }>> {
  const parsed = captacionVisualSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (!empresa) return { ok: false, error: 'No tienes una empresa activa.' };
  // Cambiar la imagen pública de una agencia es configuración de empresa.
  if (!contextoPuedeMutarFinanzas(contexto)) {
    return { ok: false, error: 'Tu usuario no tiene permiso para cambiar el diseño de captación.' };
  }
  if (!tieneTipo(empresa, 'agencia') && !contexto.esAdminPlataforma) {
    return { ok: false, error: 'Solo una agencia puede personalizar su formulario de captación.' };
  }

  const datos = parsed.data;
  const captacionVisual: CaptacionVisual = {
    hero_imagen_url: datos.hero_imagen_url.trim() === '' ? null : datos.hero_imagen_url.trim(),
    hero_media_tipo: datos.hero_media_tipo,
    galeria_urls: datos.galeria_urls.map((url) => url.trim()).filter(Boolean),
    titulo_hero: datos.titulo_hero.trim(),
    subtitulo_hero: datos.subtitulo_hero.trim(),
    paleta: datos.paleta,
    color_primario: datos.color_primario.trim(),
    color_acento: datos.color_acento.trim(),
    estilo_tarjeta: datos.estilo_tarjeta,
    aplicar_en_propuesta: datos.aplicar_en_propuesta,
    mensaje_cabecera_propuesta: datos.mensaje_cabecera_propuesta.trim(),
    imagen_cabecera_propuesta_url:
      datos.imagen_cabecera_propuesta_url.trim() === '' ? null : datos.imagen_cabecera_propuesta_url.trim(),
  };

  const supabase = await createClient();
  const { error } = await supabase
    .from('empresas')
    .update({
      captacion_visual: captacionVisual as unknown as Json,
      updated_at: new Date().toISOString(),
    })
    .eq('id', empresa.empresaId);

  if (error) return { ok: false, error: error.message };

  revalidatePath('/dashboard/config');
  revalidatePath(`/inquire/${empresa.empresaId}`);
  // La página de propuesta/pago lee el mismo jsonb: se revalidan también sus
  // URLs dinámicas para que el nuevo diseño se vea al momento.
  revalidatePath('/client/[id]', 'page');

  return { ok: true, data: { empresaId: empresa.empresaId, captacionVisual } };
}
