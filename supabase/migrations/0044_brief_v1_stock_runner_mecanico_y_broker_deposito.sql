-- =============================================================================
-- 0044 · Brief Técnico v1.0 (THE TRIBE Boats)
-- =============================================================================
-- 1) Timer TBC por defecto a 4320 minutos (72 h)                        §A
-- 2) Estados de flota (`operativo` · `en_mantenimiento` · `fuera_de_servicio`)
--    y puesto de tripulación `mecanico`                                  §B
-- 3) Stock paquete base por empresa + cierre de inventario del capitán y
--    reposición Runner (`barco_inventario_cierre`)                       §C
-- 4) Pre-embarque T-48h / T-24h, notas especiales y sustituciones         §D
-- 5) Depósito del broker verificado por el admin
--    (`solicitudes_deposito_broker`)                                     §E
-- 6) Historial de intervenciones del barco (`barco_historial_mecanico`)   §F
--
-- Idempotente: reejecutable (ADD COLUMN IF NOT EXISTS, CREATE TABLE IF NOT
-- EXISTS, DROP POLICY IF EXISTS + CREATE POLICY).
-- Convenciones de RLS: `private.es_miembro(empresa_id)` y
-- `private.es_admin_plataforma()`, igual que 0042/0043.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- §A · Timer TBC: 4320 minutos (72 h) por defecto (antes 30 min)
-- -----------------------------------------------------------------------------
ALTER TABLE public.config_armador ALTER COLUMN minutos_tbc SET DEFAULT 4320;

UPDATE public.config_armador
   SET minutos_tbc = 4320, updated_at = now()
 WHERE minutos_tbc IS NULL OR minutos_tbc = 30;

COMMENT ON COLUMN public.config_armador.minutos_tbc IS
  'Minutos que una franja queda retenida en TBC (Brief v1.0 · 0044: por defecto 4320 = 72 h).';

-- -----------------------------------------------------------------------------
-- §B · Estados de flota + rol/puesto `mecanico`
-- -----------------------------------------------------------------------------
ALTER TABLE public.barcos ADD COLUMN IF NOT EXISTS estado_flota text NOT NULL DEFAULT 'operativo';
ALTER TABLE public.barcos ADD COLUMN IF NOT EXISTS estado_flota_notas text;
ALTER TABLE public.barcos ADD COLUMN IF NOT EXISTS estado_flota_desde timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'barcos_estado_flota_check'
  ) THEN
    ALTER TABLE public.barcos
      ADD CONSTRAINT barcos_estado_flota_check
      CHECK (estado_flota IN ('operativo', 'en_mantenimiento', 'fuera_de_servicio'));
  END IF;
END $$;

COMMENT ON COLUMN public.barcos.estado_flota IS
  'Estado de flota (0044): operativo | en_mantenimiento | fuera_de_servicio. Lo cambia mantenimiento/admin.';

-- El mecánico no es capitán ni marinero: se añade al enum global de roles.
-- (No se usa el literal nuevo en esta misma migración: PG no lo permite dentro
-- de la transacción que ejecuta ALTER TYPE ... ADD VALUE.)
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'mecanico';

-- -----------------------------------------------------------------------------
-- §C · Stock paquete base + cierre de inventario del capitán (reposición Runner)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.stock_paquete_base (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  categoria text NOT NULL DEFAULT 'bebida',
  unidad text NOT NULL DEFAULT 'uds',
  -- `por_pasajero`: cantidad_por_pasajero × pasajeros de la salida.
  -- `fijo_barco`: cantidad_fija por salida, independiente de los pasajeros.
  modo_calculo text NOT NULL DEFAULT 'por_pasajero',
  cantidad_por_pasajero numeric,
  cantidad_fija numeric,
  orden int NOT NULL DEFAULT 0,
  activo boolean NOT NULL DEFAULT true,
  notas text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_paquete_base_modo_check
    CHECK (modo_calculo IN ('por_pasajero', 'fijo_barco'))
);

CREATE UNIQUE INDEX IF NOT EXISTS stock_paquete_base_empresa_nombre_idx
  ON public.stock_paquete_base (empresa_id, lower(nombre));

