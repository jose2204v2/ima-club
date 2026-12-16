-- Migration 0038: Bloque D – Contrato electrónico a nombre del capitán (THE TRIBE)
--
-- Crea public.reserva_contratos (1 contrato firmado por reserva, a nombre del
-- capitán de la salida), añade config_armador.plantilla_contrato y amplía el
-- bucket `barcos-media` a 50 MiB (52428800 bytes).
--
-- Flujo: tras el pago confirmado, el cliente firma en el portal (/client/[id])
-- y SOLO entonces se le muestra el QR real (reservas.checkin_token). El mismo
-- gate aplica en el dashboard de Reservas y en el email de confirmación.
--
-- RLS con helpers reales (0036): private.reserva_accesible(reserva_id)
--   = private.reserva_visible_empresa(reserva_id) OR private.reserva_asignada(reserva_id)
-- El portal público escribe vía service role (/api/contratos/firmar), que
-- valida propuesta/estado pagado y resuelve capitán/plantilla en servidor.

-- ---------------------------------------------------------------------------
-- 1. Tabla: reserva_contratos
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.reserva_contratos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reserva_id uuid NOT NULL UNIQUE REFERENCES public.reservas(id) ON DELETE CASCADE,
  capitan_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  capitan_nombre text NOT NULL,
  titular_nombre text NOT NULL,
  titular_documento text NOT NULL,
  acompanantes jsonb NOT NULL DEFAULT '[]'::jsonb,
  texto_contrato text NOT NULL,
  firma_datos text NOT NULL,
  firmado_en timestamptz NOT NULL DEFAULT now(),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reserva_contratos_titular_nombre_check CHECK (char_length(btrim(titular_nombre)) >= 2),
  CONSTRAINT reserva_contratos_titular_documento_check CHECK (char_length(btrim(titular_documento)) >= 3),
  CONSTRAINT reserva_contratos_capitan_nombre_check CHECK (char_length(btrim(capitan_nombre)) >= 2),
  CONSTRAINT reserva_contratos_texto_check CHECK (char_length(texto_contrato) >= 20),
  CONSTRAINT reserva_contratos_firma_check CHECK (
    firma_datos LIKE 'data:image/png;base64,%' AND char_length(firma_datos) <= 300000
  ),
  CONSTRAINT reserva_contratos_acompanantes_check CHECK (
    jsonb_typeof(acompanantes) = 'array' AND jsonb_array_length(acompanantes) <= 30
  )
);

CREATE INDEX IF NOT EXISTS idx_reserva_contratos_capitan
  ON public.reserva_contratos (capitan_id) WHERE capitan_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_reserva_contratos_firmado_en
  ON public.reserva_contratos (firmado_en DESC);

ALTER TABLE public.reserva_contratos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS reserva_contratos_select ON public.reserva_contratos;
DROP POLICY IF EXISTS reserva_contratos_write ON public.reserva_contratos;

CREATE POLICY reserva_contratos_select
    ON public.reserva_contratos FOR SELECT TO authenticated
    USING (private.reserva_accesible(reserva_contratos.reserva_id));

CREATE POLICY reserva_contratos_write
    ON public.reserva_contratos FOR ALL TO authenticated
    USING (private.reserva_accesible(reserva_contratos.reserva_id))
    WITH CHECK (private.reserva_accesible(reserva_contratos.reserva_id));

COMMENT ON TABLE public.reserva_contratos IS 'THE TRIBE Bloque D (0038): contrato electrónico firmado por el cliente a nombre del capitán; gatea el QR. RLS: private.reserva_accesible(reserva_id).';
COMMENT ON COLUMN public.reserva_contratos.acompanantes IS 'Lista JSON de acompañantes: [{"nombre":"...","documento":"..."}].';
COMMENT ON COLUMN public.reserva_contratos.texto_contrato IS 'Snapshot de config_armador.plantilla_contrato vigente al firmar.';
COMMENT ON COLUMN public.reserva_contratos.firma_datos IS 'Firma del titular en canvas como data URL PNG (base64).';

-- ---------------------------------------------------------------------------
-- 2. Plantilla de contrato editable por el armador
-- ---------------------------------------------------------------------------

ALTER TABLE public.config_armador
  ADD COLUMN IF NOT EXISTS plantilla_contrato text;

COMMENT ON COLUMN public.config_armador.plantilla_contrato IS 'THE TRIBE Bloque D (0038): texto del contrato que firma el cliente a nombre del capitán antes del QR. Editable en /dashboard/config.';

-- Plantilla provisional: el armador puede editarla en Configuración.
UPDATE public.config_armador
   SET plantilla_contrato = 'CONTRATO DE ALQUILER DE EMBARCACIÓN — THE TRIBE

Entre el Capitán asignado por THE TRIBE (en adelante, «el Capitán») y el titular abajo firmante (en adelante, «el Arrendatario»).

1. OBJETO. Alquiler de la embarcación indicada en la reserva para la fecha y franja contratadas, con tripulación profesional a bordo.

2. EL ARRENDATARIO se compromete a: (a) embarcar puntualmente en el puerto y hora indicados; (b) respetar las instrucciones del Capitán, que ostenta la autoridad final a bordo por motivos de seguridad; (c) cuidar la embarcación, su equipamiento y a los demás pasajeros; (d) no superar el número de personas declarado, incluyendo a los acompañantes relacionados en este contrato; (e) abonar el saldo pendiente el día del embarque.

3. SEGURIDAD. El Capitán puede modificar ruta, horarios o suspender la navegación por meteorología adversa o cualquier causa de seguridad. El incumplimiento de las normas de seguridad podrá suponer el desembarque inmediato sin derecho a reembolso.

4. RESPONSABILIDAD. El Arrendatario responde de los daños causados por él o por sus acompañantes, así como de la pérdida de equipamiento a bordo.

5. CANCELACIONES. Se aplicará la política de cancelación vigente del armador según los tramos publicados en la propuesta aceptada.

6. DATOS PERSONALES. Los datos de los pasajeros se tratan únicamente para la gestión de la salida y el cumplimiento legal (lista de pasajeros), conforme al RGPD.

Al firmar electrónicamente, el Arrendatario declara haber leído y aceptado estas condiciones y actuar en nombre propio y de los acompañantes declarados.'
 WHERE plantilla_contrato IS NULL OR btrim(plantilla_contrato) = '';

-- ---------------------------------------------------------------------------
-- 3. Media en alta resolución: bucket `barcos-media` hasta 50 MiB
--    (imágenes hasta 25 MB en cliente; vídeos MP4/WebM hasta 50 MB)
-- ---------------------------------------------------------------------------

UPDATE storage.buckets
   SET file_size_limit = 52428800,
       allowed_mime_types = ARRAY[
         'image/jpeg',
         'image/png',
         'image/webp',
         'image/avif',
         'video/mp4',
         'video/webm'
       ]
 WHERE id = 'barcos-media'
   AND name = 'barcos-media';

-- ---------------------------------------------------------------------------
-- 4. Grants y recarga del esquema
-- ---------------------------------------------------------------------------

REVOKE ALL ON public.reserva_contratos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reserva_contratos TO authenticated;

NOTIFY pgrst, 'reload schema';
