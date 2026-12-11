import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { Anchor } from 'lucide-react';
import { createAdminClient } from '@/utils/supabase-admin';
import { esSlugLegal, type SlugLegal } from '@/utils/terminos';
import FooterLegal from '@/app/components/FooterLegal';

export const dynamic = 'force-dynamic';

/**
 * Páginas públicas legales (Fase 15): `/legal/[slug]`.
 *
 * - LSSI-CE art. 10: identidad del titular (razón social, NIF/CIF, domicilio y
 *   email) leída de `config_plataforma`. Editable en `/dashboard/admin`.
 * - RGPD/LOPDGDD: política de privacidad (responsable, finalidades, bases,
 *   derechos y conservación).
 * - Cookies: solo técnicas/estrictamente necesarias (sesión Supabase Auth y
 *   pago Stripe con 3DS); sin analítica ni marketing de terceros.
 * - TRLGDCU: condiciones con información precontractual (art. 97) y excepción
 *   de desistimiento del art. 103.l) para ocio con fecha determinada.
 *
 * Los textos por defecto viven aquí; el texto adicional de `config_plataforma`
 * (`texto_*`) se añade al final. Sin service role se usan los valores `0032`.
 */

const TITULOS: Record<SlugLegal, string> = {
  'aviso-legal': 'Aviso legal',
  privacidad: 'Política de privacidad',
  cookies: 'Política de cookies',
  condiciones: 'Condiciones de contratación',
};

const IDENTIDAD_POR_DEFECTO = {
  razonSocial: 'Boating Ibiza (Pendiente datos fiscales SL)',
  nifCif: 'Pendiente NIF/CIF',
  domicilio: 'Ibiza, Illes Balears, España',
  emailLegal: 'legal@boatingibiza.com',
};

type IdentidadLegal = typeof IDENTIDAD_POR_DEFECTO & { textoAdicional: string | null };

async function cargarIdentidad(slug: SlugLegal): Promise<IdentidadLegal> {
  const columna =
    slug === 'aviso-legal'
      ? 'texto_aviso_legal'
      : slug === 'privacidad'
        ? 'texto_privacidad'
        : slug === 'cookies'
          ? 'texto_cookies'
          : 'texto_condiciones_plataforma';

  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from('config_plataforma')
      .select(`razon_social, nif_cif, domicilio_fiscal, email_legal, ${columna}`)
      .eq('id', 1)
      .maybeSingle();

    if (!data) return { ...IDENTIDAD_POR_DEFECTO, textoAdicional: null };

    const fila = data as Record<string, unknown>;
    const texto = (clave: string) =>
      typeof fila[clave] === 'string' && (fila[clave] as string).trim() !== ''
        ? (fila[clave] as string)
        : null;

    return {
      razonSocial: texto('razon_social') ?? IDENTIDAD_POR_DEFECTO.razonSocial,
      nifCif: texto('nif_cif') ?? IDENTIDAD_POR_DEFECTO.nifCif,
      domicilio: texto('domicilio_fiscal') ?? IDENTIDAD_POR_DEFECTO.domicilio,
      emailLegal: texto('email_legal') ?? IDENTIDAD_POR_DEFECTO.emailLegal,
      textoAdicional: texto(columna),
    };
  } catch {
    return { ...IDENTIDAD_POR_DEFECTO, textoAdicional: null };
  }
}