CREATE TABLE IF NOT EXISTS public.barco_inventario_cierre (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barco_id uuid NOT NULL REFERENCES public.barcos(id) ON DELETE CASCADE,
  reserva_id uuid REFERENCES public.reservas(id) ON DELETE SET NULL,
  fecha date NOT NULL DEFAULT current_date,
  pasajeros int NOT NULL DEFAULT 0,
  -- [{ stock_id, nombre, unidad, necesario, sobrante, a_cargar, cargado, sustituto, nota }]
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_a_cargar numeric NOT NULL DEFAULT 0,
  -- 100 % de `a_cargar` cargado antes de la salida (si no → alerta interna).
  completo boolean NOT NULL DEFAULT false,
  -- El capitán marca la reposición y Runner (proveedor) la sirve.
  reposicion_solicitada boolean NOT NULL DEFAULT false,
  reposicion_notas text,
  notas text,
  cerrado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  cerrado_el timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS barco_inventario_cierre_barco_fecha_idx
  ON public.barco_inventario_cierre (barco_id, fecha DESC);

COMMENT ON TABLE public.barco_inventario_cierre IS
  'Cierre de inventario del capitán (0044): necesario mañana − sobrante del último cierre = a cargar; alerta interna si no está al 100 % antes de salir.';

-- Semilla del paquete base (Brief v1.0) para cada empresa armadora.
INSERT INTO public.stock_paquete_base
  (empresa_id, nombre, categoria, unidad, modo_calculo, cantidad_por_pasajero, cantidad_fija, orden)
SELECT e.id, s.nombre, s.categoria, s.unidad, s.modo, s.por_pasajero, s.fija, s.orden
  FROM public.empresas e
 CROSS JOIN (VALUES
   ('Cerveza',         'bebida',   'uds',      'fijo_barco',   NULL::numeric, 24::numeric, 1),
   ('Vino blanco',     'bebida',   'botellas', 'fijo_barco',   NULL,           2, 2),
   ('Vino rosado',     'bebida',   'botellas', 'fijo_barco',   NULL,           2, 3),
   ('Prosecco',        'bebida',   'botellas', 'fijo_barco',   NULL,           1, 4),
   ('Coca-Cola 1,5 L', 'bebida',   'botellas', 'fijo_barco',   NULL,           1, 5),
   ('Fanta',           'bebida',   'botellas', 'fijo_barco',   NULL,           1, 6),
   ('Sprite',          'bebida',   'botellas', 'fijo_barco',   NULL,           1, 7),
   ('Agua',            'bebida',   'botellas', 'por_pasajero',  1,          NULL, 8),
   ('Toallas',         'dotacion', 'uds',      'por_pasajero',  1,          NULL, 9)
 ) AS s(nombre, categoria, unidad, modo, por_pasajero, fija, orden)
 WHERE 'armador' = ANY(e.tipos)
ON CONFLICT DO NOTHING;


-- -----------------------------------------------------------------------------
-- §D · Reservas: pre-embarque T-48h / T-24h, notas especiales y sustituciones
-- -----------------------------------------------------------------------------
ALTER TABLE public.reservas ADD COLUMN IF NOT EXISTS notas_especiales text;
ALTER TABLE public.reservas ADD COLUMN IF NOT EXISTS sustituciones_stock jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.reservas ADD COLUMN IF NOT EXISTS preembarque_48h_el timestamptz;
ALTER TABLE public.reservas ADD COLUMN IF NOT EXISTS alerta_24h_el timestamptz;

COMMENT ON COLUMN public.reservas.notas_especiales IS
  'Notas/sustituciones especiales de la salida (0044) visibles para capitán y mecánico.';
COMMENT ON COLUMN public.reservas.preembarque_48h_el IS
  'Sello del email de pre-embarque T-48h (enlace de contrato + lista de pasajeros).';
COMMENT ON COLUMN public.reservas.alerta_24h_el IS
  'Sello de la alerta interna T-24h cuando el pre-embarque sigue incompleto.';
COMMENT ON COLUMN public.reservas.sustituciones_stock IS
  'Sustituciones de stock aceptadas para la salida: [{ origen, sustituto, cantidad }].';

-- -----------------------------------------------------------------------------
-- §E · Depósito del broker: «Cobré el depósito» → verificación del admin
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.solicitudes_deposito_broker (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  agencia_id uuid REFERENCES public.empresas(id) ON DELETE SET NULL,
  reserva_id uuid REFERENCES public.reservas(id) ON DELETE SET NULL,
  barco_id uuid REFERENCES public.barcos(id) ON DELETE SET NULL,
  cliente_nombre text,
  importe numeric NOT NULL,
  metodo text NOT NULL DEFAULT 'transferencia',
  referencia text,
  fecha_cobro date NOT NULL DEFAULT current_date,
  estado text NOT NULL DEFAULT 'pendiente_verificacion_admin',
  -- Saldo del charter tras aceptar el depósito (`saldo_pendiente_reserva`).
  saldo_recalculado numeric,
  verificado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  verificado_el timestamptz,
  motivo_rechazo text,
  created_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT solicitudes_deposito_broker_estado_check
    CHECK (estado IN ('pendiente_verificacion_admin', 'aprobada', 'rechazada')),
  CONSTRAINT solicitudes_deposito_broker_importe_check CHECK (importe >= 0)
);

CREATE INDEX IF NOT EXISTS solicitudes_deposito_broker_empresa_estado_idx
  ON public.solicitudes_deposito_broker (empresa_id, estado, created_at DESC);

COMMENT ON TABLE public.solicitudes_deposito_broker IS
  'Flujo «Cobré el depósito» del broker (0044): entra como pendiente_verificacion_admin y solo el admin de plataforma la aprueba (fecha/hora + recálculo de saldo) o la rechaza.';

-- -----------------------------------------------------------------------------
-- §F · Historial mecánico del barco (cierre de incidencias hacia el historial)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.barco_historial_mecanico (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barco_id uuid NOT NULL REFERENCES public.barcos(id) ON DELETE CASCADE,
  incidencia_id uuid REFERENCES public.incidencias(id) ON DELETE SET NULL,
  tipo text NOT NULL DEFAULT 'mecanica',
  titulo text NOT NULL,
  detalle text,
  media_urls jsonb NOT NULL DEFAULT '[]'::jsonb,
  coste numeric,
  creado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_el timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS barco_historial_mecanico_barco_idx
  ON public.barco_historial_mecanico (barco_id, creado_el DESC);

-- Incidencias abiertas desde la vista de flota (sin reserva asociada).
ALTER TABLE public.incidencias ADD COLUMN IF NOT EXISTS barco_id uuid REFERENCES public.barcos(id) ON DELETE SET NULL;
ALTER TABLE public.incidencias ADD COLUMN IF NOT EXISTS origen text NOT NULL DEFAULT 'reserva';
ALTER TABLE public.incidencias ADD COLUMN IF NOT EXISTS cerrada_el timestamptz;
ALTER TABLE public.incidencias ADD COLUMN IF NOT EXISTS coste_reparacion numeric;

CREATE INDEX IF NOT EXISTS incidencias_barco_estado_idx
  ON public.incidencias (barco_id, status);

-- -----------------------------------------------------------------------------
-- §G · RLS + permisos
-- -----------------------------------------------------------------------------
ALTER TABLE public.stock_paquete_base ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barco_inventario_cierre ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.solicitudes_deposito_broker ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.barco_historial_mecanico ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS stock_paquete_base_select ON public.stock_paquete_base;
DROP POLICY IF EXISTS stock_paquete_base_write ON public.stock_paquete_base;
CREATE POLICY stock_paquete_base_select ON public.stock_paquete_base FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(stock_paquete_base.empresa_id));
CREATE POLICY stock_paquete_base_write ON public.stock_paquete_base FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(stock_paquete_base.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(stock_paquete_base.empresa_id));

DROP POLICY IF EXISTS barco_inventario_cierre_select ON public.barco_inventario_cierre;
DROP POLICY IF EXISTS barco_inventario_cierre_write ON public.barco_inventario_cierre;
CREATE POLICY barco_inventario_cierre_select ON public.barco_inventario_cierre FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(barco_inventario_cierre.empresa_id));
CREATE POLICY barco_inventario_cierre_write ON public.barco_inventario_cierre FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(barco_inventario_cierre.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(barco_inventario_cierre.empresa_id));

