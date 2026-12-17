-- =============================================================================
-- 0045 · Brief Técnico v1.0 · Timer TBC de 4320 minutos (72 h) por defecto
-- =============================================================================
-- La 0044 (§A) ya fijó el DEFAULT a 4320 y migró las filas que estaban a 30
-- minutos, pero las configuraciones heredadas que seguían en 60 minutos
-- (Marc y la empresa de pruebas) no se tocaron y contradecían
-- `TBC_MINUTOS_DEFECTO = 4320` (`utils/brief-v1.ts`).
--
-- Aquí:
--   1. Se recalca el DEFAULT 4320 (idempotente, por si 0044 no se aplicó).
--   2. Se alinean a 72 h las filas que aún guardaban 30 o 60 minutos.
--
-- El campo sigue siendo editable por el armador en /dashboard/config
-- (`ConfigArmador.tsx` → `guardarConfigArmador`), que no fija ningún valor en
-- código: `private.lineas_propuesta` y `public.reservar_tbc` lo leen de la fila.
--
-- Idempotente: reejecutable sin efectos colaterales.
-- =============================================================================

ALTER TABLE public.config_armador ALTER COLUMN minutos_tbc SET DEFAULT 4320;

UPDATE public.config_armador
   SET minutos_tbc = 4320, updated_at = now()
 WHERE minutos_tbc IN (30, 60);

COMMENT ON COLUMN public.config_armador.minutos_tbc IS
  'Minutos que una franja queda retenida en TBC (Brief v1.0 · 0044/0045: por defecto 4320 = 72 h; editable por el armador en Configuración).';
