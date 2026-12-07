-- Migración 0022: Tasa / comisión de plataforma configurable (importe fijo € o %)
-- Versión: 2026-12-06
-- Referencias: v3 §4 #33 (`config_plataforma`), §6.2 (página de pago única) y
--              §6.3 (fórmulas) + regla §8 («ningún importe ni porcentaje fijo en
--              el código: todo se lee de su tabla de configuración»).
--
-- Contenido:
--   1. `config_plataforma.tipo_tasa_reserva` ('fijo' | 'porcentaje') y
--      `pct_tasa_reserva`, con sus CHECK.
--   2. `private.lineas_propuesta(uuid)` recalcula la línea `tasa_plataforma`:
--        - `fijo`       → `config_plataforma.tasa_reserva` (los 20 € de siempre);
--        - `porcentaje` → ROUND((precio_base_barco + margen_agencia) * pct / 100, 2).
--      `public.desglose_propuesta(uuid)` es un wrapper SQL de esa función, así
--      que hereda el cálculo nuevo sin cambios.
--
-- Nota: `public.confirmar_pago_propuesta` sigue reportando `tasa_reserva` en su
-- columna de salida por compatibilidad; el importe real cobrado es siempre el de
-- `lineas_reserva` (fuente de verdad, v3 §6.2).

-- =============================================================================
-- 1. COLUMNAS DE CONFIGURACIÓN
-- =============================================================================
ALTER TABLE public.config_plataforma
    ADD COLUMN IF NOT EXISTS tipo_tasa_reserva text NOT NULL DEFAULT 'fijo';

ALTER TABLE public.config_plataforma
    ADD COLUMN IF NOT EXISTS pct_tasa_reserva numeric(5,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'config_plataforma_tipo_tasa_reserva_check'
    ) THEN
        ALTER TABLE public.config_plataforma
            ADD CONSTRAINT config_plataforma_tipo_tasa_reserva_check
            CHECK (tipo_tasa_reserva IN ('fijo', 'porcentaje'));
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'config_plataforma_pct_tasa_reserva_check'
    ) THEN
        ALTER TABLE public.config_plataforma
            ADD CONSTRAINT config_plataforma_pct_tasa_reserva_check
            CHECK (pct_tasa_reserva >= 0 AND pct_tasa_reserva <= 100);
    END IF;
END
$$;

COMMENT ON COLUMN public.config_plataforma.tipo_tasa_reserva IS
    'Cómo se calcula la tasa de plataforma por reserva: fijo (importe en €) o porcentaje (de precio base del barco + margen de agencia).';
COMMENT ON COLUMN public.config_plataforma.pct_tasa_reserva IS
    'Porcentaje aplicado cuando tipo_tasa_reserva = ''porcentaje''. Se ignora en modo fijo.';

-- Estado de arranque: el piloto sigue con los 20 € fijos de v3 §6.2.
UPDATE public.config_plataforma
SET tipo_tasa_reserva = COALESCE(tipo_tasa_reserva, 'fijo'),
    pct_tasa_reserva = COALESCE(pct_tasa_reserva, 0)
WHERE id = 1;