DROP POLICY IF EXISTS solicitudes_deposito_broker_select ON public.solicitudes_deposito_broker;
DROP POLICY IF EXISTS solicitudes_deposito_broker_write ON public.solicitudes_deposito_broker;
CREATE POLICY solicitudes_deposito_broker_select ON public.solicitudes_deposito_broker FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(solicitudes_deposito_broker.empresa_id));
CREATE POLICY solicitudes_deposito_broker_write ON public.solicitudes_deposito_broker FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(solicitudes_deposito_broker.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(solicitudes_deposito_broker.empresa_id));

DROP POLICY IF EXISTS barco_historial_mecanico_select ON public.barco_historial_mecanico;
DROP POLICY IF EXISTS barco_historial_mecanico_write ON public.barco_historial_mecanico;
CREATE POLICY barco_historial_mecanico_select ON public.barco_historial_mecanico FOR SELECT TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(barco_historial_mecanico.empresa_id));
CREATE POLICY barco_historial_mecanico_write ON public.barco_historial_mecanico FOR ALL TO authenticated
  USING (private.es_admin_plataforma() OR private.es_miembro(barco_historial_mecanico.empresa_id))
  WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(barco_historial_mecanico.empresa_id));

REVOKE ALL ON public.stock_paquete_base FROM PUBLIC, anon;
REVOKE ALL ON public.barco_inventario_cierre FROM PUBLIC, anon;
REVOKE ALL ON public.solicitudes_deposito_broker FROM PUBLIC, anon;
REVOKE ALL ON public.barco_historial_mecanico FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.stock_paquete_base TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.barco_inventario_cierre TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.solicitudes_deposito_broker TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.barco_historial_mecanico TO authenticated;
