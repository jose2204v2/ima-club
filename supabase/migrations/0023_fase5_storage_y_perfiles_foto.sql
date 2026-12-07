-- =============================================================================
-- 0023 — Fase 5: Storage multimedia, foto de perfil y experiencias a bordo
-- Referencias: v3 §3.3 (aislamiento y permisos), §4 #2 (usuarios) y #7 (barcos)
--              y §5.2 (propuesta personalizada al cliente)
--
-- Contenido:
--   1. `usuarios.avatar_url` (foto de perfil profesional).
--   2. `barcos.imagenes` pasa de jsonb a **text[]** con default '{}' (galería
--      ordenada; el primer elemento es la portada) y `barcos.experiencias`
--      (`jsonb` con array de `{ titulo, descripcion, imagen_url }`).
--   3. Buckets de Storage `barcos-media` y `avatares` (públicos de lectura,
--      5 MB por archivo, solo imágenes) con políticas RLS en `storage.objects`:
--      lectura pública y escritura/borrado reservados a `authenticated` en sus
--      propias carpetas (la primera carpeta de la ruta es el `auth.uid()`).
--
-- Es idempotente: se puede reaplicar sin duplicar columnas, buckets ni políticas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Foto de perfil
-- -----------------------------------------------------------------------------
ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS avatar_url text;

COMMENT ON COLUMN public.usuarios.avatar_url IS
  'URL pública de la foto de perfil (bucket Storage `avatares`).';

-- -----------------------------------------------------------------------------
-- 2. Galería y experiencias del barco
-- -----------------------------------------------------------------------------
-- `imagenes` nació como jsonb. La galería real es una lista ordenada de URLs, así
-- que pasa a text[] conservando lo que hubiera (en el piloto estaba vacía).
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
      FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'barcos'
       AND column_name = 'imagenes'
       AND data_type = 'jsonb'
  ) THEN
    ALTER TABLE public.barcos DROP COLUMN IF EXISTS imagenes_tmp;
    ALTER TABLE public.barcos ADD COLUMN imagenes_tmp text[];

    UPDATE public.barcos b
       SET imagenes_tmp = COALESCE(
             (SELECT array_agg(valor)
                FROM jsonb_array_elements_text(b.imagenes) AS valor),
             '{}'::text[]
           )
     WHERE b.imagenes IS NOT NULL
       AND jsonb_typeof(b.imagenes) = 'array';

    ALTER TABLE public.barcos DROP COLUMN imagenes;
    ALTER TABLE public.barcos RENAME COLUMN imagenes_tmp TO imagenes;
  END IF;
END $$;

UPDATE public.barcos SET imagenes = '{}' WHERE imagenes IS NULL;

ALTER TABLE public.barcos ALTER COLUMN imagenes SET DEFAULT '{}'::text[];
ALTER TABLE public.barcos ALTER COLUMN imagenes SET NOT NULL;

COMMENT ON COLUMN public.barcos.imagenes IS
  'Galería de fotos del barco (URLs públicas del bucket `barcos-media`). El primer elemento es la portada principal.';

ALTER TABLE public.barcos
  ADD COLUMN IF NOT EXISTS experiencias jsonb NOT NULL DEFAULT '[]'::jsonb;

COMMENT ON COLUMN public.barcos.experiencias IS
  'Experiencias a bordo: array de { titulo, descripcion, imagen_url } que se muestran al cliente en la propuesta.';

-- -----------------------------------------------------------------------------
-- 3. Storage: buckets y políticas
-- -----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'barcos-media',
    'barcos-media',
    true,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  ),
  (
    'avatares',
    'avatares',
    true,
    5242880, -- 5 MB
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif']
  )
ON CONFLICT (id) DO UPDATE
  SET public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Lectura pública: las fotos de barcos y los avatares se muestran al cliente sin
-- sesión (portal de la propuesta y pase de embarque). No hay datos internos en
-- el bucket: solo imágenes.
DROP POLICY IF EXISTS "media_lectura_publica" ON storage.objects;
CREATE POLICY "media_lectura_publica"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id IN ('barcos-media', 'avatares'));

-- Escritura: solo usuarios autenticados y **solo** en su carpeta
-- (`<auth.uid()>/…`). La primera carpeta de la ruta es el identificador de Auth.
DROP POLICY IF EXISTS "media_alta_carpeta_propia" ON storage.objects;
CREATE POLICY "media_alta_carpeta_propia"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id IN ('barcos-media', 'avatares')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

DROP POLICY IF EXISTS "media_edicion_carpeta_propia" ON storage.objects;
CREATE POLICY "media_edicion_carpeta_propia"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id IN ('barcos-media', 'avatares')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  )
  WITH CHECK (
    bucket_id IN ('barcos-media', 'avatares')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );

DROP POLICY IF EXISTS "media_borrado_carpeta_propia" ON storage.objects;
CREATE POLICY "media_borrado_carpeta_propia"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id IN ('barcos-media', 'avatares')
    AND (storage.foldername(name))[1] = (SELECT auth.uid()::text)
  );
