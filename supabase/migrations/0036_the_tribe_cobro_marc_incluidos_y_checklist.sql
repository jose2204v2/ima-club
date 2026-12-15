-- THE TRIBE Bloque B (0036): cobro 100% a Marc sin Stripe obligatorio de
-- agencia, extras gratuitos "incluidos" por barco y checklist de preparacion
-- para la tripulacion asignada (incluidos del barco + extras reservados).
-- ============================================================================

ALTER TABLE public.config_plataforma
    ADD COLUMN IF NOT EXISTS exigir_stripe_agencia boolean NOT NULL DEFAULT false;

-- Tasas de plataforma a 0 (se conserva la estructura; editable en Admin).
UPDATE public.config_plataforma
SET tasa_reserva = 0, pct_tasa_reserva = 0, pct_comision_extras = 0
WHERE id = 1;

COMMENT ON COLUMN public.config_plataforma.exigir_stripe_agencia IS
    'THE TRIBE 0036: si es false, la tarifa de agencia y los extras prepago se cobran en la cuenta del armador (100% a Marc) y el onboarding Stripe de la agencia es opcional.';

ALTER TABLE public.extras
    ADD COLUMN IF NOT EXISTS es_gratuito boolean NOT NULL DEFAULT false;

ALTER TABLE public.extras
    ADD CONSTRAINT extras_gratuito_precio_cero_chk
    CHECK (NOT es_gratuito OR COALESCE(price, 0) = 0);

COMMENT ON COLUMN public.extras.es_gratuito IS
    'Extra gratuito: precio 0. Solo puede marcarse incluido en un barco (barco_incluidos); si se reserva, va a la checklist como extra_reserva.';

CREATE TABLE IF NOT EXISTS public.barco_incluidos (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    barco_id uuid NOT NULL REFERENCES public.barcos(id) ON DELETE CASCADE,
    extra_id uuid NOT NULL REFERENCES public.extras(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (barco_id, extra_id)
);

COMMENT ON TABLE public.barco_incluidos IS
    'THE TRIBE 0036: extras gratuitos incluidos de serie en cada barco. Al confirmarse una reserva se copian a reserva_checklist_items (origen incluido_barco).';

CREATE TABLE IF NOT EXISTS public.reserva_checklist_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reserva_id uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
    origen text NOT NULL CHECK (origen IN ('incluido_barco', 'extra_reserva')),
    extra_id uuid REFERENCES public.extras(id) ON DELETE CASCADE,
    nombre_snapshot text NOT NULL,
    completado boolean NOT NULL DEFAULT false,
    completado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
    completado_el timestamptz,
    orden int NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (reserva_id, origen, extra_id)
);

COMMENT ON TABLE public.reserva_checklist_items IS
    'THE TRIBE 0036: checklist del dia anterior para la tripulacion asignada. Se sincroniza desde barco_incluidos y lineas_reserva(tipo=extra) con trigger.';

-- ----------------------------------------------------------------------------
-- Trigger: completado_el/completado_por coherentes al marcar/desmarcar.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.fn_checklist_marca() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF NEW.completado = true AND (
        NEW.completado_el IS NULL
        OR (TG_OP = 'UPDATE' AND OLD.completado = false)
    ) THEN
        NEW.completado_el := COALESCE(NEW.completado_el, now());
        NEW.completado_por := COALESCE(NEW.completado_por, private.mi_usuario_id());
    END IF;

    IF NEW.completado = false THEN
        NEW.completado_el := NULL;
        NEW.completado_por := NULL;
    END IF;

    NEW.updated_at := now();
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_checklist_marca ON public.reserva_checklist_items;
CREATE TRIGGER trg_checklist_marca
    BEFORE INSERT OR UPDATE ON public.reserva_checklist_items
    FOR EACH ROW EXECUTE FUNCTION private.fn_checklist_marca();

-- ----------------------------------------------------------------------------
-- Sync idempotente desde barco_incluidos + lineas_reserva(extra).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.sincronizar_checklist_reserva(p_reserva_id uuid)
    RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
    v_barco_id uuid;
