-- Migración 0001: Esquema completo v3 — alinear 34 tablas a español snake_case (v3 §4)
-- Versión: 2026-11-28
-- Incluye: renombrado tablas/columnas, migración company_id→membresias,
-- creación de tablas faltantes, restricciones §5.3, RLS en todas, limpieza legados.

-- 0. Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Renombrar tablas existentes de inglés a español snake_case
DO $$
DECLARE
    tbl record;
BEGIN
    FOR tbl IN SELECT table_name FROM information_schema.tables WHERE table_schema='public' LOOP
        CASE tbl.table_name
            WHEN 'companies'       THEN EXECUTE 'ALTER TABLE public.companies RENAME TO empresas';
            WHEN 'users'           THEN EXECUTE 'ALTER TABLE public.users RENAME TO usuarios';
            WHEN 'clients'         THEN EXECUTE 'ALTER TABLE public.clients RENAME TO clientes';
            WHEN 'leads'           THEN NULL;
            WHEN 'boats'           THEN EXECUTE 'ALTER TABLE public.boats RENAME TO barcos';
            WHEN 'boat_access'     THEN EXECUTE 'ALTER TABLE public.boat_access RENAME TO acceso_barcos';
            WHEN 'availability'    THEN EXECUTE 'ALTER TABLE public.availability RENAME TO disponibilidad';
            WHEN 'proposals'       THEN EXECUTE 'ALTER TABLE public.proposals RENAME TO propuestas';
            WHEN 'reservations'    THEN EXECUTE 'ALTER TABLE public.reservations RENAME TO reservas';
            WHEN 'conversations'   THEN EXECUTE 'ALTER TABLE public.conversations RENAME TO conversaciones';
            WHEN 'messages'        THEN EXECUTE 'ALTER TABLE public.messages RENAME TO mensajes';
            WHEN 'passengers'      THEN EXECUTE 'ALTER TABLE public.passengers RENAME TO pasajeros';
            WHEN 'contracts'       THEN EXECUTE 'ALTER TABLE public.contracts RENAME TO contratos';
            WHEN 'payments'        THEN EXECUTE 'ALTER TABLE public.payments RENAME TO pagos';
            WHEN 'commissions'     THEN EXECUTE 'ALTER TABLE public.commissions RENAME TO comisiones';
            WHEN 'services_extras' THEN EXECUTE 'ALTER TABLE public.services_extras RENAME TO extras_servicios';
            WHEN 'tasks'           THEN EXECUTE 'ALTER TABLE public.tasks RENAME TO tareas';
            WHEN 'incidents'       THEN EXECUTE 'ALTER TABLE public.incidents RENAME TO incidencias';
            WHEN 'tips_closures'   THEN EXECUTE 'ALTER TABLE public.tips_closures RENAME TO propinas_cerradas';
            WHEN 'tips'            THEN EXECUTE 'ALTER TABLE public.tips RENAME TO propinas';
            WHEN 'notifications'   THEN EXECUTE 'ALTER TABLE public.notifications RENAME TO notificaciones';
            WHEN 'extras'          THEN NULL;
            WHEN 'reservation_extras' THEN EXECUTE 'ALTER TABLE public.reservation_extras RENAME TO reservas_extras';
            WHEN 'seasons'         THEN EXECUTE 'ALTER TABLE public.seasons RENAME TO temporadas';
            WHEN 'rates'           THEN EXECUTE 'ALTER TABLE public.rates RENAME TO tarifas';
            WHEN 'marketing_posts' THEN EXECUTE 'ALTER TABLE public.marketing_posts RENAME TO publicaciones_marketing';
            WHEN 'registro_auditoria' THEN NULL;
            ELSE NULL;
        END CASE;
    END LOOP;
END $$;

-- 2. Renombrar columnas clave a español snake_case
DO $$
DECLARE
    tbl record;
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='usuarios' AND column_name='company_id') THEN
        EXECUTE 'ALTER TABLE public.usuarios RENAME COLUMN company_id TO empresa_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='barcos' AND column_name='owner_id') THEN
        EXECUTE 'ALTER TABLE public.barcos RENAME COLUMN owner_id TO empresa_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='disponibilidad' AND column_name='reserved_by_agency') THEN
        EXECUTE 'ALTER TABLE public.disponibilidad RENAME COLUMN reserved_by_agency TO agencia_reservada_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='propuestas' AND column_name='client_id') THEN
        EXECUTE 'ALTER TABLE public.propuestas RENAME COLUMN client_id TO cliente_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='reservas' AND column_name='titular_id') THEN
        EXECUTE 'ALTER TABLE public.reservas RENAME COLUMN titular_id TO cliente_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='tareas' AND column_name='responsable_id') THEN
        EXECUTE 'ALTER TABLE public.tareas RENAME COLUMN responsable_id TO usuario_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='incidencias' AND column_name='responsable_id') THEN
        EXECUTE 'ALTER TABLE public.incidencias RENAME COLUMN responsable_id TO usuario_id';
    END IF;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='propinas' AND column_name='capitan_id') THEN
        EXECUTE 'ALTER TABLE public.propinas RENAME COLUMN capitan_id TO usuario_id';
    END IF;
