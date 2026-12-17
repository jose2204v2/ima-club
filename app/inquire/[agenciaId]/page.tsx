import { notFound } from 'next/navigation';
import { Anchor, Clock3, Compass, ShieldCheck } from 'lucide-react';
import { createAdminClient } from '@/utils/supabase-admin';
import { ERROR_CONSULTA_PUBLICA, leerUuidDeRuta } from '@/utils/validacion';
import { parsearCaptacionVisual, resolverHeroMediaTipo } from '@/utils/captacion-visual';
import { digitosWhatsappAgencia } from '@/utils/whatsapp-comercial';
import FormularioCaptacion from './FormularioCaptacion';
import FooterLegal from '@/app/components/FooterLegal';

export const dynamic = 'force-dynamic';

const COLOR_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

const BENEFICIOS = [
  { icono: Compass, titulo: 'Ruta a medida', texto: 'Diseñamos el día contigo: calas, Formentera y sunset.' },
  { icono: Anchor, titulo: 'Flota verificada', texto: 'Barcos con tripulación, seguro y papeles en regla.' },
  { icono: Clock3, titulo: 'Respuesta en 24 h', texto: 'Un agente real revisa tu solicitud y te propone barco.' },
];

function NoConfigurado() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6 text-center text-lux-ink">
      <div className="card-luxury max-w-md p-8">
        <h1 className="font-display text-xl font-semibold text-lux-ink mb-2">
          Formulario no disponible
        </h1>
        <p className="text-sm text-slate-600">
          Falta configurar <code className="text-lux-ink">SUPABASE_SERVICE_ROLE_KEY</code> en el
          servidor. Contacta con la agencia por otro canal.
        </p>
      </div>
    </div>
  );
}

/** Aviso neutro: el motivo real queda en los logs del servidor (Fase 8). */
function ConsultaNoDisponible() {
  return (
    <div className="flex min-h-screen items-center justify-center px-6 text-center text-lux-ink">
      <div className="card-luxury max-w-md p-8">
        <h1 className="font-display text-xl font-semibold text-lux-ink mb-2">
          Formulario no disponible
        </h1>
        <p className="text-sm text-slate-600">{ERROR_CONSULTA_PUBLICA}</p>
      </div>
    </div>
  );
}

/**
 * Formulario público de captación de leads por agencia (v3 §3.3 y §5.2 paso 1).
 *
 * Server Component: lee **solo** el branding básico de la empresa con service
 * role (`nombre`, `brand_logo_url`, `brand_color`) y comprueba que sea de tipo
 * `agencia`. No expone barcos, tarifas, clientes ni comisiones.
 */
