-- Migración 0008: Stripe Connect — pagos por línea y comisiones
-- Versión: 2026-11-28
-- Referencias: v3 §6.1–§6.4 (pagos, direct charges, application fee) y §7 (comisiones)

-- =============================================================================
-- 1. `pagos`: columnas de v3 §4 #19 que faltaban
-- =============================================================================
ALTER TABLE public.pagos
    ADD COLUMN IF NOT EXISTS linea_id uuid REFERENCES public.lineas_reserva(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS empresa_cobradora_id uuid REFERENCES public.empresas(id),
    ADD COLUMN IF NOT EXISTS application_fee numeric(12,2),
    ADD COLUMN IF NOT EXISTS comision_stripe numeric(12,2),
    ADD COLUMN IF NOT EXISTS stripe_ids jsonb;

CREATE INDEX IF NOT EXISTS pagos_linea_id_idx ON public.pagos (linea_id);
CREATE INDEX IF NOT EXISTS pagos_empresa_cobradora_id_idx ON public.pagos (empresa_cobradora_id);
CREATE INDEX IF NOT EXISTS pagos_stripe_payment_intent_id_idx ON public.pagos (stripe_payment_intent_id);

COMMENT ON COLUMN public.pagos.linea_id IS
    'Línea de la reserva que se está cobrando (v3 §4 #19).';
COMMENT ON COLUMN public.pagos.empresa_cobradora_id IS
    'Empresa que recibe el direct charge. NULL = plataforma (tasa retenida como application fee).';
COMMENT ON COLUMN public.pagos.application_fee IS
    'Tasa de plataforma retenida como application_fee_amount en el cargo del armador/agencia (v3 §6.2).';
COMMENT ON COLUMN public.pagos.comision_stripe IS
    'Comisión de Stripe del cargo, registrada aparte (v3 §6.4).';
COMMENT ON COLUMN public.pagos.stripe_ids IS
    'Identificadores Stripe: payment_intent, charge, account y payment_method clonado.';

-- =============================================================================
-- 2. `comisiones`: estado y liquidación (v3 §4 #21 y §7)
-- =============================================================================
ALTER TABLE public.comisiones
    ADD COLUMN IF NOT EXISTS estado text NOT NULL DEFAULT 'pendiente',
    ADD COLUMN IF NOT EXISTS pagada_el timestamptz;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'comisiones_estado_check'
          AND conrelid = 'public.comisiones'::regclass
    ) THEN
        ALTER TABLE public.comisiones
            ADD CONSTRAINT comisiones_estado_check
            CHECK (estado IN ('pendiente', 'pagada', 'confirmada'));
    END IF;
END $$;

-- Una comisión por reserva (la liquidación es manual, v3 §7). Los NULL siguen
-- permitidos porque PostgreSQL considera distintos los NULL en un unique.
CREATE UNIQUE INDEX IF NOT EXISTS comisiones_reserva_id_key
    ON public.comisiones (reserva_id);

COMMENT ON COLUMN public.comisiones.estado IS
    'pendiente | pagada (marcada por el armador) | confirmada (recibida por la agencia), v3 §7.';
COMMENT ON COLUMN public.comisiones.owner_id IS 'Armador que debe la comisión.';
COMMENT ON COLUMN public.comisiones.agency_id IS 'Agencia que recibe la comisión.';

NOTIFY pgrst, 'reload schema';
