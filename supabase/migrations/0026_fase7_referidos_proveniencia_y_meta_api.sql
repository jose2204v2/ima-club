-- =============================================================================
-- 0026_fase7_referidos_proveniencia_y_meta_api.sql — Bloque 3 de la Fase 7
--
-- Referencias: v3 §3.3 (aislamiento por tenant), §5.2 (captación de leads),
--              §10 (analítica comercial) y §11 (automatizaciones y avisos).
--
-- Contenido:
--   1. `leads` y `clientes`: `proveniencia` (¿cómo nos conociste?), su
--      `proveniencia_detalle` (motivo libre cuando el canal es «Otro») y
--      `referido_por` (amigo, concierge o colaborador que trae al cliente).
--      Con índices para el cuadro de mando de proveniencia y el ranking de
--      referidos, y backfill de los leads históricos desde `leads.source`.
--   2. `empresas`: configuración opcional de **Meta WhatsApp Cloud API**
--      (`meta_phone_number_id`, `meta_whatsapp_token` y
--      `meta_template_bienvenida`). Si la agencia no la configura, la
--      automatización usa las variables de entorno globales
--      `META_PHONE_NUMBER_ID` y `META_WHATSAPP_TOKEN`, y si tampoco existen
--      degrada sin bloquear el alta del lead.
--
-- Es idempotente: se puede reaplicar sin duplicar columnas ni índices.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Proveniencia y referidos en leads y clientes
-- -----------------------------------------------------------------------------
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS proveniencia text,
    ADD COLUMN IF NOT EXISTS proveniencia_detalle text,
    ADD COLUMN IF NOT EXISTS referido_por text;

ALTER TABLE public.clientes
    ADD COLUMN IF NOT EXISTS proveniencia text,
    ADD COLUMN IF NOT EXISTS proveniencia_detalle text,
    ADD COLUMN IF NOT EXISTS referido_por text;

CREATE INDEX IF NOT EXISTS leads_proveniencia_idx
    ON public.leads (proveniencia);

CREATE INDEX IF NOT EXISTS leads_referido_por_idx
    ON public.leads (referido_por);

CREATE INDEX IF NOT EXISTS clientes_proveniencia_idx
    ON public.clientes (proveniencia);

CREATE INDEX IF NOT EXISTS clientes_referido_por_idx
    ON public.clientes (referido_por);

COMMENT ON COLUMN public.leads.proveniencia IS
    'Canal por el que nos conoció el cliente potencial: Instagram, WhatsApp, Web / Buscador, Recomendación / Referido, Hotel / Concierge, Agencia colaboradora u Otro.';

COMMENT ON COLUMN public.leads.proveniencia_detalle IS
    'Detalle libre cuando proveniencia = Otro (p. ej. «feria náutica de Barcelona»). Alimenta el desglose del gráfico de proveniencia.';

COMMENT ON COLUMN public.leads.referido_por IS
    'Persona que trae al cliente potencial: amigo, concierge del hotel o agencia colaboradora. Base del ranking de referidos.';

COMMENT ON COLUMN public.clientes.proveniencia IS
    'Canal por el que nos conoció el cliente. Se hereda automáticamente del lead al convertirlo en propuesta.';

COMMENT ON COLUMN public.clientes.proveniencia_detalle IS
    'Detalle libre cuando proveniencia = Otro. Se hereda del lead en la conversión.';

COMMENT ON COLUMN public.clientes.referido_por IS
    'Persona que trae al cliente. Se hereda del lead en la conversión y alimenta el ranking de referidos.';

-- Backfill de los leads históricos: `leads.source` ya guardaba el canal en los
-- registros del CRM (Instagram / WhatsApp / Web) y los del formulario público
-- (`formulario_web`). Solo se rellena `proveniencia` y nunca se sobrescribe.
UPDATE public.leads
SET proveniencia = CASE
    WHEN lower(coalesce(source, '')) LIKE '%instagram%' THEN 'Instagram'
    WHEN lower(coalesce(source, '')) LIKE '%whatsapp%' THEN 'WhatsApp'
    WHEN lower(coalesce(source, '')) LIKE '%web%'
      OR lower(coalesce(source, '')) LIKE '%formulario%' THEN 'Web / Buscador'
    WHEN lower(coalesce(source, '')) LIKE '%referid%'
      OR lower(coalesce(source, '')) LIKE '%recomend%' THEN 'Recomendación / Referido'
    WHEN lower(coalesce(source, '')) LIKE '%hotel%'
      OR lower(coalesce(source, '')) LIKE '%concierge%' THEN 'Hotel / Concierge'
    WHEN lower(coalesce(source, '')) LIKE '%agencia%' THEN 'Agencia colaboradora'
    ELSE NULL
END
WHERE proveniencia IS NULL
  AND source IS NOT NULL;

-- -----------------------------------------------------------------------------
-- 2. Meta WhatsApp Cloud API por agencia (opcional, con respaldo por entorno)
-- -----------------------------------------------------------------------------
ALTER TABLE public.empresas
    ADD COLUMN IF NOT EXISTS meta_phone_number_id text,
    ADD COLUMN IF NOT EXISTS meta_whatsapp_token text,
    ADD COLUMN IF NOT EXISTS meta_template_bienvenida text;

COMMENT ON COLUMN public.empresas.meta_phone_number_id IS
    'Phone Number ID de Meta WhatsApp Cloud API para la bienvenida automática al lead. Si es NULL se usa META_PHONE_NUMBER_ID del entorno.';

COMMENT ON COLUMN public.empresas.meta_whatsapp_token IS
    'Token permanente de Meta WhatsApp Cloud API de la agencia. Se guarda solo en servidor y nunca se devuelve al navegador; si es NULL se usa META_WHATSAPP_TOKEN.';

COMMENT ON COLUMN public.empresas.meta_template_bienvenida IS
    'Nombre de la plantilla aprobada en Meta (p. ej. bienvenida_charter) que se envía con las variables del lead. Vacío = mensaje de texto libre con la plantilla de bienvenida de la agencia.';
