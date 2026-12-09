-- =============================================================================
-- 0024_fase7_media_agencia_pdf_y_whatsapp.sql — Bloque 1 de mejoras de negocio
--
-- Referencias: v3 §3.3 (aislamiento y permisos), §4 #7 (barcos), §4 #2
--              (empresas) y §5.2 (propuesta personalizada al cliente).
--
-- Contenido:
--   1. `barcos.ficha_pdf_url`: ficha técnica en PDF de cada embarcación.
--   2. `empresas.whatsapp_comercial` y `empresas.plantilla_bienvenida_lead`:
--      contacto directo del agente por WhatsApp y mensaje automático de la
--      agencia para los leads nuevos.
--   3. Tabla `public.barco_media_agencia`: galería **propia** de cada agencia
--      por barco (fotos propias, si suma las del armador y si muestra el botón
--      de descarga de la ficha PDF) con RLS estricto por membresía.
--   4. Bucket de Storage `barcos-docs` para los PDF (10 MB, lectura pública y
--      escritura/borrado solo en la carpeta del usuario autenticado).
--
-- Es idempotente: se puede reaplicar sin duplicar columnas, tabla, buckets ni
-- políticas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Ficha técnica en PDF del barco
-- -----------------------------------------------------------------------------
ALTER TABLE public.barcos
    ADD COLUMN IF NOT EXISTS ficha_pdf_url text;

COMMENT ON COLUMN public.barcos.ficha_pdf_url IS
    'URL pública de la ficha técnica en PDF del barco (bucket `barcos-docs`). El armador la sube desde Flota y la agencia decide si el cliente puede descargarla.';

-- -----------------------------------------------------------------------------
-- 2. Contacto comercial y mensajes automáticos de la empresa
-- -----------------------------------------------------------------------------
ALTER TABLE public.empresas
    ADD COLUMN IF NOT EXISTS whatsapp_comercial text,
    ADD COLUMN IF NOT EXISTS plantilla_bienvenida_lead text;

COMMENT ON COLUMN public.empresas.whatsapp_comercial IS
    'WhatsApp comercial del agente/agencia en formato internacional (+<prefijo><dígitos>). Es el destino del botón «WhatsApp Directo» del portal del cliente.';

COMMENT ON COLUMN public.empresas.plantilla_bienvenida_lead IS
    'Mensaje de bienvenida que la agencia envía a un lead nuevo por WhatsApp. Admite los marcadores {nombre}, {barco}, {fecha} y {agencia}.';

-- -----------------------------------------------------------------------------
-- 3. Galería propia de la agencia por barco
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barco_media_agencia (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    agencia_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
    barco_id uuid NOT NULL REFERENCES public.barcos (id) ON DELETE CASCADE,
    imagenes text[] NOT NULL DEFAULT '{}'::text[],
    incluir_fotos_armador boolean NOT NULL DEFAULT true,
    mostrar_ficha_pdf boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT barco_media_agencia_agencia_barco_key UNIQUE (agencia_id, barco_id)
);

CREATE INDEX IF NOT EXISTS barco_media_agencia_barco_idx
    ON public.barco_media_agencia (barco_id);

CREATE INDEX IF NOT EXISTS barco_media_agencia_agencia_idx
    ON public.barco_media_agencia (agencia_id);

COMMENT ON TABLE public.barco_media_agencia IS
    'Presentación propia de la agencia para un barco autorizado por su acuerdo: fotos propias, si suma las del armador y si muestra la descarga de la ficha PDF (v3 §3.3 y §5.2).';

COMMENT ON COLUMN public.barco_media_agencia.imagenes IS
    'Fotos propias de la agencia (URLs públicas del bucket `barcos-media`, carpeta `<auth.uid()>/…`). El primer elemento es la portada de la agencia.';

ALTER TABLE public.barco_media_agencia ENABLE ROW LEVEL SECURITY;

-- RLS estricto por tenant: solo los miembros activos de la agencia dueña de la
-- fila (más el admin de plataforma) pueden leerla o modificarla. El armador no
-- ve las fotos ni las preferencias comerciales de la agencia.
REVOKE ALL ON public.barco_media_agencia FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.barco_media_agencia TO authenticated;

DROP POLICY IF EXISTS barco_media_agencia_select ON public.barco_media_agencia;
CREATE POLICY barco_media_agencia_select
    ON public.barco_media_agencia
    FOR SELECT
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS barco_media_agencia_insert ON public.barco_media_agencia;
CREATE POLICY barco_media_agencia_insert
    ON public.barco_media_agencia
    FOR INSERT
    TO authenticated
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS barco_media_agencia_update ON public.barco_media_agencia;
CREATE POLICY barco_media_agencia_update
    ON public.barco_media_agencia
    FOR UPDATE
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id))
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS barco_media_agencia_delete ON public.barco_media_agencia;
CREATE POLICY barco_media_agencia_delete
    ON public.barco_media_agencia
    FOR DELETE
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

-- -----------------------------------------------------------------------------
-- 4. Storage: bucket de documentos (ficha PDF) + políticas por carpeta propia
-- -----------------------------------------------------------------------------
-- Los PDF son catálogo comercial (ficha técnica de la embarcación) y se
-- muestran al cliente sin sesión en el portal de la propuesta, igual que las
-- fotos del bucket `barcos-media`.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'barcos-docs',
    'barcos-docs',
    true,
    10485760, -- 10 MB
    ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE
    SET public             = excluded.public,
        file_size_limit    = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

-- Lectura pública de fotos, avatares y fichas PDF.
DROP POLICY IF EXISTS "media_lectura_publica" ON storage.objects;
CREATE POLICY "media_lectura_publica"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id IN ('barcos-media', 'avatares', 'barcos-docs'));

-- Escritura: solo usuarios autenticados y **solo** en su carpeta
-- (`<auth.uid()>/…`). La primera carpeta de la ruta es el identificador de Auth.
DROP POLICY IF EXISTS "media_alta_carpeta_propia" ON storage.objects;
CREATE POLICY "media_alta_carpeta_propia"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('barcos-media', 'avatares', 'barcos-docs')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

DROP POLICY IF EXISTS "media_edicion_carpeta_propia" ON storage.objects;
CREATE POLICY "media_edicion_carpeta_propia"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('barcos-media', 'avatares', 'barcos-docs')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id IN ('barcos-media', 'avatares', 'barcos-docs')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

DROP POLICY IF EXISTS "media_borrado_carpeta_propia" ON storage.objects;
CREATE POLICY "media_borrado_carpeta_propia"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('barcos-media', 'avatares', 'barcos-docs')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

NOTIFY pgrst, 'reload schema';