END $$;

-- 3. Añadir columnas a empresas (tipos multi, datos fiscales, branding, Stripe Connect, contactos, locale)
ALTER TABLE public.empresas
  ADD COLUMN IF NOT EXISTS tipos text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS razon_social text,
  ADD COLUMN IF NOT EXISTS cif text,
  ADD COLUMN IF NOT EXISTS direccion_fiscal text,
  ADD COLUMN IF NOT EXISTS brand_logo_url text,
  ADD COLUMN IF NOT EXISTS brand_color text,
  ADD COLUMN IF NOT EXISTS email_from text,
  ADD COLUMN IF NOT EXISTS cliente_contacto_nombre text,
  ADD COLUMN IF NOT EXISTS cliente_contacto_telefono text,
  ADD COLUMN IF NOT EXISTS cliente_contacto_email text,
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es',
  ADD COLUMN IF NOT EXISTS stripe_account_id text,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.empresas DROP CONSTRAINT IF EXISTS empresas_tipos_check;
ALTER TABLE public.empresas ADD CONSTRAINT empresas_tipos_check CHECK (
    tipos <@ ARRAY['armador', 'agencia', 'proveedor_servicios']::text[]
);

COMMENT ON COLUMN public.empresas.tipos IS 'Tipos v3: armador, agencia, proveedor_servicios. Una empresa puede tener varios.';
COMMENT ON COLUMN public.empresas.locale IS 'Idioma de la interfaz interna de la empresa. es o en.';
COMMENT ON COLUMN public.empresas.stripe_account_id IS 'Stripe Connect account ID para cobros directos.';
-- 4. config_armador
CREATE TABLE IF NOT EXISTS public.config_armador (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id uuid NOT NULL UNIQUE REFERENCES public.empresas(id) ON DELETE CASCADE,
  pct_deposito numeric(5,2) NOT NULL DEFAULT 30.00,
  minutos_tbc integer NOT NULL DEFAULT 30,
  politica_cancelacion_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT config_armador_pct_deposito_check CHECK (pct_deposito >= 0 AND pct_deposito <= 100),
  CONSTRAINT config_armador_minutos_tbc_check CHECK (minutos_tbc > 0)
);
COMMENT ON TABLE public.config_armador IS 'Depósito y duración del TBC por armador.';

