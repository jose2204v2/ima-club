-- Migración 0010: Fase 2 — Liquidación de comisiones en 2 pasos y cancelaciones
-- Versión: 2026-11-29
-- Referencias: v3 §3.3 (liquidar comisiones: armador marca pagada, agencia
--             confirma recibida), §7 (comisiones y liquidación manual) y §8
--             (cancelaciones, reembolsos íntegros del armador y registro).
--
-- Contenido:
--   1. `comisiones`: estado `pagada_armador`/`anulada`, referencia y fechas
--   2. `reembolsos`: identificadores de Stripe y porcentaje aplicado
--   3. `reservas`: quién cancela, cuándo y por qué (v3 §8)
--   4. `politicas_cancelacion`: formato de `tramos` + semilla editable

-- =============================================================================
-- 1. COMISIONES: LIQUIDACIÓN EN DOS PASOS (v3 §3.3 y §7)
-- =============================================================================
ALTER TABLE public.comisiones
    ADD COLUMN IF NOT EXISTS referencia text,
    ADD COLUMN IF NOT EXISTS pagada_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS confirmada_el timestamptz;

ALTER TABLE public.comisiones DROP CONSTRAINT IF EXISTS comisiones_estado_check;

ALTER TABLE public.comisiones
    ADD CONSTRAINT comisiones_estado_check
    CHECK (estado IN ('pendiente', 'pagada_armador', 'pagada', 'confirmada', 'anulada'));

COMMENT ON COLUMN public.comisiones.estado IS
    'pendiente → pagada_armador (el armador marca el pago) → pagada (la agencia confirma la recepción). confirmada se mantiene por compatibilidad; anulada = comisión anulada por cancelación del armador (v3 §7 y §8).';
COMMENT ON COLUMN public.comisiones.referencia IS
    'Referencia del pago armador→agencia (transferencia, Bizum, etc.), v3 §7.';
COMMENT ON COLUMN public.comisiones.pagada_el IS
    'Fecha declarada del pago armador→agencia (v3 §7).';
COMMENT ON COLUMN public.comisiones.pagada_por IS
    'Usuario del armador que marcó la comisión como pagada.';
COMMENT ON COLUMN public.comisiones.confirmada_el IS
    'Fecha en la que la agencia confirma que ha recibido la comisión.';

CREATE INDEX IF NOT EXISTS comisiones_owner_estado_idx
    ON public.comisiones (owner_id, estado);

CREATE INDEX IF NOT EXISTS comisiones_agency_estado_idx
    ON public.comisiones (agency_id, estado);

-- =============================================================================
-- 2. REEMBOLSOS: TRAZABILIDAD DE STRIPE CONNECT (v3 §8)
-- =============================================================================
ALTER TABLE public.reembolsos
    ADD COLUMN IF NOT EXISTS stripe_refund_id text,
    ADD COLUMN IF NOT EXISTS stripe_account_id text,
    ADD COLUMN IF NOT EXISTS cancelado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS porcentaje numeric(5, 2);

CREATE INDEX IF NOT EXISTS reembolsos_pago_id_idx ON public.reembolsos (pago_id);

COMMENT ON COLUMN public.reembolsos.stripe_refund_id IS
    'Id del refund en la cuenta conectada (re_…). NULL si el reembolso fue manual.';
COMMENT ON COLUMN public.reembolsos.stripe_account_id IS
    'Cuenta Connect (acct_…) donde se ejecutó el refund.';
COMMENT ON COLUMN public.reembolsos.porcentaje IS
    'Porcentaje de reembolso aplicado sobre el pago (v3 §8).';

-- =============================================================================
-- 3. RESERVAS: REGISTRO DE LA CANCELACIÓN (v3 §8)
-- =============================================================================
ALTER TABLE public.reservas
    ADD COLUMN IF NOT EXISTS cancelada_el timestamptz,
    ADD COLUMN IF NOT EXISTS cancelada_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS motivo_cancelacion text;

COMMENT ON COLUMN public.reservas.cancelada_el IS
    'Momento de la cancelación (v3 §8).';
COMMENT ON COLUMN public.reservas.cancelada_por IS
    'Usuario que canceló (v3 §8: "cada cancelación registra quién cancela").';
COMMENT ON COLUMN public.reservas.motivo_cancelacion IS
    'armador | agencia | fuerza_mayor | cliente (+ detalle en el texto), v3 §8.';

-- =============================================================================
-- 4. POLÍTICAS DE CANCELACIÓN: FORMATO DE TRAMOS Y SEMILLA EDITABLE
-- =============================================================================
COMMENT ON COLUMN public.politicas_cancelacion.tramos IS
    'Tramos de v3 §8: [{"dias_antes":30,"pct_reembolso":100}, …]. Se aplica el tramo con dias_antes <= días restantes más alto. Valores editables en BD.';

COMMENT ON COLUMN public.politicas_cancelacion.causas_fuerza_mayor IS
    'Causas que permiten reembolso íntegro aunque la política no lo contemple (v3 §8).';

INSERT INTO public.politicas_cancelacion (empresa_id, tramos, causas_fuerza_mayor, texto_cliente)
SELECT e.id,
       '[{"dias_antes":30,"pct_reembolso":100},{"dias_antes":15,"pct_reembolso":50},{"dias_antes":7,"pct_reembolso":25},{"dias_antes":0,"pct_reembolso":0}]'::jsonb,
       ARRAY['fuerza_mayor', 'meteorologia']::text[],
       'Reembolso según los días de antelación con los que se cancele. Si cancela el armador, el reembolso es íntegro, incluida la tasa de gestión.'
FROM public.empresas e
WHERE 'armador' = ANY (e.tipos)
  AND NOT EXISTS (
      SELECT 1 FROM public.politicas_cancelacion p WHERE p.empresa_id = e.id
  );

INSERT INTO public.politicas_cancelacion (empresa_id, tramos, causas_fuerza_mayor, texto_cliente)
SELECT e.id,
       '[{"dias_antes":30,"pct_reembolso":100},{"dias_antes":15,"pct_reembolso":50},{"dias_antes":7,"pct_reembolso":25},{"dias_antes":0,"pct_reembolso":0}]'::jsonb,
       ARRAY['fuerza_mayor', 'meteorologia']::text[],
       'Reembolso según los días de antelación con los que se cancele. Si cancela el armador, el reembolso es íntegro, incluida la tasa de gestión.'
FROM public.empresas e
WHERE 'agencia' = ANY (e.tipos)
  AND NOT EXISTS (
      SELECT 1 FROM public.politicas_cancelacion p WHERE p.empresa_id = e.id
  );

NOTIFY pgrst, 'reload schema';
