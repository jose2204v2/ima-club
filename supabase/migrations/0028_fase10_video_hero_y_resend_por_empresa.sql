-- =============================================================================
-- 0028 — Fase 10: video en el hero de captación y Resend por empresa
-- Referencias: v3 §3.1 (configuración por empresa), §5.2 paso 1 (captación),
--              §11 (emails transaccionales) y §3.3 (aislamiento y secretos)
--
-- Contenido:
--   1. `empresas.resend_api_key` (secreto **cifrado** AES-256-GCM en la app,
--      nunca devuelto al navegador) y `empresas.resend_from_email` (remitente
--      verificado en Resend para esa cuenta). Si la empresa no configura su
--      clave, el envío usa `RESEND_API_KEY` del entorno como respaldo.
--   2. Bucket `barcos-media`: admite `video/mp4` y `video/webm` y sube el
--      límite a 25 MB para permitir el video Hero de captación (las fotos
--      siguen validadas por Magic Bytes en el cliente).
--
-- Es idempotente: se puede reaplicar sin duplicar columnas ni romper el bucket.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Resend por empresa
-- -----------------------------------------------------------------------------
ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS resend_api_key text;

COMMENT ON COLUMN public.empresas.resend_api_key IS
  'API key de Resend de la empresa, cifrada con AES-256-GCM por la aplicación (utils/crypto.ts). Nunca se devuelve al navegador: la UI solo sabe si existe (tieneResendKey). NULL = usar RESEND_API_KEY global del entorno.';

ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS resend_from_email text;

COMMENT ON COLUMN public.empresas.resend_from_email IS
  'Remitente verificado en la cuenta Resend de la empresa (p. ej. reservas@agencia.com). Tiene prioridad sobre empresas.email_from al enviar con la clave propia.';

-- -----------------------------------------------------------------------------
-- 2. Bucket barcos-media: video Hero (MP4/WebM, 25 MB)
-- -----------------------------------------------------------------------------
UPDATE storage.buckets
   SET file_size_limit = 26214400, -- 25 MB
       allowed_mime_types = ARRAY[
         'image/jpeg',
         'image/png',
         'image/webp',
         'image/avif',
         'video/mp4',
         'video/webm'
       ]
 WHERE id = 'barcos-media';
