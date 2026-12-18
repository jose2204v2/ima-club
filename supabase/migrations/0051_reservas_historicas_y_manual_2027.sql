-- 0051 · Importador de reservas históricas (2023-2026) y alta manual 2027
--
-- Contexto: el armador / admin de plataforma carga en `/dashboard/reservations`
-- los libros de reservas de temporadas pasadas (PDF o texto pegado) y crea a
-- mano las reservas de la temporada 2027.
--
-- Qué añade (100 % aditivo: no toca políticas RLS, funciones ni datos):
--   * `reservas.es_historica`        → marca las filas importadas del histórico.
--   * `reservas.origen_registro`     → 'plataforma' | 'pdf_historico' | 'manual_admin'.
--   * `reservas.archivo_origen_hash` → SHA-256 del archivo origen (trazabilidad).
--   * `reservas.notas_migracion`     → notas libres del proceso de importación.
--   * Índice único parcial sobre (archivo_origen_hash, barco_id, fecha,
--     clave_franja) → reimportar el mismo PDF no duplica reservas.
--
-- Reglas de negocio que se apoyan en estas columnas (capa aplicación):
--   * Históricas (`es_historica = true`) → NO escriben en `disponibilidad`, no
--     disparan emails, cron, Stripe ni comisiones.
--   * Alta manual 2027 (`origen_registro = 'manual_admin'`, `es_historica = false`)
--     → sí bloquea la franja en `disponibilidad` como cualquier reserva viva.
--   * RLS intacta: `reservas_insert` (0003) solo exige `private.autenticado()`;
--     `disponibilidad` sigue sin políticas de escritura, así que el alta manual
--     escribe el bloqueo con el cliente admin tras validar permisos y hueco en
--     servidor.

ALTER TABLE public.reservas
  ADD COLUMN IF NOT EXISTS es_historica boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS origen_registro text NOT NULL DEFAULT 'plataforma',
  ADD COLUMN IF NOT EXISTS archivo_origen_hash text,
  ADD COLUMN IF NOT EXISTS notas_migracion text;

ALTER TABLE public.reservas
  DROP CONSTRAINT IF EXISTS reservas_origen_registro_check;

ALTER TABLE public.reservas
  ADD CONSTRAINT reservas_origen_registro_check
  CHECK (origen_registro IN ('plataforma', 'pdf_historico', 'manual_admin'));

-- Filtros de listados / finanzas / cron: «solo históricas» y «solo vivas».
CREATE INDEX IF NOT EXISTS idx_reservas_es_historica
  ON public.reservas (es_historica);

-- Idempotencia del importador: el mismo archivo no puede crear dos veces la
-- misma reserva (barco + fecha + franja). Las altas manuales y de plataforma
-- tienen `archivo_origen_hash` NULL, por lo que quedan fuera del índice.
CREATE UNIQUE INDEX IF NOT EXISTS uq_reservas_archivo_origen
  ON public.reservas (archivo_origen_hash, barco_id, fecha, clave_franja)
  WHERE archivo_origen_hash IS NOT NULL;

COMMENT ON COLUMN public.reservas.es_historica IS
  'Reserva importada de temporadas pasadas (2023-2026): informativa, no bloquea disponibilidad ni dispara automatismos.';
COMMENT ON COLUMN public.reservas.origen_registro IS
  'Origen del alta: plataforma (flujo normal), pdf_historico (importador) o manual_admin (alta manual 2027).';
COMMENT ON COLUMN public.reservas.archivo_origen_hash IS
  'SHA-256 del PDF/texto origen cuando la reserva viene del importador histórico.';
COMMENT ON COLUMN public.reservas.notas_migracion IS
  'Notas del proceso de importación (texto original de la fila, avisos de revisión).';