BEGIN
    SELECT r.barco_id INTO v_barco_id FROM public.reservas r WHERE r.id = p_reserva_id;
    IF v_barco_id IS NULL THEN RETURN; END IF;

    INSERT INTO public.reserva_checklist_items
        (reserva_id, origen, extra_id, nombre_snapshot, orden)
    SELECT p_reserva_id, 'incluido_barco', bi.extra_id, x.name, 0
    FROM public.barco_incluidos bi
    JOIN public.extras x ON x.id = bi.extra_id
    WHERE bi.barco_id = v_barco_id
    ON CONFLICT (reserva_id, origen, extra_id) DO NOTHING;

    DELETE FROM public.reserva_checklist_items c
    WHERE c.reserva_id = p_reserva_id
      AND c.origen = 'incluido_barco'
      AND NOT EXISTS (
          SELECT 1 FROM public.barco_incluidos bi
          WHERE bi.barco_id = v_barco_id AND bi.extra_id = c.extra_id
      );

    INSERT INTO public.reserva_checklist_items
        (reserva_id, origen, extra_id, nombre_snapshot, orden)
    SELECT p_reserva_id, 'extra_reserva', l.referencia_id,
           COALESCE(x.name, 'Extra'), 10 + lrn.rn
    FROM (
        SELECT referencia_id, MIN(created_at) AS first_at,
               ROW_NUMBER() OVER (ORDER BY MIN(created_at), referencia_id) AS rn
        FROM public.lineas_reserva
        WHERE reserva_id = p_reserva_id AND tipo = 'extra' AND referencia_id IS NOT NULL
        GROUP BY referencia_id
    ) lrn
    JOIN public.extras x ON x.id = lrn.referencia_id
    ON CONFLICT (reserva_id, origen, extra_id) DO NOTHING;

    DELETE FROM public.reserva_checklist_items c
    WHERE c.reserva_id = p_reserva_id
      AND c.origen = 'extra_reserva'
      AND NOT EXISTS (
          SELECT 1 FROM public.lineas_reserva l
          WHERE l.reserva_id = p_reserva_id AND l.tipo = 'extra'
            AND l.referencia_id = c.extra_id
      );

    UPDATE public.reserva_checklist_items c
    SET nombre_snapshot = x.name
    FROM public.extras x
    WHERE c.reserva_id = p_reserva_id AND c.extra_id = x.id AND c.nombre_snapshot <> x.name;
END $$;

CREATE OR REPLACE FUNCTION private.fn_sync_checklist_reserva() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM private.sincronizar_checklist_reserva(OLD.reserva_id);
        RETURN OLD;
    END IF;
    PERFORM private.sincronizar_checklist_reserva(NEW.reserva_id);
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION private.fn_sync_checklist_barco() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM private.sincronizar_checklist_reserva(r.id)
        FROM public.reservas r WHERE r.barco_id = OLD.barco_id;
        RETURN OLD;
    END IF;
    PERFORM private.sincronizar_checklist_reserva(r.id)
    FROM public.reservas r WHERE r.barco_id = NEW.barco_id;
    RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_checklist_sync_linea ON public.lineas_reserva;
CREATE TRIGGER trg_checklist_sync_linea
    AFTER INSERT OR DELETE OR UPDATE OF tipo, referencia_id ON public.lineas_reserva
    FOR EACH ROW EXECUTE FUNCTION private.fn_sync_checklist_reserva();

DROP TRIGGER IF EXISTS trg_checklist_sync_incluido ON public.barco_incluidos;
CREATE TRIGGER trg_checklist_sync_incluido
    AFTER INSERT OR DELETE ON public.barco_incluidos
    FOR EACH ROW EXECUTE FUNCTION private.fn_sync_checklist_barco();

DROP TRIGGER IF EXISTS trg_checklist_sync_reserva ON public.reservas;
CREATE TRIGGER trg_checklist_sync_reserva
    AFTER INSERT OR UPDATE OF barco_id, status ON public.reservas
    FOR EACH ROW EXECUTE FUNCTION private.fn_sync_checklist_reserva();

-- Backfill: reservas existentes con extras/incluidos.
DO $$
DECLARE r record;
BEGIN
    FOR r IN SELECT id FROM public.reservas WHERE status <> 'cancelada' LOOP
        PERFORM private.sincronizar_checklist_reserva(r.id);
    END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- RLS
