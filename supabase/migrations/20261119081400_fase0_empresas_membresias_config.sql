-- Fase 0: empresas multi-tipo, membresías, configuración de plataforma
-- y de armador, y franjas horarias.
-- No renombra tablas existentes ni cambia sus políticas RLS.

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS types text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS legal_name text,
  ADD COLUMN IF NOT EXISTS tax_id text,
  ADD COLUMN IF NOT EXISTS fiscal_address text,
  ADD COLUMN IF NOT EXISTS brand_logo_url text,
  ADD COLUMN IF NOT EXISTS brand_color text,
  ADD COLUMN IF NOT EXISTS email_from text,
  ADD COLUMN IF NOT EXISTS client_contact_name text,
  ADD COLUMN IF NOT EXISTS client_contact_phone text,
  ADD COLUMN IF NOT EXISTS client_contact_email text,
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.companies
  DROP CONSTRAINT IF EXISTS companies_types_check;

ALTER TABLE public.companies
  ADD CONSTRAINT companies_types_check CHECK (
    types <@ ARRAY['armador', 'agencia', 'proveedor_servicios', 'proveedor']::text[]
  );

COMMENT ON COLUMN public.companies.types IS 'Tipos v3: armador, agencia, proveedor_servicios. Una empresa puede tener varios. type se conserva por compatibilidad.';
COMMENT ON COLUMN public.companies.locale IS 'Idioma de la interfaz interna de la empresa. es o en.';

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email text,
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.membresias (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  puesto text,
  permisos jsonb NOT NULL DEFAULT '{}'::jsonb,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (usuario_id, empresa_id)
);

COMMENT ON TABLE public.membresias IS 'Relación N:M usuario–empresa. El puesto es la plantilla; permisos activa o desactiva cada permiso.';
COMMENT ON COLUMN public.membresias.puesto IS 'capitan, marinero, coordinador, mantenimiento, comercial, personal_servicio';

CREATE TABLE IF NOT EXISTS public.config_plataforma (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tasa_reserva numeric NOT NULL DEFAULT 20,
  pct_comision_extras numeric,
  quien_asume_stripe text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT config_plataforma_tasa_reserva_check CHECK (tasa_reserva >= 0),
  CONSTRAINT config_plataforma_pct_comision_extras_check CHECK (
    pct_comision_extras IS NULL OR (pct_comision_extras >= 0 AND pct_comision_extras <= 100)
  )
);

COMMENT ON TABLE public.config_plataforma IS 'Configuración única de Boating Ibiza. Ningún importe de plataforma se fija en el código.';

INSERT INTO public.config_plataforma (id, tasa_reserva)
VALUES (1, 20)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.config_armador (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  empresa_id uuid NOT NULL UNIQUE REFERENCES public.companies(id) ON DELETE CASCADE,
  pct_deposito numeric NOT NULL DEFAULT 30,
  minutos_tbc integer NOT NULL DEFAULT 30,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT config_armador_pct_deposito_check CHECK (pct_deposito >= 0 AND pct_deposito <= 100),
  CONSTRAINT config_armador_minutos_tbc_check CHECK (minutos_tbc > 0)
);

COMMENT ON TABLE public.config_armador IS 'Depósito y duración del TBC por armador. La política de cancelación se enlazará cuando exista esa tabla.';

CREATE TABLE IF NOT EXISTS public.franjas_horarias (
  id uuid PRIMARY KEY DEFAULT extensions.uuid_generate_v4(),
  empresa_id uuid REFERENCES public.companies(id) ON DELETE CASCADE,
  puerto text,
  nombre text NOT NULL,
  clave text NOT NULL,
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE public.franjas_horarias IS 'Franjas configurables. clave coincide con availability.time_slot del calendario actual.';
COMMENT ON COLUMN public.franjas_horarias.empresa_id IS 'Nulo = franja de plataforma. Con empresa = franja propia de esa empresa.';

CREATE UNIQUE INDEX IF NOT EXISTS franjas_horarias_clave_plataforma_key
  ON public.franjas_horarias (clave)
  WHERE empresa_id IS NULL;

INSERT INTO public.franjas_horarias (puerto, nombre, clave, hora_inicio, hora_fin)
SELECT v.puerto, v.nombre, v.clave, v.hora_inicio::time, v.hora_fin::time
FROM (
  VALUES
    ('San Antonio', 'Morning', '10:00-13:30 (Morning)', '10:00', '13:30'),
    ('San Antonio', 'Afternoon', '14:00-17:30 (Afternoon)', '14:00', '17:30'),
    ('San Antonio', 'Sunset', '18:00-21:30 (Sunset)', '18:00', '21:30'),
    ('San Antonio', 'Full Day Mañana', '10:00-17:00 (Full Day Mañana)', '10:00', '17:00'),
    ('San Antonio', 'Full Day Tarde', '14:00-21:00 (Full Day Tarde)', '14:00', '21:00')
) AS v(puerto, nombre, clave, hora_inicio, hora_fin)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.franjas_horarias f
  WHERE f.empresa_id IS NULL
    AND f.clave = v.clave
);

ALTER TABLE public.membresias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_plataforma ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.config_armador ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.franjas_horarias ENABLE ROW LEVEL SECURITY;
