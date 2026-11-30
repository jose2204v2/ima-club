-- Migración 0012: Fase 2 — QR de embarque del cliente (v3 §5.2 paso 5 y §11)
-- Versión: 2026-11-29
--
-- Cada reserva recibe un token único que se incluye en el email de confirmación y
-- en el portal del cliente. El QR codifica `<origen>/checkin/<token>` y se puede
-- validar desde `/checkin/[token]` o escanear desde la operación diaria.

ALTER TABLE public.reservas
    ADD COLUMN IF NOT EXISTS checkin_token uuid NOT NULL DEFAULT gen_random_uuid();

CREATE UNIQUE INDEX IF NOT EXISTS reservas_checkin_token_key
    ON public.reservas (checkin_token);

COMMENT ON COLUMN public.reservas.checkin_token IS
    'Token único del QR de embarque del cliente (v3 §5.2 paso 5 y §11). Se envía en el email de confirmación y se muestra en el portal.';

NOTIFY pgrst, 'reload schema';