-- ----------------------------------------------------------------------------
ALTER TABLE public.barco_incluidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reserva_checklist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS barco_incluidos_select ON public.barco_incluidos;
CREATE POLICY barco_incluidos_select ON public.barco_incluidos
    FOR SELECT TO authenticated
    USING (
        private.es_admin_plataforma()
        OR EXISTS (
            SELECT 1 FROM public.barcos b
            WHERE b.id = barco_incluidos.barco_id
              AND private.es_miembro(b.empresa_id)
        )
        OR EXISTS (
            SELECT 1 FROM public.barcos b
            JOIN public.acuerdos_agencia a ON a.armador_id = b.empresa_id
            WHERE b.id = barco_incluidos.barco_id
              AND private.es_miembro(a.agencia_id)
              AND (a.flota_completa OR b.id = ANY (a.barcos))
        )
    );

DROP POLICY IF EXISTS barco_incluidos_write ON public.barco_incluidos;
CREATE POLICY barco_incluidos_write ON public.barco_incluidos
    FOR ALL TO authenticated
    USING (
        private.es_admin_plataforma()
        OR EXISTS (
            SELECT 1 FROM public.barcos b
            WHERE b.id = barco_incluidos.barco_id
              AND private.es_miembro(b.empresa_id)
        )
    )
    WITH CHECK (
        private.es_admin_plataforma()
        OR EXISTS (
            SELECT 1 FROM public.barcos b
            WHERE b.id = barco_incluidos.barco_id
              AND private.es_miembro(b.empresa_id)
        )
    );

DROP POLICY IF EXISTS checklist_select ON public.reserva_checklist_items;
CREATE POLICY checklist_select ON public.reserva_checklist_items
    FOR SELECT TO authenticated
    USING (private.reserva_accesible(reserva_checklist_items.reserva_id));

DROP POLICY IF EXISTS checklist_update ON public.reserva_checklist_items;
CREATE POLICY checklist_update ON public.reserva_checklist_items
    FOR UPDATE TO authenticated
    USING (private.reserva_accesible(reserva_checklist_items.reserva_id))
    WITH CHECK (private.reserva_accesible(reserva_checklist_items.reserva_id));

CREATE INDEX IF NOT EXISTS idx_barco_incluidos_barco
    ON public.barco_incluidos(barco_id);
CREATE INDEX IF NOT EXISTS idx_checklist_reserva
    ON public.reserva_checklist_items(reserva_id, orden, created_at);

