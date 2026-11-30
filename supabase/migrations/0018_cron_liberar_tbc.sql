-- =============================================================================
-- 0018_cron_liberar_tbc.sql — Fase 3 (Piloto IMA Club + Marc)
--
-- Objetivo: que los TBC caducados se liberen solos aunque nadie consulte la
-- disponibilidad desde la app (v3 §5.2 paso 3). Hasta ahora
-- `public.liberar_tbc_expirados()` (migración 0005) solo se ejecutaba desde las
-- Server Actions y desde `reservar_tbc`.
--
-- Se habilita `pg_cron` y se programa un job idempotente cada minuto.
-- =============================================================================

-- 1. Extensión de planificación de jobs.
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;

-- 2. Idempotencia: elimina cualquier versión previa del job antes de crearlo de
--    nuevo, de modo que volver a aplicar esta migración no duplique ejecuciones.
DO $$
DECLARE
    v_job_id bigint;
BEGIN
    FOR v_job_id IN
        SELECT jobid FROM cron.job WHERE jobname = 'liberar-tbc-expirados-cada-minuto'
    LOOP
        PERFORM cron.unschedule(v_job_id);
    END LOOP;
END
$$;

-- 3. Job: cada minuto libera las franjas TBC caducadas y avisa a la agencia.
SELECT cron.schedule(
    'liberar-tbc-expirados-cada-minuto',
    '* * * * *',
    'SELECT public.liberar_tbc_expirados();'
);

COMMENT ON EXTENSION pg_cron IS
    'Planificador de jobs de PostgreSQL; ejecuta liberar-tbc-expirados-cada-minuto (v3 §5.2 paso 3).';
