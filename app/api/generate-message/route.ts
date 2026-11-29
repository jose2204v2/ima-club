import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/utils/server';

/**
 * Genera un mensaje comercial con IA para un lead (dashboard de la agencia).
 * Requiere sesión: ya no usa un cliente anónimo global ni la anon key.
 */

const leadSchema = z.object({
  first_name: z.string().trim().min(1, 'El lead no tiene nombre'),
  last_name: z.string().trim().optional(),
  email: z.string().trim().optional(),
  source: z.string().trim().optional(),
  budget: z.union([z.number(), z.string()]).nullish(),
  personas: z.string().trim().optional(),
  fecha: z.string().trim().optional(),
  duracion: z.string().trim().optional(),
});

const bodySchema = z.object({ lead: leadSchema });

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
      return NextResponse.json(
        { error: parsed.error.issues.map((issue) => issue.message).join(' · ') },
        { status: 400 }
      );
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

    const userPrompt = `Datos del Lead:
    - Nombre: ${lead.first_name} ${lead.last_name ?? ''}
    - Email: ${lead.email || 'No especificado'}
    - Origen: ${lead.source || 'No especificado'}
    - Presupuesto aproximado: ${lead.budget ? lead.budget + ' €' : 'No especificado'}
    - Personas: ${lead.personas || 'No especificado'}
    - Fecha deseada: ${lead.fecha || 'No especificada'}
    - Duración: ${lead.duracion || 'No especificada'}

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