-- =============================================================================
-- 2. DESGLOSE CON LA TASA CONFIGURABLE
-- =============================================================================
-- Fórmulas v3 §6.3 (con la tasa flexible de la Fase 4):
--   deposito_barco       = precio_base_barco × pct_deposito_armador
--   pago_inicial_cliente = deposito_barco + tarifa_agencia + extras_prepago + tasa
--   saldo_charter        = precio_base_barco − deposito_barco
CREATE OR REPLACE FUNCTION private.lineas_propuesta(p_propuesta_id uuid)
RETURNS TABLE (
    tipo text,
    referencia_id uuid,
    empresa_cobradora_id uuid,
    empresa_nombre text,
    concepto text,
    importe numeric,
    pct_deposito numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    p record;
    v_pct numeric;
    v_precio numeric;
    v_extras numeric;
    v_tarifa numeric;
    v_tasa_fija numeric;
    v_tipo_tasa text;
    v_pct_tasa numeric;
    v_tasa numeric;
    v_concepto_tasa text;
    v_deposito numeric;
    v_armador_nombre text;
    v_agencia_nombre text;
BEGIN
    SELECT pr.id, pr.agencia_id, pr.barco_id, pr.base_price, pr.extras_price,
           pr.discount, pr.total_price, b.empresa_id AS armador_id
    INTO p
    FROM public.propuestas pr
    LEFT JOIN public.barcos b ON b.id = pr.barco_id
    WHERE pr.id = p_propuesta_id;

    IF p.id IS NULL THEN
        RAISE EXCEPTION 'Propuesta % no encontrada', p_propuesta_id USING ERRCODE = 'P0002';
    END IF;

    -- Si la reserva ya tiene líneas, esas son la verdad (propuesta aceptada).
    IF EXISTS (
        SELECT 1
        FROM public.reservas r
        JOIN public.lineas_reserva l ON l.reserva_id = r.id
        WHERE r.proposal_id = p_propuesta_id
    ) THEN
        RETURN QUERY
        SELECT l.tipo,
               l.referencia_id,
               l.empresa_cobradora_id,
               COALESCE(
                   e.nombre,
                   CASE WHEN l.tipo = 'tasa_plataforma' THEN 'Boating Ibiza' ELSE 'Plataforma' END
               ),
               CASE l.tipo
                   WHEN 'barco' THEN 'Depósito del barco'
                   WHEN 'tarifa_agencia' THEN 'Tarifa de agencia'
                   WHEN 'extra' THEN COALESCE(x.name, 'Extras prepago')
                   WHEN 'tasa_plataforma' THEN 'Tasa de plataforma'
                   ELSE l.tipo
               END,
               l.importe,
               l.pct_deposito
        FROM public.lineas_reserva l
        JOIN public.reservas r ON r.id = l.reserva_id
        LEFT JOIN public.empresas e ON e.id = l.empresa_cobradora_id
        LEFT JOIN public.extras x ON x.id = l.referencia_id
        WHERE r.proposal_id = p_propuesta_id
        ORDER BY CASE l.tipo
                     WHEN 'barco' THEN 1
                     WHEN 'tarifa_agencia' THEN 2
                     WHEN 'extra' THEN 3
                     ELSE 4
                 END,
                 l.created_at;
        RETURN;
    END IF;

    -- Preview (propuesta aún sin reserva).
    IF p.armador_id IS NULL THEN
        RAISE EXCEPTION 'La propuesta no tiene barco con armador' USING ERRCODE = 'P0002';
    END IF;

    SELECT c.pct_deposito INTO v_pct
    FROM public.config_armador c
    WHERE c.empresa_id = p.armador_id;

    IF v_pct IS NULL THEN
        RAISE EXCEPTION 'El armador no tiene config_armador.pct_deposito' USING ERRCODE = 'P0002';
    END IF;

    SELECT cp.tasa_reserva, cp.tipo_tasa_reserva, cp.pct_tasa_reserva
    INTO v_tasa_fija, v_tipo_tasa, v_pct_tasa
    FROM public.config_plataforma cp
    WHERE cp.id = 1;

    IF v_tasa_fija IS NULL OR v_tipo_tasa IS NULL THEN
        RAISE EXCEPTION 'config_plataforma no tiene la tasa de reserva configurada'
            USING ERRCODE = 'P0002';
    END IF;

    v_precio := COALESCE(NULLIF(p.base_price, 0), p.total_price, 0);
    v_extras := GREATEST(COALESCE(p.extras_price, 0), 0);
    v_tarifa := GREATEST(
        COALESCE(p.total_price, 0) - v_precio - v_extras + COALESCE(p.discount, 0),
        0
    );
    v_deposito := ROUND(v_precio * v_pct / 100.0, 2);

    -- Tasa de plataforma (v3 §6.2–§6.3): importe fijo en € o porcentaje sobre
    -- (precio base del barco + margen de agencia), redondeado al céntimo.
    IF v_tipo_tasa = 'porcentaje' THEN
        v_pct_tasa := GREATEST(COALESCE(v_pct_tasa, 0), 0);
        v_tasa := ROUND((v_precio + v_tarifa) * v_pct_tasa / 100.0, 2);
        -- `%s` sobre el numeric(5,2) mantiene los decimales (2.50 → "2.50"); con
        -- `to_char` la máscara `##` no es válida y redondeaba a entero.
        v_concepto_tasa := format('Tasa de plataforma (%s %% de la base)', v_pct_tasa);
    ELSE
        v_tasa := ROUND(GREATEST(COALESCE(v_tasa_fija, 0), 0), 2);
        v_concepto_tasa := 'Tasa de plataforma';
    END IF;

    SELECT e.nombre INTO v_armador_nombre FROM public.empresas e WHERE e.id = p.armador_id;
    SELECT e.nombre INTO v_agencia_nombre FROM public.empresas e WHERE e.id = p.agencia_id;

    -- Línea 1: depósito del barco (cobrador = armador dueño del barco).
    RETURN QUERY
    SELECT 'barco'::text,
           NULL::uuid,
           p.armador_id,
           COALESCE(v_armador_nombre, 'Armador'),
           format('Depósito %s %% del barco', trim(to_char(v_pct, 'FM999990.##'))),
           v_deposito,
           v_pct;

    -- Línea 2: tarifa propia de agencia (si la propuesta lleva margen).
    IF v_tarifa > 0 AND p.agencia_id IS NOT NULL THEN
        RETURN QUERY
        SELECT 'tarifa_agencia'::text,
               NULL::uuid,
               p.agencia_id,
               COALESCE(v_agencia_nombre, 'Agencia'),
               'Tarifa de agencia'::text,
               v_tarifa,
               NULL::numeric;
    END IF;

    -- Línea 3: extras prepago (en el piloto, agregados al armador).
    IF v_extras > 0 THEN
        RETURN QUERY
        SELECT 'extra'::text,
               NULL::uuid,
               p.armador_id,
               COALESCE(v_armador_nombre, 'Armador'),
               'Extras prepago'::text,
               v_extras,
               NULL::numeric;
    END IF;

    -- Línea 4: tasa de plataforma (cobrador NULL = plataforma).
    RETURN QUERY
    SELECT 'tasa_plataforma'::text,
           NULL::uuid,
           NULL::uuid,
           'Boating Ibiza'::text,
           v_concepto_tasa,
           v_tasa,
           NULL::numeric;
END;
$$;

COMMENT ON FUNCTION private.lineas_propuesta(uuid) IS
    'Desglose de una propuesta según v3 §6.3 con la tasa de plataforma configurable: importe fijo (tasa_reserva) o porcentaje de (precio del barco + margen de agencia).';

-- Privacidad: vive en `private` y solo la usan RPC con service role.
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM authenticated;

-- `public.desglose_propuesta(uuid)` es `SELECT * FROM private.lineas_propuesta(...)`:
-- hereda el cálculo nuevo sin necesidad de recrearla.
COMMENT ON FUNCTION public.desglose_propuesta(uuid) IS
    'Desglose de la página de pago única (v3 §6.2) con la tasa de plataforma en importe fijo o porcentaje según config_plataforma.';

NOTIFY pgrst, 'reload schema';

