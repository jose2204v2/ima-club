import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createClient } from '@/utils/server';

/**
 * Genera una propuesta automática desde un lead (dashboard de la agencia).
 *
 * Seguridad: requiere sesión (`@supabase/ssr` con cookies); ya no usa la anon
 * key ni un cliente global. Crea el TBC con `reservar_tbc`; si la franja no se
 * puede retener, la propuesta se deshace.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Las columnas opcionales de `leads` llegan de Supabase como `null` cuando
 * están vacías: `.nullish()` acepta `null` y `undefined` sin rechazar el lead.
 */
const leadSchema = z.object({
  id: z.string().regex(UUID_RE, 'Lead inválido').nullish(),
  first_name: z.string().trim().nullish(),
  last_name: z.string().trim().nullish(),
  email: z.string().trim().nullish(),
  phone: z.string().trim().nullish(),
  personas: z.union([z.number(), z.string()]).nullish(),
  fecha: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha del lead inválida (YYYY-MM-DD)')
    .nullish(),
  duracion: z.string().trim().max(120, 'Franja inválida').nullish(),
});

const bodySchema = z.object({ lead: leadSchema });

const getDurationFromTimeSlot = (timeSlot: string): number => {
  if (timeSlot.includes('Full Day') || timeSlot.includes('7h')) return 7;
  return 3.5;
};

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
    const nombreCliente = lead.first_name ?? lead.last_name ?? 'Cliente sin nombre';

    // 1. Buscar o crear el cliente (RLS: agencia propietaria por defecto).
    let clientId = '';
    if (lead.email) {
      const { data: existingClient } = await supabase
        .from('clientes')
        .select('id')
        .eq('email', lead.email)
        .maybeSingle();
      if (existingClient) clientId = existingClient.id;
    }

    if (!clientId) {
      const { data: newClient, error: clientErr } = await supabase
        .from('clientes')
        .insert([
          {
            nombre: nombreCliente,
            apellidos: lead.last_name ?? '',
            email: lead.email || null,
            phone: lead.phone || null,
          },
        ])
        .select('id')
        .single();

      if (clientErr) throw new Error('Error creando cliente: ' + clientErr.message);
      clientId = newClient.id;
    }

    // 2. Buscar el barco ideal entre la flota autorizada por el acuerdo.
    const { data: barcos, error: barcosError } = await supabase
      .from('barcos')
      .select('*')
      .eq('activo', true);

    if (barcosError) throw new Error('Error leyendo la flota: ' + barcosError.message);
    if (!barcos || barcos.length === 0) throw new Error('No hay barcos en la flota.');

    const requestedPax = parseInt(String(lead.personas ?? ''), 10) || 1;
    const selectedBoat = barcos.find((b) => b.capacidad >= requestedPax) || barcos[0];

    const proposalDate = lead.fecha || new Date(Date.now() + 86400000).toISOString().split('T')[0];
    const timeSlot = lead.duracion || '10:00-13:30 (Morning)';
    const duration = getDurationFromTimeSlot(timeSlot);

    // 3. Tarifa aplicable.
    const { data: rates } = await supabase
      .from('tarifas')
      .select('*, temporadas(name, start_date, end_date)')
      .eq('barco_id', selectedBoat.id)
      .eq('duracion_horas', duration);

    const applicableRate = rates?.find((r) => {
      if (!r.temporadas?.start_date || !r.temporadas?.end_date) return false;
      const targetDate = proposalDate.split('T')[0];
      const start = r.temporadas.start_date.split('T')[0];
      const end = r.temporadas.end_date.split('T')[0];
      return targetDate >= start && targetDate <= end;
    });

    let finalPrice = selectedBoat.precio_base;
    if (applicableRate) {
      finalPrice =
        applicableRate.price -
        (applicableRate.price * (Number(applicableRate.discount_pct ?? 0) / 100));
    }

    // 4. Crear la propuesta.
    const { data: proposal, error: propErr } = await supabase
      .from('propuestas')
      .insert([
        {
          cliente_id: clientId,
          barco_id: selectedBoat.id,
          fecha: proposalDate,
          clave_franja: timeSlot,
          base_price: finalPrice,
          total_price: finalPrice,
          status: 'borrador',
        },
      ])
      .select('id')
      .single();

    if (propErr) throw new Error('Error creando propuesta: ' + propErr.message);

    // 5. Retener la franja (TBC transaccional). Sin TBC no hay propuesta.
    const { error: tbcError } = await supabase.rpc('reservar_tbc', {
      p_barco_id: selectedBoat.id,
      p_fecha: proposalDate,
      p_clave_franja: timeSlot,
      p_agencia_id: null,
    });

    if (tbcError) {
      await supabase.from('propuestas').delete().eq('id', proposal.id);
      // 0047: sin acuerdo firmado entre agencia y armador no hay TBC.
      const mensajeAcuerdo = tbcError.message.includes('Acuerdo pendiente de firma')
        ? 'Tu acuerdo con el armador está pendiente de firma: firma en «Acuerdos» antes de crear propuestas con este barco.'
        : null;
      return NextResponse.json(
        { error: mensajeAcuerdo ?? 'No se pudo retener la franja: ' + tbcError.message },
        { status: 409 }
      );
    }

    // 6. Abrir la conversación del portal (idempotente por propuesta).
    await supabase
      .from('conversaciones')
      .upsert({ propuesta_id: proposal.id }, { onConflict: 'propuesta_id' });

    if (lead.id) {
      await supabase.from('leads').update({ status: 'contactado' }).eq('id', lead.id);
    }

    // 7. Mensaje comercial con IA (si hay clave configurada).
    const origin = req.headers.get('origin') ?? process.env.NEXT_PUBLIC_SITE_URL ?? '';
    const portalLink = `${origin}/client/${proposal.id}`;
    let message = `Hola ${nombreCliente}, te enviamos la propuesta para ${selectedBoat.nombre} (${finalPrice} €). Puedes verla y aceptarla aquí: ${portalLink}`;

    if (process.env.DEEPSEEK_API_KEY) {
      try {
        const response = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`,
          },
          body: JSON.stringify({
            model: 'deepseek-chat',
            messages: [
              {
                role: 'system',
                content:
                  'Eres un agente comercial de IMA Club. Redacta un mensaje entusiasta presentando la propuesta. Incluye el enlace al final.',
              },
              {
                role: 'user',
                content: `Cliente: ${nombreCliente}. Barco: ${selectedBoat.nombre}. Precio: ${finalPrice}€. Fecha: ${proposalDate}. Enlace: ${portalLink}`,
              },
            ],
            temperature: 0.7,
          }),
        });

        if (response.ok) {
          const aiData = await response.json();
          const content = aiData?.choices?.[0]?.message?.content;
          if (typeof content === 'string' && content.trim().length > 0) message = content;
        }
      } catch {
        // Si la IA falla, se devuelve el mensaje base con el enlace.
      }
    }

    return NextResponse.json({
      success: true,
      proposalId: proposal.id,
      boatName: selectedBoat.nombre,
      message,
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : 'Error interno';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
