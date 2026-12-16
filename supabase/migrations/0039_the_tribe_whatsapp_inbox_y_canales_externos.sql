-- Migration 0039: Bloque E – WhatsApp inbox y canales externos (THE TRIBE)
-- Crea public.whatsapp_conversaciones, public.whatsapp_mensajes,
-- public.canales_api_keys y public.barcos.ical_token.
-- RLS: private.es_admin_plataforma() OR private.es_miembro(empresa_id).

CREATE TABLE IF NOT EXISTS public.whatsapp_conversaciones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  telefono_cliente text NOT NULL,
  nombre_cliente text,
  ultimo_mensaje text,
  ultimo_mensaje_el timestamptz NOT NULL DEFAULT now(),
  no_leidos integer NOT NULL DEFAULT 0,
  CONSTRAINT whatsapp_conversaciones_empresa_telefono_key UNIQUE (empresa_id, telefono_cliente)
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_conv_empresa_ultimo ON public.whatsapp_conversaciones (empresa_id, ultimo_mensaje_el DESC);

CREATE TABLE IF NOT EXISTS public.whatsapp_mensajes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversacion_id uuid NOT NULL REFERENCES public.whatsapp_conversaciones(id) ON DELETE CASCADE,
  direccion text NOT NULL CHECK (direccion IN ('entrante', 'saliente')),
  cuerpo text NOT NULL,
  meta_message_id text,
  enviado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_msg_conv_creado ON public.whatsapp_mensajes (conversacion_id, created_at ASC);

ALTER TABLE public.whatsapp_conversaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_mensajes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS whatsapp_conversaciones_select ON public.whatsapp_conversaciones;
DROP POLICY IF EXISTS whatsapp_conversaciones_write ON public.whatsapp_conversaciones;
CREATE POLICY whatsapp_conversaciones_select ON public.whatsapp_conversaciones FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(whatsapp_conversaciones.empresa_id));
CREATE POLICY whatsapp_conversaciones_write ON public.whatsapp_conversaciones FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(whatsapp_conversaciones.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(whatsapp_conversaciones.empresa_id));
DROP POLICY IF EXISTS whatsapp_mensajes_select ON public.whatsapp_mensajes;
DROP POLICY IF EXISTS whatsapp_mensajes_write ON public.whatsapp_mensajes;
CREATE POLICY whatsapp_mensajes_select ON public.whatsapp_mensajes FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR EXISTS (SELECT 1 FROM public.whatsapp_conversaciones c WHERE c.id = whatsapp_mensajes.conversacion_id AND private.es_miembro(c.empresa_id)));
CREATE POLICY whatsapp_mensajes_write ON public.whatsapp_mensajes FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR EXISTS (SELECT 1 FROM public.whatsapp_conversaciones c WHERE c.id = whatsapp_mensajes.conversacion_id AND private.es_miembro(c.empresa_id)))
  WITH CHECK (private.es_admin_plataforma() OR EXISTS (SELECT 1 FROM public.whatsapp_conversaciones c WHERE c.id = whatsapp_mensajes.conversacion_id AND private.es_miembro(c.empresa_id)));
REVOKE ALL ON public.whatsapp_conversaciones FROM PUBLIC, anon;
REVOKE ALL ON public.whatsapp_mensajes FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_conversaciones TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.whatsapp_mensajes TO authenticated;

CREATE TABLE IF NOT EXISTS public.canales_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  key_prefijo text NOT NULL,
  key_hash text NOT NULL UNIQUE,
  activa boolean NOT NULL DEFAULT true,
  ultimo_uso_el timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_canales_keys_empresa ON public.canales_api_keys (empresa_id, activa);
ALTER TABLE public.canales_api_keys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS canales_api_keys_select ON public.canales_api_keys;
DROP POLICY IF EXISTS canales_api_keys_write ON public.canales_api_keys;
CREATE POLICY canales_api_keys_select ON public.canales_api_keys FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(canales_api_keys.empresa_id));
CREATE POLICY canales_api_keys_write ON public.canales_api_keys FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(canales_api_keys.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(canales_api_keys.empresa_id));
REVOKE ALL ON public.canales_api_keys FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.canales_api_keys TO authenticated;

ALTER TABLE public.barcos ADD COLUMN IF NOT EXISTS ical_token text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'barcos_ical_token_key' AND conrelid = 'public.barcos'::regclass) THEN
    ALTER TABLE public.barcos ADD CONSTRAINT barcos_ical_token_key UNIQUE (ical_token);
  END IF;
END $$;
UPDATE public.barcos SET ical_token = encode(extensions.gen_random_bytes(18), 'hex') WHERE ical_token IS NULL;

COMMENT ON TABLE public.whatsapp_conversaciones IS 'THE TRIBE Bloque E (0039): hilos WhatsApp por empresa y telefono.';
COMMENT ON TABLE public.whatsapp_mensajes IS 'THE TRIBE Bloque E (0039): mensajes entrantes/salientes de whatsapp_conversaciones.';
COMMENT ON TABLE public.canales_api_keys IS 'THE TRIBE Bloque E (0039): API keys (SHA-256) de canales externos Click&Boat/Viator por empresa armadora.';
NOTIFY pgrst, 'reload schema';
