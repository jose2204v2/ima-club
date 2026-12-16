-- Migration 0037: Bloque C – Finanzas empresa y pagos a personal (THE TRIBE)
--
-- Crea:
--   public.gastos_empresa      (gastos operativos de la empresa armadora)
--   public.pagos_empleados     (pagos/nóminas a trabajadores)
--
-- RLS estricta con los helpers reales del proyecto (0036):
--   private.es_admin_plataforma() OR private.es_miembro(empresa_id)
-- Capitán, marinero, azafata, agente comercial y cliente quedan excluidos
-- en la capa de aplicación (`contextoPuedeMutarFinanzas` + guard de ruta).

-- ---------------------------------------------------------------------------
-- 1. Tabla: gastos_empresa
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.gastos_empresa (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  barco_id uuid REFERENCES public.barcos(id) ON DELETE SET NULL,
  categoria text NOT NULL CHECK (
    categoria = ANY (ARRAY[
      'combustible',
      'amarre',
      'mantenimiento',
      'seguro',
      'limpieza',
      'provisiones',
      'licencias',
      'marketing',
      'otros'
    ])
  ),
  concepto text NOT NULL,
  importe numeric(12,2) NOT NULL CHECK (importe > 0),
  moneda text NOT NULL DEFAULT 'EUR' CHECK (moneda = 'EUR'),
  fecha date NOT NULL DEFAULT CURRENT_DATE,
  factura_url text,
  notas text,
  creado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_gastos_empresa_empresa_fecha ON public.gastos_empresa (empresa_id, fecha DESC);
CREATE INDEX IF NOT EXISTS idx_gastos_empresa_barco ON public.gastos_empresa (barco_id) WHERE barco_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_gastos_empresa_categoria ON public.gastos_empresa (categoria);

ALTER TABLE public.gastos_empresa ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS gastos_empresa_select_directivo ON public.gastos_empresa;
DROP POLICY IF EXISTS gastos_empresa_insert_directivo ON public.gastos_empresa;
DROP POLICY IF EXISTS gastos_empresa_update_directivo ON public.gastos_empresa;
DROP POLICY IF EXISTS gastos_empresa_delete_directivo ON public.gastos_empresa;
DROP POLICY IF EXISTS gastos_empresa_select ON public.gastos_empresa;
DROP POLICY IF EXISTS gastos_empresa_write ON public.gastos_empresa;

CREATE POLICY gastos_empresa_select
    ON public.gastos_empresa FOR SELECT TO authenticated
    USING (
        private.es_admin_plataforma()
        OR private.es_miembro(gastos_empresa.empresa_id)
    );

CREATE POLICY gastos_empresa_write
    ON public.gastos_empresa FOR ALL TO authenticated
    USING (
        private.es_admin_plataforma()
        OR private.es_miembro(gastos_empresa.empresa_id)
    )
    WITH CHECK (
        private.es_admin_plataforma()
        OR private.es_miembro(gastos_empresa.empresa_id)
    );

-- ---------------------------------------------------------------------------
-- 2. Tabla: pagos_empleados
CREATE TABLE IF NOT EXISTS public.pagos_empleados (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  empleado_id uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (
    tipo = ANY (ARRAY['nómina', 'complemento', 'bono', 'reembolso', 'otro'])
  ),
  concepto text NOT NULL,
  importe numeric(12,2) NOT NULL CHECK (importe > 0),
  moneda text NOT NULL DEFAULT 'EUR' CHECK (moneda = 'EUR'),
  periodo_desde date,
  periodo_hasta date,
  fecha_pago date NOT NULL DEFAULT CURRENT_DATE,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (
    estado = ANY (ARRAY['pendiente', 'pagado', 'cancelado'])
  ),
  metodo_pago text,
  referencia_externa text,
  notas text,
  creado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pagos_empleados_empleado ON public.pagos_empleados (empleado_id, fecha_pago DESC);
CREATE INDEX IF NOT EXISTS idx_pagos_empleados_empresa ON public.pagos_empleados (empresa_id, estado);
CREATE INDEX IF NOT EXISTS idx_pagos_empleados_estado ON public.pagos_empleados (estado) WHERE estado = 'pendiente';

ALTER TABLE public.pagos_empleados ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS pagos_empleados_select_directivo ON public.pagos_empleados;
DROP POLICY IF EXISTS pagos_empleados_insert_directivo ON public.pagos_empleados;
DROP POLICY IF EXISTS pagos_empleados_update_directivo ON public.pagos_empleados;
DROP POLICY IF EXISTS pagos_empleados_delete_directivo ON public.pagos_empleados;
DROP POLICY IF EXISTS pagos_empleados_select ON public.pagos_empleados;
DROP POLICY IF EXISTS pagos_empleados_write ON public.pagos_empleados;

CREATE POLICY pagos_empleados_select
    ON public.pagos_empleados FOR SELECT TO authenticated
    USING (
        private.es_admin_plataforma()
        OR private.es_miembro(pagos_empleados.empresa_id)
    );

CREATE POLICY pagos_empleados_write
    ON public.pagos_empleados FOR ALL TO authenticated
    USING (
        private.es_admin_plataforma()
        OR private.es_miembro(pagos_empleados.empresa_id)
    )
    WITH CHECK (
        private.es_admin_plataforma()
        OR private.es_miembro(pagos_empleados.empresa_id)
    );

-- ---------------------------------------------------------------------------
-- 3. Comentarios de documentación
-- ---------------------------------------------------------------------------

COMMENT ON TABLE public.gastos_empresa IS 'THE TRIBE Bloque C (0037): gastos operativos de la empresa armadora. RLS: private.es_admin_plataforma() o private.es_miembro(empresa_id).';
COMMENT ON TABLE public.pagos_empleados IS 'THE TRIBE Bloque C (0037): pagos y nóminas a trabajadores. RLS: private.es_admin_plataforma() o private.es_miembro(empresa_id).';
-- ---------------------------------------------------------------------------

REVOKE ALL ON public.gastos_empresa FROM PUBLIC, anon;
REVOKE ALL ON public.pagos_empleados FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.gastos_empresa TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pagos_empleados TO authenticated;

NOTIFY pgrst, 'reload schema';