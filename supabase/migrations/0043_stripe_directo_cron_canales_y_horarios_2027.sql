-- 0043 · Stripe en modo directo (cuenta maestra de la plataforma), cron de
-- sincronizacion de canales cada 5 minutos y horarios por tramos de la
-- temporada 2027 editables desde /dashboard/config.
--
-- 1) public.config_plataforma.stripe_cobro_directo: cuando es true los cobros
--    se hacen contra la cuenta maestra de la plataforma (sin Stripe Connect,
--    sin application_fee) y la cuenta logica que viaja por la app es
--    'plataforma' (ver utils/stripe.ts · CUENTA_PLATAFORMA).
-- 2) public.temporada_tramos + public.temporada_tramos_franjas: horarios de
--    salida por rango de fechas (HALF = media jornada, FULL = jornada
--    completa) de la temporada 2027. Lectura para cualquier usuario
--    autenticado; escritura solo del admin de plataforma.
-- 3) public.canales_sincronizar_cron() + job de pg_cron cada 5 minutos que
--    llama a /api/canales/sincronizar con el CRON_SECRET guardado en
--    supabase_vault como 'cron_secret'.

-- 1. Modo de cobro directo con la cuenta maestra de Stripe.
ALTER TABLE public.config_plataforma
  ADD COLUMN IF NOT EXISTS stripe_cobro_directo boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.config_plataforma.stripe_cobro_directo IS
  '0043: true = cobro directo en la cuenta maestra de Stripe (sin Connect ni application_fee).';

-- 2. Horarios por tramos de temporada (2027).
CREATE TABLE IF NOT EXISTS public.temporada_tramos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  temporada integer NOT NULL,
  nombre text NOT NULL,
  desde date NOT NULL,
  hasta date NOT NULL,
  orden integer NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT temporada_tramos_fechas_check CHECK (hasta >= desde),
  CONSTRAINT temporada_tramos_temporada_desde_key UNIQUE (temporada, desde)
);
CREATE INDEX IF NOT EXISTS idx_temporada_tramos_vigencia
  ON public.temporada_tramos (desde, hasta) WHERE activo;

CREATE TABLE IF NOT EXISTS public.temporada_tramos_franjas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tramo_id uuid NOT NULL REFERENCES public.temporada_tramos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('half', 'full')),
  nombre text NOT NULL,
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
  nota text,
  orden integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT temporada_tramos_franjas_horas_check CHECK (hora_fin > hora_inicio),
  CONSTRAINT temporada_tramos_franjas_tramo_horas_key UNIQUE (tramo_id, tipo, hora_inicio, hora_fin)
);
CREATE INDEX IF NOT EXISTS idx_temporada_tramos_franjas_tramo
  ON public.temporada_tramos_franjas (tramo_id, tipo, orden);

ALTER TABLE public.temporada_tramos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temporada_tramos_franjas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS temporada_tramos_select ON public.temporada_tramos;
DROP POLICY IF EXISTS temporada_tramos_write ON public.temporada_tramos;
CREATE POLICY temporada_tramos_select ON public.temporada_tramos FOR SELECT TO anon, authenticated
  USING (true);
CREATE POLICY temporada_tramos_write ON public.temporada_tramos FOR ALL TO authenticated
  USING (private.es_admin_plataforma())
  WITH CHECK (private.es_admin_plataforma());

DROP POLICY IF EXISTS temporada_tramos_franjas_select ON public.temporada_tramos_franjas;
DROP POLICY IF EXISTS temporada_tramos_franjas_write ON public.temporada_tramos_franjas;
CREATE POLICY temporada_tramos_franjas_select ON public.temporada_tramos_franjas FOR SELECT TO anon, authenticated
  USING (true);
CREATE POLICY temporada_tramos_franjas_write ON public.temporada_tramos_franjas FOR ALL TO authenticated
  USING (private.es_admin_plataforma())
  WITH CHECK (private.es_admin_plataforma());

REVOKE ALL ON public.temporada_tramos FROM PUBLIC, anon;
REVOKE ALL ON public.temporada_tramos_franjas FROM PUBLIC, anon;
GRANT SELECT ON public.temporada_tramos TO anon, authenticated;
GRANT SELECT ON public.temporada_tramos_franjas TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.temporada_tramos TO authenticated;
GRANT INSERT, UPDATE, DELETE ON public.temporada_tramos_franjas TO authenticated;

COMMENT ON TABLE public.temporada_tramos IS
  '0043: tramos de fechas con horarios de salida propios (temporada 2027, editable en /dashboard/config).';
COMMENT ON TABLE public.temporada_tramos_franjas IS
  '0043: franjas de cada tramo; tipo half = media jornada, full = jornada completa.';

-- Semilla de los tramos 2027 (idempotente: se puede reejecutar sin duplicar).
INSERT INTO public.temporada_tramos (temporada, nombre, desde, hasta, orden) VALUES
  (2027, 'Horarios flexibles en abril', '2027-04-20', '2027-05-15', 1),
  (2027, 'Temporada alta', '2027-05-16', '2027-08-10', 2),
  (2027, 'Finales de agosto', '2027-08-11', '2027-08-31', 3),
  (2027, 'Septiembre', '2027-09-01', '2027-09-19', 4),
  (2027, 'Horarios flexibles en octubre', '2027-09-20', '2027-10-31', 5)
ON CONFLICT (temporada, desde) DO NOTHING;

