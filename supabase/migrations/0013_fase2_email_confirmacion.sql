-- Migración 0013: Fase 2 — Marca de email de confirmación enviado (v3 §11)
-- Versión: 2026-11-29
--
-- `finalizarReservaSiPagada` es idempotente y se llama desde el endpoint de cobro
-- y desde el webhook. Esta marca evita duplicar el email de confirmación al
-- cliente cuando ambos caminos confirman la misma reserva.

ALTER TABLE public.reservas
    ADD COLUMN IF NOT EXISTS email_confirmacion_el timestamptz;

COMMENT ON COLUMN public.reservas.email_confirmacion_el IS
    'Momento en el que se envió el email de confirmación al cliente (v3 §11). Evita duplicados entre webhook y endpoint de cobro.';

NOTIFY pgrst, 'reload schema';
