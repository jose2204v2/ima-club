'use server';

import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { z } from 'zod';
import { createClient } from '@/utils/server';
import { obtenerContextoSesion } from '@/app/actions/sesion';
import { crearCliente, crearPropuesta } from '@/app/actions/registros';
import { consultarBarcosDisponibles, crearTbc } from '@/app/actions/disponibilidad';
import { listarTramosTemporada } from '@/app/actions/franjas';
import { tieneTipo } from '@/utils/sesion';
import { FRANJAS_POR_DEFECTO, formatearClaveFranja } from '@/utils/franjas';
import { franjasTramoAFranjas, tramoVigente } from '@/utils/horarios-temporada';
import { franjaDePreferencia, type ConversionLeadResultado, type SugerenciaPropuesta } from '@/utils/leads';
import { calculateFinalPrice, findApplicableRate, type Rate } from '@/utils/pricing';
import { normalizarTelefono } from '@/utils/telefonos';
import type { ResultadoAccion } from '@/utils/operacion';

/**
 * Conversión asistida de Leads → Propuesta (v3 §3.3 y §5.2 pasos 1–3).
 *
 * - `sugerirPropuestaParaLead`: **no guarda nada**. Devuelve una sugerencia
 *   editable (barco disponible por capacidad, franja real, tarifa de temporada
 *   y un mensaje redactado). Si hay `OPENAI_API_KEY` (o `DEEPSEEK_API_KEY`) el
 *   mensaje lo redacta la IA; si no, se compone con los datos reales.
 * - `convertirLeadAPropuesta`: crea/vincula el `cliente`, crea la propuesta con
 *   su margen y **retiene la franja en TBC**. Si el TBC falla, la propuesta se
 *   deshace para no dejar ofertas sin bloqueo (v3 §5.2 paso 3).
 *
 * Ambas van con el cliente de sesión (RLS por agencia), nunca con la service
 * role: el lead y la flota visibles son los de la agencia activa.
 */

const uuidSchema = z
  .string()
  .regex(
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    'Identificador inválido'
  );

const fechaSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD');

const sugerirSchema = z.object({ leadId: uuidSchema });

const conversionSchema = z.object({
  leadId: uuidSchema,
  barcoId: uuidSchema,
  fecha: fechaSchema,
  claveFranja: z.string().trim().min(1, 'La franja es obligatoria').max(120),
  precioBase: z.number().min(0, 'El precio no puede ser negativo').max(1_000_000),
  margen: z.number().min(0, 'El margen no puede ser negativo').max(1_000_000).default(0),
  mensaje: z.string().trim().max(4000, 'El mensaje es demasiado largo').optional().default(''),
});

type BarcoCandidato = {
  id: string;
  nombre: string;
  capacidad: number;
  precioBase: number;
};

function zodMessage(error: z.ZodError): string {
  return error.issues.map((issue) => issue.message).join(' · ');
}