WITH t AS (
  SELECT id, desde FROM public.temporada_tramos WHERE temporada = 2027
)
INSERT INTO public.temporada_tramos_franjas (tramo_id, tipo, nombre, hora_inicio, hora_fin, nota, orden)
SELECT t.id, v.tipo, v.nombre, v.hora_inicio::time, v.hora_fin::time, nullif(v.nota, ''), v.orden
FROM t
JOIN (VALUES
  -- Tramo 1 · 2027-04-20 → 2027-05-15 «Horarios flexibles en abril»
  ('2027-04-20'::date, 'half', 'Mañana', '10:00', '13:30', '', 1),
  ('2027-04-20'::date, 'half', 'Tarde', '13:30', '17:00', 'sunset', 2),
  ('2027-04-20'::date, 'half', 'Atardecer', '17:30', '21:00', '', 3),
  ('2027-04-20'::date, 'full', 'Jornada completa mañana', '10:00', '17:00', '', 1),
  ('2027-04-20'::date, 'full', 'Jornada completa tarde', '14:00', '21:00', 'sunset', 2),
  -- Tramo 2 · 2027-05-16 → 2027-08-10 «Temporada alta»
  ('2027-05-16'::date, 'half', 'Mañana', '10:00', '13:30', '', 1),
  ('2027-05-16'::date, 'half', 'Tarde', '14:00', '17:30', '', 2),
  ('2027-05-16'::date, 'half', 'Atardecer', '18:00', '21:30', '', 3),
  ('2027-05-16'::date, 'full', 'Jornada completa mañana', '10:00', '17:00', '', 1),
  ('2027-05-16'::date, 'full', 'Jornada completa tarde', '14:30', '21:30', '', 2),
  -- Tramo 3 · 2027-08-11 → 2027-08-31 «Finales de agosto»
  ('2027-08-11'::date, 'half', 'Mañana', '10:00', '13:30', '', 1),
  ('2027-08-11'::date, 'half', 'Tarde', '13:30', '17:00', 'sunset', 2),
  ('2027-08-11'::date, 'half', 'Atardecer', '17:30', '21:00', '', 3),
  ('2027-08-11'::date, 'full', 'Jornada completa mañana', '10:00', '17:00', '', 1),
  ('2027-08-11'::date, 'full', 'Jornada completa tarde', '14:00', '21:00', 'sunset', 2),
  -- Tramo 4 · 2027-09-01 → 2027-09-19 «Septiembre»
  ('2027-09-01'::date, 'half', 'Mañana', '10:00', '13:30', '', 1),
  ('2027-09-01'::date, 'half', 'Tarde', '13:30', '17:00', 'varía', 2),
  ('2027-09-01'::date, 'half', 'Atardecer', '17:00', '20:30', 'sunset', 3),
  ('2027-09-01'::date, 'full', 'Jornada completa mañana', '10:00', '17:00', '', 1),
  ('2027-09-01'::date, 'full', 'Jornada completa tarde', '13:30', '20:30', '', 2),
  -- Tramo 5 · 2027-09-20 → 2027-10-31 «Horarios flexibles en octubre»
  ('2027-09-20'::date, 'half', 'Mañana', '10:00', '13:30', '', 1),
  ('2027-09-20'::date, 'half', 'Tarde', '12:30', '16:00', 'varía', 2),
  ('2027-09-20'::date, 'half', 'Atardecer', '16:30', '20:00', 'sunset', 3),
  ('2027-09-20'::date, 'full', 'Jornada completa mañana', '10:00', '17:00', '', 1),
  ('2027-09-20'::date, 'full', 'Jornada completa tarde', '13:00', '20:00', '', 2)
) AS v(desde, tipo, nombre, hora_inicio, hora_fin, nota, orden)
  ON v.desde = t.desde
ON CONFLICT (tramo_id, tipo, hora_inicio, hora_fin) DO NOTHING;

-- 3. Cron de sincronizacion de canales cada 5 minutos.
--    El secreto se lee de supabase_vault: 'cron_secret' debe contener el mismo
--    valor que la variable CRON_SECRET de Vercel y 'app_url' (opcional) el
--    dominio publico. Si 'cron_secret' no existe la funcion no lanza la llamada.
CREATE EXTENSION IF NOT EXISTS pg_net;

CREATE OR REPLACE FUNCTION public.canales_sincronizar_cron()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, vault, net
AS $$
DECLARE
  v_base text;
  v_secret text;
  v_request bigint;
BEGIN
  SELECT decrypted_secret INTO v_base
  FROM vault.decrypted_secrets WHERE name = 'app_url' LIMIT 1;
  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets WHERE name = 'cron_secret' LIMIT 1;

  IF coalesce(v_secret, '') = '' THEN
    RAISE NOTICE 'canales_sincronizar_cron: falta cron_secret en supabase_vault; no se lanza la sincronizacion.';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := coalesce(nullif(v_base, ''), 'https://boatingibiza.com') || '/api/canales/sincronizar',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || v_secret
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  ) INTO v_request;

  RETURN v_request;
END;
$$;

REVOKE ALL ON FUNCTION public.canales_sincronizar_cron() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.canales_sincronizar_cron() IS
  '0043: lanza POST /api/canales/sincronizar con el CRON_SECRET de supabase_vault (job pg_cron cada 5 min).';

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'canales-sincronizar-cada-5m';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'canales-sincronizar-cada-5m: no habia job previo que desprogramar (%).', SQLERRM;
END $$;

SELECT cron.schedule(
  'canales-sincronizar-cada-5m',
  '*/5 * * * *',
  'SELECT public.canales_sincronizar_cron();'
);

NOTIFY pgrst, 'reload schema';
