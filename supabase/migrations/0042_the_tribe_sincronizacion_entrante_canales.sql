-- 0042 · THE TRIBE Bloque E (ampliación): sincronizacion ENTRANTE de canales.
-- 1) public.canales_feeds_ical: URLs .ics de Click&Boat / Viator / terceros por
--    barco que THE TRIBE descarga para bloquear disponibilidad.
-- 2) public.reservas_externas: reservas/bloqueos que llegan de un feed iCal o de
--    un webhook autenticado con canales_api_keys.
-- 3) public.disponibilidad.reserva_externa_id: enlaza cada bloqueo con su
--    reserva externa (al cancelarla se liberan solo esas franjas).
-- RLS: private.es_admin_plataforma() OR private.es_miembro(empresa_id).

CREATE TABLE IF NOT EXISTS public.canales_feeds_ical (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barco_id uuid NOT NULL REFERENCES public.barcos(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  plataforma text NOT NULL DEFAULT 'Otro',
  url_ical text NOT NULL,
  activo boolean NOT NULL DEFAULT true,
  ultima_sincronizacion_el timestamptz,
  ultimo_estado text CHECK (ultimo_estado IN ('ok', 'error')),
  ultimo_error text,
  ultimo_resumen jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT canales_feeds_ical_barco_url_key UNIQUE (barco_id, url_ical)
);
CREATE INDEX IF NOT EXISTS idx_canales_feeds_empresa ON public.canales_feeds_ical (empresa_id, activo);

CREATE TABLE IF NOT EXISTS public.reservas_externas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barco_id uuid NOT NULL REFERENCES public.barcos(id) ON DELETE CASCADE,
  feed_id uuid REFERENCES public.canales_feeds_ical(id) ON DELETE SET NULL,
  plataforma text NOT NULL DEFAULT 'Otro',
  uid_externo text NOT NULL,
  resumen text,
  cliente_nombre text,
  cliente_email text,
  fecha_inicio date NOT NULL,
  fecha_fin date NOT NULL,
  hora_inicio time,
  hora_fin time,
  clave_franja text,
  importe numeric(12, 2),
  moneda text NOT NULL DEFAULT 'EUR',
  estado text NOT NULL DEFAULT 'confirmada' CHECK (estado IN ('confirmada', 'cancelada')),
  origen text NOT NULL DEFAULT 'ical' CHECK (origen IN ('ical', 'webhook')),
  datos_origen jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT reservas_externas_fechas_check CHECK (fecha_fin >= fecha_inicio),
  CONSTRAINT reservas_externas_barco_plataforma_uid_key UNIQUE (barco_id, plataforma, uid_externo)
);
CREATE INDEX IF NOT EXISTS idx_reservas_externas_barco_fechas ON public.reservas_externas (barco_id, fecha_inicio, fecha_fin);
CREATE INDEX IF NOT EXISTS idx_reservas_externas_empresa ON public.reservas_externas (empresa_id, created_at DESC);

ALTER TABLE public.disponibilidad ADD COLUMN IF NOT EXISTS reserva_externa_id uuid;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'disponibilidad_reserva_externa_id_fkey' AND conrelid = 'public.disponibilidad'::regclass
  ) THEN
    ALTER TABLE public.disponibilidad
      ADD CONSTRAINT disponibilidad_reserva_externa_id_fkey
      FOREIGN KEY (reserva_externa_id) REFERENCES public.reservas_externas(id) ON DELETE CASCADE;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_disponibilidad_reserva_externa ON public.disponibilidad (reserva_externa_id);

ALTER TABLE public.canales_feeds_ical ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reservas_externas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS canales_feeds_ical_select ON public.canales_feeds_ical;
DROP POLICY IF EXISTS canales_feeds_ical_write ON public.canales_feeds_ical;
CREATE POLICY canales_feeds_ical_select ON public.canales_feeds_ical FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(canales_feeds_ical.empresa_id));
CREATE POLICY canales_feeds_ical_write ON public.canales_feeds_ical FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(canales_feeds_ical.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(canales_feeds_ical.empresa_id));

DROP POLICY IF EXISTS reservas_externas_select ON public.reservas_externas;
DROP POLICY IF EXISTS reservas_externas_write ON public.reservas_externas;
CREATE POLICY reservas_externas_select ON public.reservas_externas FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(reservas_externas.empresa_id));
CREATE POLICY reservas_externas_write ON public.reservas_externas FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(reservas_externas.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(reservas_externas.empresa_id));

REVOKE ALL ON public.canales_feeds_ical FROM PUBLIC, anon;
REVOKE ALL ON public.reservas_externas FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.canales_feeds_ical TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.reservas_externas TO authenticated;

COMMENT ON TABLE public.canales_feeds_ical IS 'THE TRIBE Bloque E (0042): feeds iCal entrantes (Click&Boat, Viator, terceros) por barco.';
COMMENT ON TABLE public.reservas_externas IS 'THE TRIBE Bloque E (0042): reservas y bloqueos que llegan de feeds iCal o del webhook de canales.';
COMMENT ON COLUMN public.disponibilidad.reserva_externa_id IS 'THE TRIBE Bloque E (0042): reserva externa (feed iCal o webhook) que origino este bloqueo.';
NOTIFY pgrst, 'reload schema';