/** `YYYY-MM-DD` de hoy + desplazamiento en la zona horaria del negocio. */
function fechaEnMadrid(desplazamientoDias = 0): string {
  const objetivo = new Date(Date.now() + desplazamientoDias * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(objetivo);
}

/** Origen público del portal (para el enlace que recibe el cliente). */
async function origenPublico(): Promise<string> {
  const configurado = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configurado) return configurado.replace(/\/+$/, '');

  const cabeceras = await headers();
  const host =
    cabeceras.get('x-forwarded-host') ?? cabeceras.get('host') ?? 'localhost:3000';
  const protocolo =
    cabeceras.get('x-forwarded-proto') ??
    (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');
  return `${protocolo}://${host}`;
}

const PROMPT_SISTEMA = [
  'Eres agente comercial de una agencia de chárter náutico de lujo en Ibiza.',
  'Escribes mensajes breves (máximo 700 caracteres) para WhatsApp o email, en español',
  'neutro, tono cercano y profesional, sin emojis excesivos (máximo 2).',
  'REGLA CRÍTICA: no inventes precios, barcos, horarios ni servicios. Usa solo los',
  'datos que te doy. No incluyas enlaces. No prometas disponibilidad: di que se la',
  'confirmas con la propuesta. Termina con una pregunta que invite a responder.',
].join(' ');

/**
 * Redacta el mensaje con IA si hay clave configurada.
 * `OPENAI_API_KEY` (OpenAI) tiene prioridad; si no, se usa `DEEPSEEK_API_KEY`,
 * que es el proveedor que ya usan `/api/generate-message` y
 * `/api/generate-proposal`. Sin claves devuelve `null` y se usa la plantilla.
 */
async function redactarMensajeIA(prompt: string): Promise<string | null> {
  const openai = process.env.OPENAI_API_KEY?.trim();
  const deepseek = process.env.DEEPSEEK_API_KEY?.trim();
  if (!openai && !deepseek) return null;

  const url = openai
    ? 'https://api.openai.com/v1/chat/completions'
    : 'https://api.deepseek.com/chat/completions';
  const modelo = openai ? 'gpt-4o-mini' : 'deepseek-chat';

  try {
    const respuesta = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${openai ?? deepseek}`,
      },
      body: JSON.stringify({
        model: modelo,
        temperature: 0.6,
        max_tokens: 400,
        messages: [
          { role: 'system', content: PROMPT_SISTEMA },
          { role: 'user', content: prompt },
        ],
      }),
    });

    if (!respuesta.ok) return null;
    const datos = await respuesta.json();
    const texto = datos?.choices?.[0]?.message?.content;
    return typeof texto === 'string' && texto.trim().length > 0 ? texto.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Sugerencia editable para convertir un lead en propuesta.
 * **No escribe nada**: el agente decide barco, margen y texto antes de crear.
 */
export async function sugerirPropuestaParaLead(
  input: z.input<typeof sugerirSchema>
): Promise<ResultadoAccion<SugerenciaPropuesta>> {
  const parsed = sugerirSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (empresa && !contexto.esAdminPlataforma && !tieneTipo(empresa, 'agencia')) {
    return { ok: false, error: 'Solo una agencia puede convertir leads en propuestas.' };
  }

  const supabase = await createClient();
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select(
      'id, agencia_id, first_name, last_name, email, phone, personas, fecha, duracion, notes, budget'
    )
    .eq('id', parsed.data.leadId)
    .maybeSingle();

  if (leadError) return { ok: false, error: leadError.message };
  if (!lead) return { ok: false, error: 'Lead no encontrado.' };
  if (
    lead.agencia_id &&
    empresa &&
    lead.agencia_id !== empresa.empresaId &&
    !contexto.esAdminPlataforma
  ) {
    return { ok: false, error: 'Ese lead pertenece a otra agencia.' };
  }

  const personas = Math.max(parseInt(lead.personas ?? '', 10) || 2, 1);
  const fecha = lead.fecha || fechaEnMadrid(1);
  const presupuesto = lead.budget ? Number(lead.budget) : null;

  // 0043 · Franjas candidatas: si la fecha cae en un tramo de temporada activo
  // (2027) se usan las franjas del tramo, igual que `consultarFranjasDisponibles`;
  // el catálogo de 6 franjas solo actúa como respaldo sin tramo.
  const tramos = await listarTramosTemporada({ temporada: Number(fecha.slice(0, 4)) });
  const vigente = tramos.ok ? tramoVigente(tramos.data, fecha) : null;
  const catalogo =
    vigente && vigente.franjas.length > 0 ? franjasTramoAFranjas(vigente) : FRANJAS_POR_DEFECTO;

  // Primero la franja que pidió el cliente, luego el resto del catálogo vigente.
  const preferida = franjaDePreferencia(lead.duracion, catalogo);
  const candidatas = [preferida, ...catalogo.map((franja) => franja.clave)].filter(
    (clave, indice, lista) => lista.indexOf(clave) === indice
  );

  let franjaElegida: string | null = null;
  let candidatos: BarcoCandidato[] = [];
  let avisoDisponibilidad: string | null = null;

  for (const clave of candidatas.slice(0, 4)) {
    const resultado = await consultarBarcosDisponibles({
      fecha,
      claveFranja: clave,
      ...(empresa ? { agenciaId: empresa.empresaId } : {}),
    });

    if (resultado.ok && resultado.data.length > 0) {
      franjaElegida = clave;
      candidatos = resultado.data.map((barco) => ({
        id: barco.barco_id,
        nombre: barco.nombre,
        capacidad: Number(barco.capacidad) || 0,
        precioBase: Number(barco.precio_base) || 0,
      }));
      break;
    }
  }

  if (!franjaElegida) {
    // Sin acuerdo/flota libre: se propone la flota visible bajo RLS y el TBC se
    // comprobará de verdad al crear la propuesta.
    const { data: flota } = await supabase
      .from('barcos')
      .select('id, nombre, capacidad, precio_base')
      .eq('activo', true)
      .order('capacidad', { ascending: true });

    franjaElegida = candidatas[0] ?? catalogo[0]?.clave ?? FRANJAS_POR_DEFECTO[0].clave;
    candidatos = (flota ?? []).map((barco) => ({
      id: barco.id,
      nombre: barco.nombre,
      capacidad: Number(barco.capacidad) || 0,
      precioBase: Number(barco.precio_base) || 0,
    }));
    avisoDisponibilidad =
      'No se pudo verificar la disponibilidad con el motor de TBC: revisa la franja antes de crear la propuesta.';
  }

  if (candidatos.length === 0) {
    return { ok: false, error: 'No hay barcos de tu flota autorizada para proponer.' };
  }

  const aptos = candidatos.filter((barco) => barco.capacidad >= personas);
  let elegido: BarcoCandidato | undefined;

  if (presupuesto && presupuesto > 0) {
    // Con presupuesto: el mejor barco que cabe en él.
    elegido = [...aptos]
      .filter((barco) => barco.precioBase <= presupuesto)
      .sort((a, b) => b.precioBase - a.precioBase)[0];
  }
  // Sin presupuesto (o si nada cabe): el más económico que admite al grupo.
  if (!elegido) elegido = [...aptos].sort((a, b) => a.precioBase - b.precioBase)[0];
  // Grupo mayor que toda la flota: el de mayor capacidad disponible.
  if (!elegido) elegido = [...candidatos].sort((a, b) => b.capacidad - a.capacidad)[0];

  const { data: tarifas } = await supabase
    .from('tarifas')
    .select('*, temporadas (name, start_date, end_date)')
    .eq('barco_id', elegido.id);

  const tarifa = findApplicableRate(
    (tarifas ?? []) as Rate[],
    elegido.id,
    fecha,
    franjaElegida
  );

  const precioBase = tarifa
    ? Math.round(
        calculateFinalPrice(Number(tarifa.price), Number(tarifa.discount_pct ?? 0)) * 100
      ) / 100
    : elegido.precioBase;

  const franja = formatearClaveFranja(franjaElegida);
  const agenciaNombre = empresa?.empresaNombre ?? 'THE TRIBE';
  const nombreCliente = [lead.first_name, lead.last_name].filter(Boolean).join(' ') || 'cliente';

  const plantilla = [
    `Hola ${lead.first_name ?? ''}, soy ${contexto.nombre} de ${agenciaNombre}.`,
    `Para vuestro charter de ${personas} personas el ${fecha} (${franja.horas}) tengo el ${elegido.nombre} disponible por ${precioBase} €.`,
    'Te preparo la propuesta con el desglose y el enlace de pago único para confirmar la fecha.',
    '¿Te encaja esta opción o prefieres que busque otra?',
  ].join(' ');

  const mensajeIA = await redactarMensajeIA(
    [
      `Cliente: ${nombreCliente}`,
      `Invitados: ${personas}`,
      `Fecha deseada: ${fecha}`,
      `Franja: ${franja.horas}${franja.etiqueta ? ` (${franja.etiqueta})` : ''}`,
      `Barco sugerido: ${elegido.nombre} (capacidad ${elegido.capacidad} pax)`,
      `Precio del barco: ${precioBase} €`,
      presupuesto ? `Presupuesto declarado: ${presupuesto} €` : 'Presupuesto declarado: no indicado',
      `Notas del cliente: ${lead.notes?.trim() || 'sin notas'}`,
      'Redacta el mensaje que el agente enviará al cliente.',
    ].join('\n')
  );

  const motivo = [
    `Barco elegido por capacidad (${elegido.capacidad} pax para ${personas} invitados)`,
    tarifa ? 'tarifa de temporada aplicada' : 'tarifa base del barco',
    `franja ${franja.horas}${franja.etiqueta ? ` (${franja.etiqueta})` : ''}`,
    avisoDisponibilidad,
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    ok: true,
    data: {
      leadId: lead.id,
      barcoId: elegido.id,
      barcoNombre: elegido.nombre,
      capacidad: elegido.capacidad || null,
      fecha,
      claveFranja: franjaElegida,
      franjaHoras: franja.horas,
      precioBase,
      margen: 0,
      total: precioBase,
      mensaje: mensajeIA ?? plantilla,
      origen: mensajeIA ? 'ia' : 'heuristica',
      motivo,
    },
  };
}

/**
 * Convertir un lead en propuesta con la franja bloqueada en TBC
 * (v3 §5.2 pasos 2–3): vincula/crea el cliente, crea la propuesta con su margen
 * y retiene la franja. Si el bloqueo falla, la propuesta se deshace.
 */
export async function convertirLeadAPropuesta(
  input: z.input<typeof conversionSchema>
): Promise<ResultadoAccion<ConversionLeadResultado>> {
  const parsed = conversionSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: zodMessage(parsed.error) };

  const contexto = await obtenerContextoSesion();
  if (!contexto) return { ok: false, error: 'Sesión no válida.' };

  const empresa = contexto.empresaActiva;
  if (empresa && !contexto.esAdminPlataforma && !tieneTipo(empresa, 'agencia')) {
    return { ok: false, error: 'Solo una agencia puede convertir leads en propuestas.' };
  }

  const supabase = await createClient();
  const { data: lead, error: leadError } = await supabase
    .from('leads')
    .select(
      'id, agencia_id, client_id, first_name, last_name, email, phone, source, status, proveniencia, proveniencia_detalle, referido_por'
    )
    .eq('id', parsed.data.leadId)
    .maybeSingle();

  if (leadError) return { ok: false, error: leadError.message };
  if (!lead) return { ok: false, error: 'Lead no encontrado.' };
  if (
    lead.agencia_id &&
    empresa &&
    lead.agencia_id !== empresa.empresaId &&
    !contexto.esAdminPlataforma
  ) {
    return { ok: false, error: 'Ese lead pertenece a otra agencia.' };
  }

  // 1. Cliente: el ya vinculado al lead o el que coincida por email en la agencia.
  let clienteId = lead.client_id ?? null;
  let aviso: string | null = null;
  let clienteExistente: {
    id: string;
    proveniencia: string | null;
    proveniencia_detalle: string | null;
    referido_por: string | null;
  } | null = null;

  if (!clienteId && lead.email) {
    const { data: existente } = await supabase
      .from('clientes')
      .select('id, proveniencia, proveniencia_detalle, referido_por')
      .eq('email', lead.email)
      .maybeSingle();
    if (existente) {
      clienteId = existente.id;
      clienteExistente = existente;
    }
  }

  if (!clienteId) {
    const creado = await crearCliente({
      nombre: lead.first_name?.trim() || 'Cliente',
      apellidos: lead.last_name?.trim() || 'Sin apellidos',
      email: lead.email ?? '',
      // Los leads anteriores a la Fase 4 pueden tener el teléfono sin prefijo:
      // se normaliza para que la validación internacional no rechace el cliente.
      telefono: normalizarTelefono(lead.phone),
      // El formulario público recoge el consentimiento de forma explícita.
      consentimientoRgpd: lead.source === 'formulario_web',
      // Bloque 3: el cliente hereda cómo nos conoció y quién lo refirió.
      proveniencia: lead.proveniencia ?? '',
      provenienciaDetalle: lead.proveniencia_detalle ?? '',
      referidoPor: lead.referido_por ?? '',
    });
    if (!creado.ok) return { ok: false, error: `No se pudo crear el cliente: ${creado.error}` };
    clienteId = creado.data.clienteId;
  } else if (clienteExistente && lead.proveniencia) {
    // Cliente ya existente: se completa la proveniencia que falte, sin
    // sobrescribir lo que la agencia ya haya corregido a mano.
    const cambios: {
      proveniencia?: string;
      proveniencia_detalle?: string | null;
      referido_por?: string | null;
    } = {};

    if (!clienteExistente.proveniencia) cambios.proveniencia = lead.proveniencia;
    if (!clienteExistente.proveniencia_detalle && lead.proveniencia_detalle) {
      cambios.proveniencia_detalle = lead.proveniencia_detalle;
    }
    if (!clienteExistente.referido_por && lead.referido_por) {
      cambios.referido_por = lead.referido_por;
    }

    if (Object.keys(cambios).length > 0) {
      const { error: herenciaError } = await supabase
        .from('clientes')
        .update(cambios)
        .eq('id', clienteExistente.id);

      if (herenciaError) {
        console.error('Herencia de proveniencia al cliente:', herenciaError.message);
      }
    }
  }

  // 2. Propuesta: precio base del barco + margen de agencia (v3 §5.2 paso 2).
  const propuesta = await crearPropuesta({
    clienteId,
    barcoId: parsed.data.barcoId,
    fecha: parsed.data.fecha,
    claveFranja: parsed.data.claveFranja,
    precio: parsed.data.precioBase,
    margenAgencia: parsed.data.margen,
  });

  if (!propuesta.ok) {
    return { ok: false, error: `No se pudo crear la propuesta: ${propuesta.error}` };
  }
  const propuestaId = propuesta.data.propuestaId;

  // 3. TBC: la oferta no existe sin la franja bloqueada (v3 §5.2 paso 3).
  const tbc = await crearTbc({
    barcoId: parsed.data.barcoId,
    fecha: parsed.data.fecha,
    claveFranja: parsed.data.claveFranja,
    ...(empresa ? { agenciaId: empresa.empresaId } : {}),
  });

  if (!tbc.ok) {
    const { error: borradoError } = await supabase
      .from('propuestas')
      .delete()
      .eq('id', propuestaId);

    const sufijo = borradoError
      ? ` No se pudo deshacer la propuesta (${borradoError.message}): elimínala a mano en Propuestas.`
      : ' La propuesta no se ha creado.';

    return { ok: false, error: `No se pudo bloquear la franja: ${tbc.error}.${sufijo}` };
  }

  // 4. Lead convertido y vinculado a su cliente (CRM).
  const { error: actualizacionError } = await supabase
    .from('leads')
    .update({ status: 'convertido', client_id: clienteId })
    .eq('id', lead.id);

  if (actualizacionError) {
    aviso = `La propuesta se creó, pero el lead no se pudo marcar como convertido: ${actualizacionError.message}`;
  }

  // 5. Enlace del portal público para enviarlo por WhatsApp o email.
  const { data: barco } = await supabase
    .from('barcos')
    .select('nombre')
    .eq('id', parsed.data.barcoId)
    .maybeSingle();

  const portalUrl = `${await origenPublico()}/client/${propuestaId}`;
  const mensajeBase =
    parsed.data.mensaje?.trim() ||
    `Hola ${lead.first_name ?? ''}, te envío la propuesta para tu charter. Puedes verla y confirmarla aquí:`;

  const mensajeFinal = mensajeBase.includes(portalUrl)
    ? mensajeBase
    : `${mensajeBase}

${portalUrl}`;

  revalidatePath('/dashboard/leads');
  revalidatePath('/dashboard/proposals');

  return {
    ok: true,
    data: {
      propuestaId,
      clienteId,
      portalUrl,
      mensaje: mensajeFinal,
      barcoNombre: barco?.nombre ?? 'Barco',
      tbcExpiraEl: tbc.data.expiraEl,
      aviso,
    },
  };
}
