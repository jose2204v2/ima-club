import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/utils/server';

/**
 * Genera un mensaje comercial con IA para un lead (dashboard de la agencia).
 * Requiere sesión: ya no usa un cliente anónimo global ni la anon key.
 */

/**
 * Las columnas opcionales de `leads` llegan de Supabase como `null` cuando
 * están vacías: `.nullish()` acepta `null` y `undefined` sin rechazar el lead.
 */
const textoOpcional = z.string().trim().nullish();
/** `budget` / `personas` / `guests` pueden llegar como número, texto o `null`. */
const numeroOTexto = z.union([z.number(), z.string()]).nullish();

const leadSchema = z.object({
  first_name: textoOpcional,
  last_name: textoOpcional,
  email: textoOpcional,
  phone: textoOpcional,
  source: textoOpcional,
  proveniencia: textoOpcional,
  proveniencia_detalle: textoOpcional,
  referido_por: textoOpcional,
  notes: textoOpcional,
  idioma: textoOpcional,
  budget: numeroOTexto,
  personas: numeroOTexto,
  guests: numeroOTexto,
  fecha: textoOpcional,
  duracion: textoOpcional,
});

const bodySchema = z.object({ lead: leadSchema });

/** Mensaje legible de una validación fallida, con el campo que la provocó. */
const mensajeErrores = (error: z.ZodError): string =>
  error.issues
    .map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
    .join(' · ');

export async function POST(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
    }

    const body = await req.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: mensajeErrores(parsed.error) }, { status: 400 });
    }
    const lead = parsed.data.lead;

    if (!process.env.DEEPSEEK_API_KEY) {
      return NextResponse.json({ error: 'DEEPSEEK_API_KEY no configurada' }, { status: 503 });
    }

    // La flota visible depende del RLS (acuerdos de la agencia).
    const { data: barcos, error: barcosError } = await supabase
      .from('barcos')
      .select('nombre, capacidad, precio_base')
      .eq('activo', true);

    if (barcosError) throw new Error('Error leyendo la flota: ' + barcosError.message);

    const flotaTexto =
      barcos
        ?.map(
          (b) =>
            `- ${b.nombre} (Capacidad: ${b.capacidad} pax, Precio base: ${b.precio_base}€)`
        )
        .join('\n') || 'No hay barcos registrados.';

    const systemPrompt = `Eres el Agente Comercial IA de IMA Club, una agencia de alquiler de yates en Ibiza.
    Tu tarea es analizar los datos de un Lead, evaluar su potencial comercial, recomendar un barco de nuestra flota y redactar un mensaje de WhatsApp/Email para el cliente.

    REGLAS ESTRICTAS:
    1. Devuelve ÚNICAMENTE un objeto JSON válido. No incluyas texto fuera del JSON.
    2. El JSON debe tener exactamente esta estructura:
    {
      "score": <número del 1 al 100 basado en presupuesto y claridad de datos>,
      "temperature": "<Caliente | Tibio | Frío>",
      "analysis": "<Breve análisis interno para el agente sobre el lead>",
      "recommended_boat": "<Nombre del barco recomendado o 'Ninguno'>",
      "objections": ["<Objeción 1 que podría tener el cliente>", "<Objeción 2>"],
      "message": "<El mensaje final listo para enviar al cliente>"
    }
    3. El "message" debe adaptarse al idioma del cliente (si el nombre o email parecen extranjeros, redacta en inglés; si no, en español).
    4. No inventes precios. Si el presupuesto es menor al precio base de los barcos, sugiere el más económico o indica que se puede ajustar.
    5. Firma el mensaje como "El equipo de IMA Club".
    6. Usa un tono entusiasta, profesional y adaptado al lujo de Ibiza con emojis marinos.`;

    const nombre = [lead.first_name, lead.last_name].filter(Boolean).join(' ').trim();
    const invitados = lead.personas ?? lead.guests;
    const presupuesto =
      lead.budget === null || lead.budget === undefined || lead.budget === ''
        ? 'No especificado'
        : `${lead.budget} €`;

    const userPrompt = `Datos del Lead:
    - Nombre: ${nombre || 'Sin nombre'}
    - Email: ${lead.email || 'No especificado'}
    - Teléfono: ${lead.phone || 'No especificado'}
    - Origen: ${lead.source || lead.proveniencia || 'No especificado'}
    - Referido por: ${lead.referido_por || 'No especificado'}
    - Idioma: ${lead.idioma || 'No especificado'}
    - Presupuesto estimado: ${presupuesto}
    - Personas: ${invitados === null || invitados === undefined || invitados === '' ? 'No especificado' : invitados}
    - Fecha deseada: ${lead.fecha || 'No especificada'}
    - Duración: ${lead.duracion || 'No especificada'}
    - Notas: ${lead.notes || 'No especificadas'}

    Nuestra flota actual disponible:
    ${flotaTexto}

    Por favor, analiza al cliente y devuelve el JSON con el mensaje.`;

    const response = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
      },
      body: JSON.stringify({
        model: 'deepseek-chat',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        temperature: 0.7,
        response_format: { type: 'json_object' },
        stream: false,
      }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => null);
      throw new Error(errorData?.error?.message || 'Error al conectar con DeepSeek');
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || content.trim().length === 0) {
      throw new Error('Respuesta vacía de DeepSeek');
    }

    return NextResponse.json(JSON.parse(content));
  } catch (error: unknown) {
    console.error('Error en DeepSeek:', error);
    const errorMessage = error instanceof Error ? error.message : 'Error interno desconocido';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