-- 5. acuerdos_agencia
CREATE TABLE IF NOT EXISTS public.acuerdos_agencia (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  armador_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  agencia_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barcos uuid[],
  flota_completa boolean NOT NULL DEFAULT false,
  pct_comision numeric(5,2),
  base_comisionable text,
  conceptos_excluidos text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. dias_libres
CREATE TABLE IF NOT EXISTS public.dias_libres (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  fecha_desde date NOT NULL,
  fecha_hasta date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 8. documentos_trabajador
CREATE TABLE IF NOT EXISTS public.documentos_trabajador (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  membresia_id uuid REFERENCES public.membresias(id) ON DELETE CASCADE,
  usuario_id uuid REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  archivo text,
  caduca_el date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. franjas_horarias (ya se crearán datos después, tabla estructura)
CREATE TABLE IF NOT EXISTS public.franjas_horarias (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id uuid REFERENCES public.empresas(id) ON DELETE CASCADE,
  puerto text,
  nombre text NOT NULL,
  clave text NOT NULL,
  hora_inicio time NOT NULL,
  hora_fin time NOT NULL,
-- 10. reembolsos
CREATE TABLE IF NOT EXISTS public.reembolsos (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  pago_id uuid REFERENCES public.pagos(id) ON DELETE SET NULL,
  importe numeric(12,2) NOT NULL DEFAULT 0,
  motivo text,
  incluye_tasa boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 11. politicas_cancelacion
CREATE TABLE IF NOT EXISTS public.politicas_cancelacion (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  tramos jsonb DEFAULT '[]'::jsonb,
  causas_fuerza_mayor text[],
  texto_cliente text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 12. productos_agencia
CREATE TABLE IF NOT EXISTS public.productos_agencia (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  agencia_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('villa','pack','servicio')),
  nombre text NOT NULL,
  precio numeric(12,2) NOT NULL DEFAULT 0,
  componentes text[],
  visibilidad text NOT NULL DEFAULT 'solo_agencia',
-- 17. Habilitar ROW LEVEL SECURITY en TODAS las tablas
DO $$
DECLARE
    tbl record;
BEGIN
    FOR tbl IN SELECT table_name FROM information_schema.tables WHERE table_schema='public' LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', tbl.table_name);
    END LOOP;
END $$;

-- 18. Restricción única/exclusión en disponibilidad (barco_id, fecha, franja_id) para impedir dobles reservas
CREATE UNIQUE INDEX IF NOT EXISTS uq_disponibilidad_barco_fecha_franja
  ON public.disponibilidad (barco_id, fecha, franja_id)
  WHERE estado IN ('disponible','TBC','reservado','bloqueado');

-- 19. Asegurar agencia_propietaria_id en clientes
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS agencia_propietaria_id uuid REFERENCES public.empresas(id);

-- 20. Índices de soporte
CREATE INDEX IF NOT EXISTS idx_membresias_usuario ON public.membresias(usuario_id);
CREATE INDEX IF NOT EXISTS idx_membresias_empresa ON public.membresias(empresa_id);
CREATE INDEX IF NOT EXISTS idx_dias_libres_usuario ON public.dias_libres(usuario_id);
CREATE INDEX IF NOT EXISTS idx_franjas_empresa ON public.franjas_horarias(empresa_id);
CREATE INDEX IF NOT EXISTS idx_lineas_reserva_reserva ON public.lineas_reserva(reserva_id);
CREATE INDEX IF NOT EXISTS idx_reembolsos_pago ON public.reembolsos(pago_id);
CREATE INDEX IF NOT EXISTS idx_productos_agencia_agencia ON public.productos_agencia(agencia_id);
CREATE INDEX IF NOT EXISTS idx_asignaciones_reserva ON public.asignaciones(reserva_id);
CREATE INDEX IF NOT EXISTS idx_cambios_operativos_reserva ON public.cambios_operativos(reserva_id);
CREATE INDEX IF NOT EXISTS idx_metodos_cobro_usuario ON public.metodos_cobro_trabajador(usuario_id);
CREATE INDEX IF NOT EXISTS idx_clientes_agencia_propietaria ON public.clientes(agencia_propietaria_id);
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 13. asignaciones
CREATE TABLE IF NOT EXISTS public.asignaciones (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  reserva_id uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  puesto text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 14. cambios_operativos
CREATE TABLE IF NOT EXISTS public.cambios_operativos (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  reserva_id uuid REFERENCES public.reservas(id) ON DELETE CASCADE,
  descripcion text NOT NULL,
  solicitado_por uuid REFERENCES public.usuarios(id),
  aprobado_por uuid REFERENCES public.usuarios(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 15. metodos_cobro_trabajador
CREATE TABLE IF NOT EXISTS public.metodos_cobro_trabajador (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  usuario_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL,
  url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 16. config_plataforma
CREATE TABLE IF NOT EXISTS public.config_plataforma (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  tasa_reserva numeric(10,2) NOT NULL DEFAULT 20.00,
  pct_comision_extras numeric(5,2),
  quien_asume_stripe text DEFAULT 'empresa',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT config_plataforma_tasa_reserva_check CHECK (tasa_reserva >= 0),
  CONSTRAINT config_plataforma_pct_comision_extras_check CHECK (
    pct_comision_extras IS NULL OR (pct_comision_extras >= 0 AND pct_comision_extras <= 100)
  )
);
COMMENT ON TABLE public.config_plataforma IS 'Configuración única de Boating Ibiza. Ningún importe de plataforma se fija en el código.';
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Índice único por clave en plataforma (empresa_id IS NULL)
CREATE UNIQUE INDEX IF NOT EXISTS franjas_horarias_clave_plataforma_key
  ON public.franjas_horarias (clave) WHERE empresa_id IS NULL;
-- 6. lineas_reserva
CREATE TABLE IF NOT EXISTS public.lineas_reserva (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  reserva_id uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('barco','extra','producto_agencia','tarifa_agencia','tasa_plataforma')),
  referencia_id uuid,
  empresa_cobradora_id uuid REFERENCES public.empresas(id),
  importe numeric(12,2) NOT NULL DEFAULT 0,
  pct_deposito numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);