function parrafosPorDefecto(slug: SlugLegal, identidad: IdentidadLegal): string[] {
  switch (slug) {
    case 'aviso-legal':
      return [
        `Titular: ${identidad.razonSocial}. NIF/CIF: ${identidad.nifCif}. Domicilio fiscal: ${identidad.domicilio}. Email de contacto: ${identidad.emailLegal}.`,
        'Este sitio web es una plataforma de intermediación para la reserva de charters náuticos privados en Ibiza y Formentera (LSSI-CE, Ley 34/2002, art. 10). La contratación del charter se formaliza entre el cliente, la agencia y el armador conforme a las Condiciones de contratación.',
        'El acceso al sitio atribuye la condición de usuario y supone la aceptación de este Aviso legal. El titular no se hace responsable de los contenidos enlazados desde este sitio ni de los daños derivados de un uso indebido por terceros.',
        'Propiedad intelectual: los contenidos de la plataforma (textos, diseño y marca) pertenecen a su titular o a las empresas que operan en ella. Queda prohibida su reproducción sin autorización, salvo cita con atribución.',
      ];
    case 'privacidad':
      return [
        `Responsable del tratamiento: ${identidad.razonSocial} (NIF/CIF ${identidad.nifCif}), ${identidad.domicilio}. Contacto para el ejercicio de derechos: ${identidad.emailLegal}.`,
        'Datos tratados: los facilitados en el formulario público de captación (nombre, email, teléfono, fecha, invitados y notas), los necesarios para la propuesta y la reserva (cliente, pasajeros y contrato de embarque) y los datos técnicos de sesión. No se recaban categorías especiales de datos.',
        'Finalidades y base jurídica: gestionar tu solicitud y preparar tu propuesta (consentimiento y medidas precontractuales, RGPD art. 6.1.a/b), formalizar y ejecutar la reserva y el pago (ejecución del contrato, art. 6.1.b), cumplir obligaciones fiscales y contables (art. 6.1.c) y asegurar la plataforma frente a abusos (interés legítimo, art. 6.1.f).',
        'Destinatarios: la agencia creadora de la propuesta, el armador del barco y los encargados estrictamente necesarios: Supabase (alojamiento y autenticación), Stripe (procesamiento de pagos, que no recibe el número completo de tarjeta en nuestros servidores) y, en su caso, proveedores de email/WhatsApp transaccionales. No se venden datos personales.',
        'Plazos de conservación: los datos de la solicitud se conservan mientras dure la relación y, después, los bloqueos exigidos por la normativa fiscal y de consumo (hasta 6 años). Puedes retirar el consentimiento en cualquier momento escribiendo a nuestro email legal.',
        'Derechos: acceso, rectificación, supresión, oposición, limitación del tratamiento y portabilidad (RGPD arts. 15–22 y LOPDGDD). Escríbenos a nuestro email legal y responderemos en el plazo de un mes. También puedes reclamar ante la Agencia Española de Protección de Datos (www.aepd.es).',
      ];
    case 'cookies':
      return [
        'Utilizamos únicamente cookies técnicas y estrictamente necesarias para que el servicio funcione: la cookie de sesión de autenticación (Supabase Auth) en el panel de empresas y los elementos de seguridad del pago procesado por Stripe (incluida la verificación 3D Secure cuando tu banco la exige).',
        'No utilizamos cookies de analítica, publicidad ni de terceros con fines de seguimiento: por eso no se muestra ningún banner de consentimiento de cookies analíticas. Si en el futuro se añadieran, se pediría el consentimiento previo conforme a la LSSI-CE (art. 22.2) y a la guía de la AEPD.',
        'Puedes bloquear o eliminar las cookies desde los ajustes de tu navegador; ten en cuenta que sin la cookie de sesión no podrás mantener la sesión abierta en el panel.',
      ];
    case 'condiciones':
      return [
        `Identificación del vendedor: ${identidad.razonSocial} (NIF/CIF ${identidad.nifCif}), ${identidad.domicilio}. Contacto: ${identidad.emailLegal}. La plataforma actúa como intermediario entre el cliente, la agencia y el armador; cada empresa cobradora de tu propuesta es la prestadora del servicio contratado.`,
        'Información precontractual (TRLGDCU art. 97): el portal de tu propuesta muestra el desglose completo antes del pago (concepto, empresa destinataria e importe de cada línea, depósito cobrable hoy y saldo a pagar el día del charter), la modalidad de tarifa (todo incluido o solo barco) y la política de cancelación aplicable. El pago se procesa con tarjeta a través de Stripe, con las garantías de la PSD2 y, cuando tu banco lo exige, verificación 3D Secure.',
        'Precio y pago: hoy se cobra el depósito indicado en tu propuesta (base del barco más margen de agencia, extras prepago y tasa de plataforma cuando aplique). El saldo del barco se abona el día del embarque en los términos mostrados. Los importes incluyen IVA cuando así se indica en la línea correspondiente.',
        'Cancelación y reembolsos: se aplica la política de cancelación de la empresa prestadora mostrada en tu reserva (tramos según los días restantes). Si la cancelación procede del armador, el reembolso es íntegro, incluida la tasa de plataforma. Los reembolsos se emiten al método de pago original a través de Stripe.',
        'Desistimiento (TRLGDCU art. 103.l): al tratarse de servicios de ocio vinculados a una fecha o periodo de ejecución determinado (la franja de charter retenida para ti), no aplica el derecho de desistimiento de 14 días del art. 102. En su lugar, rige la política de cancelación anterior. Tu aceptación queda registrada con fecha y versión de estos términos antes del cargo.',
        'Responsabilidad y fuerza mayor: la agencia y el armador responden del servicio en sus ámbitos. Los supuestos de fuerza mayor (meteorología adversa, avería, emergencia médica) se tratan conforme a la política de cancelación y al contrato de embarque, con reprogramación o reembolso según el caso.',
        'Legislación aplicable: española. Para cualquier controversia, las partes se someten a los juzgados y tribunales que correspondan conforme a la normativa de consumo.',
      ];
  }
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  if (!esSlugLegal(slug)) return { title: 'Información legal · Boating Ibiza' };
  return {
    title: `${TITULOS[slug]} · Boating Ibiza`,
    description: TITULOS[slug],
  };
}

export default async function LegalPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!esSlugLegal(slug)) notFound();

  const identidad = await cargarIdentidad(slug);
  const parrafos = parrafosPorDefecto(slug, identidad);

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-10 text-lux-ink md:py-14">
      <div className="pointer-events-none absolute -left-24 -top-28 h-80 w-80 rounded-full bg-lux-turquoise/12 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-lux-champagne/18 blur-3xl" />

      <main className="relative z-10 mx-auto w-full max-w-3xl">
        <header className="mb-6 text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-lux-navy to-lux-sea text-white shadow-[0_16px_32px_-18px_rgba(7,26,47,0.9)] ring-1 ring-white/40">
            <Anchor size={26} />
          </div>
          <p className="lux-eyebrow">Boating Ibiza</p>
          <h1 className="mt-2 font-display text-4xl font-semibold tracking-tight text-lux-ink">
            {TITULOS[slug]}
          </h1>
          <div className="gold-line mx-auto mt-4 w-28" />
        </header>

        <article className="card-luxury space-y-4 p-6 text-sm leading-relaxed text-slate-700 md:p-8">
          {parrafos.map((parrafo, indice) => (
            <p key={indice}>{parrafo}</p>
          ))}

          {identidad.textoAdicional ? (
            <div className="space-y-4 border-t border-slate-900/8 pt-4">
              {identidad.textoAdicional
                .split(/\n{2,}/)
                .map((bloque) => bloque.trim())
                .filter(Boolean)
                .map((bloque, indice) => (
                  <p key={indice}>{bloque}</p>
                ))}
            </div>
          ) : null}
        </article>

        <FooterLegal />
      </main>
    </div>
  );
}