export default async function InquirePage({
  params,
}: {
  params: Promise<{ agenciaId: string }>;
}) {
  const { agenciaId } = await params;
  // Fase 8: validación del UUID de la ruta con Zod antes de consultar Supabase.
  const empresaId = leerUuidDeRuta(agenciaId);
  if (!empresaId) notFound();

  let admin: ReturnType<typeof createAdminClient>;
  try {
    admin = createAdminClient();
  } catch {
    return <NoConfigurado />;
  }

  const { data: empresa, error: empresaError } = await admin
    .from('empresas')
    .select(
      'id, nombre, tipos, brand_logo_url, brand_color, captacion_visual, whatsapp_comercial, cliente_contacto_telefono'
    )
    .eq('id', empresaId)
    .maybeSingle();

  if (empresaError) {
    // Nunca se pinta el error de Postgres en el formulario público.
    console.error('Captación pública · empresa:', empresaError.message);
    return <ConsultaNoDisponible />;
  }
  if (!empresa) notFound();

  const tipos = (empresa.tipos ?? []) as string[];
  if (!tipos.includes('agencia')) notFound();

  const nombre = empresa.nombre;
  const color =
    empresa.brand_color && COLOR_RE.test(empresa.brand_color.trim())
      ? empresa.brand_color.trim()
      : '#0284C7';
  const logo = empresa.brand_logo_url ?? null;
  const visual = parsearCaptacionVisual(empresa.captacion_visual);
  const colorEfectivo =
    visual.paleta === 'personalizada' && visual.color_primario ? visual.color_primario : color;
  const acento = visual.color_acento;
  const heroEsVideo = resolverHeroMediaTipo(visual.hero_media_tipo, visual.hero_imagen_url) === 'video';
  // 0046: botón de WhatsApp para todas las agencias (`vip` y `simple`), con
  // respaldo en el teléfono de contacto público si no hay número comercial.
  const whatsappNumero = digitosWhatsappAgencia(empresa);

  return (
    <div className="relative min-h-screen overflow-hidden px-4 py-12 text-lux-ink md:px-8">
      {visual.hero_imagen_url ? (
        <>
          {heroEsVideo ? (
            <video src={visual.hero_imagen_url} autoPlay muted loop playsInline aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={visual.hero_imagen_url} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20" aria-hidden="true" />
            </>
          )}
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-white/30 via-transparent to-lux-ivory/60" aria-hidden="true" />
        </>
      ) : null}
      <div className="pointer-events-none absolute -left-24 -top-28 h-80 w-80 rounded-full bg-lux-turquoise/12 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-20 h-96 w-96 rounded-full bg-lux-champagne/18 blur-3xl" />

      <div className="relative mx-auto grid w-full max-w-6xl gap-8 lg:grid-cols-[1.05fr_1fr] lg:items-start">
        <section className="animate-fade-in-up lg:sticky lg:top-12">
          <div className="flex items-center gap-3">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logo}
                alt={nombre}
                className="h-12 w-12 rounded-xl object-contain ring-1 ring-slate-900/8"
              />
            ) : (
              <span
                className="flex h-12 w-12 items-center justify-center rounded-xl text-white shadow-[var(--shadow-card)]"
                style={{ backgroundColor: color }}
              >
                <Anchor size={22} />
              </span>
            )}
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.22em]" style={{ color: acento }}>
                Private charter · Ibiza
              </p>
              <p className="font-display text-xl font-semibold tracking-tight text-lux-ink">
                {nombre}
              </p>
            </div>
          </div>

          <h1 className="mt-7 font-display text-4xl font-semibold leading-[1.05] tracking-tight text-lux-navy md:text-5xl">
            {visual.titulo_hero}
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-600">{visual.subtitulo_hero}</p>

          {visual.galeria_urls.length > 0 ? (
            <div className="mt-7 grid grid-cols-3 gap-2" aria-label="Galería de la agencia">
              {visual.galeria_urls.slice(0, 6).map((url, indice) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={`${url}-${indice}`} src={url} alt="" loading="lazy" className="h-24 w-full rounded-xl object-cover ring-1 ring-slate-900/8" />
              ))}
            </div>
          ) : null}

          <ul className="mt-7 space-y-3">
            {BENEFICIOS.map(({ icono: Icono, titulo, texto }) => (
              <li key={titulo} className="flex items-start gap-3">
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-lux-turquoise/10 text-lux-sea ring-1 ring-lux-turquoise/20">
                  <Icono size={16} />
                </span>
                <div>
                  <p className="text-sm font-semibold text-lux-ink">{titulo}</p>
                  <p className="text-xs leading-relaxed text-slate-500">{texto}</p>
                </div>
              </li>
            ))}
          </ul>

          <p className="mt-7 flex items-center gap-2 text-[11px] font-medium text-slate-500">
            <ShieldCheck size={14} className="text-lux-sea" /> Datos tratados solo para preparar tu
            propuesta · RGPD
          </p>
        </section>

        <section>
          <FormularioCaptacion
            agenciaId={empresa.id}
            agenciaNombre={nombre}
            color={colorEfectivo}
            colorAcento={acento}
            estiloTarjeta={visual.estilo_tarjeta}
            whatsappNumero={whatsappNumero}
          />
        </section>
      </div>
      <FooterLegal className="mt-10" />
    </div>
  );
}