-- ----------------------------------------------------------------------------
-- 0036: private.lineas_propuesta — cobro 100% al armador si no se exige
-- Stripe de agencia. Sin exigir_stripe_agencia: tarifa_agencia y extras se
-- cobran en la cuenta del armador (Marc). Tasa de plataforma: sin linea si 0.
-- ----------------------------------------------------------------------------
-- DROP primero: si el tipo de retorno difiere del vigente (0022), CREATE OR
-- REPLACE falla con 42P13. Reproducible en BD nueva y existente.
DROP FUNCTION IF EXISTS private.lineas_propuesta(uuid);
CREATE FUNCTION private.lineas_propuesta(p_propuesta_id uuid)
RETURNS TABLE(tipo text, referencia_id uuid, empresa_cobradora_id uuid, cobrador_nombre text, concepto text, importe numeric, pct_deposito numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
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
    v_exigir_stripe_agencia boolean;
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

    IF EXISTS (
        SELECT 1
        FROM public.reservas r
        JOIN public.lineas_reserva l ON l.reserva_id = r.id
        WHERE r.proposal_id = p_propuesta_id
    ) THEN
        RETURN QUERY
        SELECT l.tipo, l.referencia_id, l.empresa_cobradora_id,
               COALESCE(e.nombre, CASE WHEN l.tipo = 'tasa_plataforma' THEN 'Boating Ibiza' ELSE 'Plataforma' END),
               CASE l.tipo
                   WHEN 'barco' THEN 'Depósito del barco'
                   WHEN 'tarifa_agencia' THEN 'Tarifa de agencia'
                   WHEN 'extra' THEN COALESCE(x.name, 'Extras prepago')
                   WHEN 'tasa_plataforma' THEN 'Tasa de plataforma'
                   ELSE l.tipo
               END,
               l.importe, l.pct_deposito
        FROM public.lineas_reserva l
        JOIN public.reservas r ON r.id = l.reserva_id
        LEFT JOIN public.empresas e ON e.id = l.empresa_cobradora_id
        LEFT JOIN public.extras x ON x.id = l.referencia_id
        WHERE r.proposal_id = p_propuesta_id
        ORDER BY CASE l.tipo WHEN 'barco' THEN 1 WHEN 'tarifa_agencia' THEN 2 WHEN 'extra' THEN 3 ELSE 4 END, l.created_at;
        RETURN;
    END IF;

    IF p.armador_id IS NULL THEN
        RAISE EXCEPTION 'La propuesta no tiene barco con armador' USING ERRCODE = 'P0002';
    END IF;

    SELECT c.pct_deposito INTO v_pct FROM public.config_armador c WHERE c.empresa_id = p.armador_id;
    IF v_pct IS NULL THEN
        RAISE EXCEPTION 'El armador no tiene config_armador.pct_deposito' USING ERRCODE = 'P0002';
    END IF;

    SELECT cp.tasa_reserva, cp.tipo_tasa_reserva, cp.pct_tasa_reserva,
           COALESCE(cp.exigir_stripe_agencia, false)
    INTO v_tasa_fija, v_tipo_tasa, v_pct_tasa, v_exigir_stripe_agencia
    FROM public.config_plataforma cp WHERE cp.id = 1;

    IF v_tasa_fija IS NULL OR v_tipo_tasa IS NULL THEN
        RAISE EXCEPTION 'config_plataforma no tiene la tasa de reserva configurada' USING ERRCODE = 'P0002';
    END IF;

    v_precio := COALESCE(NULLIF(p.base_price, 0), p.total_price, 0);
    v_extras := GREATEST(COALESCE(p.extras_price, 0), 0);
    v_tarifa := GREATEST(COALESCE(p.total_price, 0) - v_precio - v_extras + COALESCE(p.discount, 0), 0);
    v_deposito := ROUND(v_precio * v_pct / 100.0, 2);

    IF v_tipo_tasa = 'porcentaje' THEN
        v_pct_tasa := GREATEST(COALESCE(v_pct_tasa, 0), 0);
        v_tasa := ROUND((v_precio + v_tarifa) * v_pct_tasa / 100.0, 2);
        v_concepto_tasa := format('Tasa de plataforma (%s %% de la base)', v_pct_tasa);
    ELSE
        v_tasa := ROUND(GREATEST(COALESCE(v_tasa_fija, 0), 0), 2);
        v_concepto_tasa := 'Tasa de plataforma';
    END IF;

    SELECT e.nombre INTO v_armador_nombre FROM public.empresas e WHERE e.id = p.armador_id;
    SELECT e.nombre INTO v_agencia_nombre FROM public.empresas e WHERE e.id = p.agencia_id;

    RETURN QUERY
    SELECT 'barco'::text, NULL::uuid, p.armador_id, COALESCE(v_armador_nombre, 'Armador'),
           format('Depósito %s %% del barco', trim(to_char(v_pct, 'FM999990.##'))), v_deposito, v_pct;

    -- Tarifa de agencia: a la agencia solo si se exige su Stripe; si no, 100% al armador.
    IF v_tarifa > 0 THEN
        IF v_exigir_stripe_agencia AND p.agencia_id IS NOT NULL THEN
            RETURN QUERY
            SELECT 'tarifa_agencia'::text, NULL::uuid, p.agencia_id,
                   COALESCE(v_agencia_nombre, 'Agencia'), 'Tarifa de agencia'::text, v_tarifa, NULL::numeric;
        ELSE
            RETURN QUERY
            SELECT 'tarifa_agencia'::text, NULL::uuid, p.armador_id,
                   COALESCE(v_armador_nombre, 'Armador'), 'Tarifa de agencia'::text, v_tarifa, NULL::numeric;
        END IF;
    END IF;

    IF v_extras > 0 THEN
        RETURN QUERY
        SELECT 'extra'::text, NULL::uuid, p.armador_id, COALESCE(v_armador_nombre, 'Armador'),
               'Extras prepago'::text, v_extras, NULL::numeric;
    END IF;

    IF v_tasa > 0 THEN
        RETURN QUERY
        SELECT 'tasa_plataforma'::text, NULL::uuid, NULL::uuid, 'Boating Ibiza'::text,
               v_concepto_tasa, v_tasa, NULL::numeric;
    END IF;
END;
$$;

COMMENT ON FUNCTION private.lineas_propuesta(uuid) IS
    '0036 THE TRIBE: si exigir_stripe_agencia=false, tarifa_agencia y extras prepago van 100% al armador; tasa plataforma sin linea si importe 0.';

REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM authenticated;

NOTIFY pgrst, 'reload schema';
