-- Migración 0020: pago atómico de la propuesta (v3 §5.1, §5.2 y §6.2)
-- Versión: 2026-12-01
--
-- Regla de negocio (v3 §5.1–§5.2 y §6.2):
--   "Sin depósito pagado no hay confirmación." La propuesta NO se acepta, ni se
--   crea la reserva, ni se marca la franja como `reservado` antes de que Stripe
--   haya cobrado todos los cargos de la página de pago única.
--
-- Contenido:
--   1. `public.confirmar_pago_propuesta(id, pagos jsonb)`: única vía de
--      aceptación. Valida el TBC y, en una sola transacción, crea la reserva ya
--      `confirmada`, guarda `lineas_reserva`, registra los `pagos` completados,
--      pasa la franja a `reservado`, marca la propuesta `aceptada` y genera la
--      comisión `pendiente` (v3 §7). Idempotente por `proposal_id`.
--   2. Se elimina `public.aceptar_propuesta(uuid)`, que creaba la reserva en
--      `pendiente_pago` antes de cobrar y dejaba reservas sin pagar si el cliente
--      abandonaba la pantalla.
--   3. Privilegios: solo `service_role` (portal público server-side, §3.3).
--
-- Regla §8: la tasa sale de `config_plataforma.tasa_reserva`, el depósito de
-- `config_armador.pct_deposito` y la comisión de `acuerdos_agencia`. Nada fijo.

-- =============================================================================
-- 1. CONFIRMACIÓN ATÓMICA: propuesta + reserva + pagos + franja + comisión
-- =============================================================================
-- `p_pagos` es un array con **una entrada por línea cobrada**:
--   [{ "tipo": "barco", "amount": 300,
--      "stripe_payment_intent_id": "pi_…",
--      "application_fee": 20, "comision_stripe": 9.12,
--      "stripe_ids": { "account": "acct_…", "charge": "ch_…" } }, …]
-- El `amount` se usa solo para comprobar la cobertura del pago inicial: el
-- importe registrado en `pagos` es siempre el de la línea (fuente de verdad).
CREATE OR REPLACE FUNCTION public.confirmar_pago_propuesta(
    p_propuesta_id uuid,
    p_pagos jsonb
)
RETURNS TABLE (
    reserva_id uuid,
    total numeric,
    pago_inicial numeric,
    saldo_barco numeric,
    deposito_barco numeric,
    tasa_plataforma numeric,
    estado text,
    ya_confirmada boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    p record;
    v_reserva_id uuid;
    v_reserva_estado text;
    v_dispo_id uuid;
    v_dispo_estado text;
    v_dispo_expira timestamptz;
    v_dispo_agencia uuid;
    v_armador_id uuid;
    v_barco_nombre text;
    v_precio numeric;
    v_deposito numeric;
    v_pago_inicial numeric;
    v_pagado numeric;
    v_saldo numeric;
    v_total numeric;
    v_tasa numeric;
    v_pct_comision numeric;
    v_base_comisionable text;
    v_base_comision numeric;
    v_comision numeric;
    v_estado text;
    v_ya_confirmada boolean := false;
BEGIN
    IF p_pagos IS NULL OR jsonb_typeof(p_pagos) <> 'array' THEN
        RAISE EXCEPTION 'Los pagos deben enviarse como un array JSON' USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(p_pagos) = 0 THEN
        RAISE EXCEPTION 'No hay cargos que registrar para esta propuesta' USING ERRCODE = '22023';
    END IF;

    IF jsonb_array_length(p_pagos) <> (
        SELECT COUNT(DISTINCT item ->> 'tipo')
        FROM jsonb_array_elements(p_pagos) AS item
    ) THEN
        RAISE EXCEPTION 'Hay cargos duplicados para la misma línea' USING ERRCODE = '22023';
    END IF;

    -- Serializa la aceptación por propuesta (idempotencia y doble clic).
    SELECT pr.id, pr.status, pr.barco_id, pr.fecha, pr.clave_franja, pr.cliente_id,
           pr.agencia_id, pr.base_price, pr.total_price, pr.extras_price, pr.discount
    INTO p
    FROM public.propuestas pr
    WHERE pr.id = p_propuesta_id
    FOR UPDATE;

    IF p.id IS NULL THEN
        RAISE EXCEPTION 'Propuesta % no encontrada', p_propuesta_id USING ERRCODE = 'P0002';
    END IF;

    IF p.status IN ('rechazada', 'expirada') THEN
        RAISE EXCEPTION 'La propuesta está en estado % y no se puede cobrar', p.status
            USING ERRCODE = '22023';
    END IF;

    SELECT b.empresa_id, b.nombre INTO v_armador_id, v_barco_nombre
    FROM public.barcos b
    WHERE b.id = p.barco_id;

    SELECT r.id, r.status::text
    INTO v_reserva_id, v_reserva_estado
    FROM public.reservas r
    WHERE r.proposal_id = p_propuesta_id
    ORDER BY r.created_at
    LIMIT 1
    FOR UPDATE;

    IF v_reserva_id IS NOT NULL THEN
        IF v_reserva_estado IN ('confirmada', 'en_curso', 'completada', 'pagada') THEN
            -- Ya estaba pagada: se devuelven los totales sin volver a cobrar.
            v_ya_confirmada := true;
        ELSIF v_reserva_estado = 'cancelada' THEN
            RAISE EXCEPTION 'La reserva de esta propuesta está cancelada' USING ERRCODE = '22023';
        ELSE
            -- Reserva heredada en `pendiente_pago` (flujo anterior): se confirma
            -- con los cargos que acaba de cobrar Stripe.
            UPDATE public.reservas SET status = 'confirmada' WHERE reservas.id = v_reserva_id;
            DELETE FROM public.pagos
            WHERE pagos.reserva_id = v_reserva_id AND pagos.status <> 'completado';
        END IF;
    ELSE
        IF p.status NOT IN ('borrador', 'enviada') THEN
            RAISE EXCEPTION 'La propuesta no se puede cobrar en estado %', p.status
                USING ERRCODE = '22023';
        END IF;

        IF v_armador_id IS NULL THEN
            RAISE EXCEPTION 'La propuesta no tiene barco con armador' USING ERRCODE = 'P0002';
        END IF;

        -- TBC vigente de la franja (v3 §5.2 pasos 3–4): se bloquea la fila.
        SELECT d.id, d.estado::text, d.expires_at, d.agencia_reservada_id
        INTO v_dispo_id, v_dispo_estado, v_dispo_expira, v_dispo_agencia
        FROM public.disponibilidad d
        WHERE d.barco_id = p.barco_id
          AND d.fecha = p.fecha
          AND d.clave_franja = p.clave_franja
        FOR UPDATE;

        IF v_dispo_id IS NULL
           OR v_dispo_estado NOT IN ('tbc', 'reservado')
           OR (v_dispo_estado = 'tbc' AND (v_dispo_expira IS NULL OR v_dispo_expira <= now())) THEN
            RAISE EXCEPTION 'El TBC de la franja no está vigente; no se puede confirmar el cobro'
                USING ERRCODE = '23P01';
        END IF;

        IF v_dispo_agencia IS NOT NULL
           AND p.agencia_id IS NOT NULL
           AND v_dispo_agencia <> p.agencia_id THEN
            RAISE EXCEPTION 'La franja está retenida por otra agencia' USING ERRCODE = '23P01';
        END IF;

        INSERT INTO public.reservas (
            proposal_id, cliente_id, barco_id, fecha, clave_franja, status, total_price
        )
        VALUES (
            p_propuesta_id, p.cliente_id, p.barco_id, p.fecha, p.clave_franja, 'confirmada', 0
        )
        RETURNING id INTO v_reserva_id;

        INSERT INTO public.lineas_reserva (
            reserva_id, tipo, referencia_id, empresa_cobradora_id, importe, pct_deposito
        )
        SELECT v_reserva_id, l.tipo, l.referencia_id, l.empresa_cobradora_id, l.importe, l.pct_deposito
        FROM private.lineas_propuesta(p_propuesta_id) l;
    END IF;

    -- Totales del pago inicial desde las líneas (fuente de verdad, §6.3).
    SELECT COALESCE(SUM(l.importe), 0),
           COALESCE(SUM(l.importe) FILTER (WHERE l.tipo = 'barco'), 0)
    INTO v_pago_inicial, v_deposito
    FROM public.lineas_reserva l
    WHERE l.reserva_id = v_reserva_id;

    SELECT cp.tasa_reserva INTO v_tasa
    FROM public.config_plataforma cp
    WHERE cp.id = 1;

    v_precio := COALESCE(NULLIF(p.base_price, 0), p.total_price, 0);
    v_saldo := ROUND(GREATEST(v_precio - v_deposito, 0), 2);
    v_total := ROUND(v_pago_inicial + v_saldo, 2);

    IF NOT v_ya_confirmada THEN
        IF v_pago_inicial <= 0 THEN
            RAISE EXCEPTION 'La reserva no tiene líneas que cobrar' USING ERRCODE = '22023';
        END IF;

        -- Los cargos de Stripe deben cubrir TODO el pago inicial.
        SELECT COALESCE(SUM(COALESCE((item ->> 'amount')::numeric, 0)), 0)
        INTO v_pagado
        FROM jsonb_array_elements(p_pagos) AS item;

        IF v_pagado + 0.01 < v_pago_inicial THEN
            RAISE EXCEPTION 'Los cargos cobrados (%) no cubren el pago inicial (%)', v_pagado, v_pago_inicial
                USING ERRCODE = '22023';
        END IF;

        -- Un `pagos` completado por línea cobrada (v3 §6.2).
        INSERT INTO public.pagos (
            reserva_id, linea_id, empresa_cobradora_id, type, method, amount, status,
            stripe_payment_intent_id, application_fee, comision_stripe, stripe_ids
        )
        SELECT v_reserva_id,
               l.id,
               l.empresa_cobradora_id,
               (CASE l.tipo
                    WHEN 'barco' THEN 'deposito'
                    WHEN 'extra' THEN 'extra'
                    WHEN 'saldo' THEN 'saldo'
                    WHEN 'propina' THEN 'propina'
                    ELSE 'tarifa_fija'
                END)::public.payment_type,
               'stripe'::public.payment_method,
               l.importe,
               'completado'::public.payment_status,
               item ->> 'stripe_payment_intent_id',
               NULLIF(item ->> 'application_fee', '')::numeric,
               NULLIF(item ->> 'comision_stripe', '')::numeric,
               COALESCE(item -> 'stripe_ids', '{}'::jsonb)
        FROM jsonb_array_elements(p_pagos) AS item
        JOIN public.lineas_reserva l
          ON l.reserva_id = v_reserva_id
         AND l.tipo = (item ->> 'tipo');

        IF EXISTS (
            SELECT 1
            FROM public.lineas_reserva l
            WHERE l.reserva_id = v_reserva_id
              AND NOT EXISTS (
                  SELECT 1
                  FROM public.pagos pg
                  WHERE pg.reserva_id = v_reserva_id
                    AND pg.linea_id = l.id
                    AND pg.status = 'completado'
              )
        ) THEN
            RAISE EXCEPTION 'Faltan cargos cobrados para alguna línea de la reserva'
                USING ERRCODE = '22023';
        END IF;

        -- Comisión pendiente (v3 §7): acuerdo armador–agencia, liquidación manual.
        IF p.agencia_id IS NOT NULL AND v_armador_id IS NOT NULL THEN
            SELECT a.pct_comision, a.base_comisionable
            INTO v_pct_comision, v_base_comisionable
            FROM public.acuerdos_agencia a
            WHERE a.armador_id = v_armador_id
              AND a.agencia_id = p.agencia_id
            LIMIT 1;

            IF v_pct_comision IS NOT NULL THEN
                v_base_comision := ROUND(
                    COALESCE(NULLIF(p.base_price, 0), p.total_price, 0)
                    + CASE
                          WHEN COALESCE(v_base_comisionable, 'solo_barco') <> 'solo_barco'
                              THEN GREATEST(COALESCE(p.extras_price, 0), 0)
                          ELSE 0
                      END,
                    2
                );
                v_comision := ROUND(v_base_comision * v_pct_comision / 100.0, 2);

                INSERT INTO public.comisiones (
                    reserva_id, agency_id, owner_id, porcentaje, base_amount, commission_amount, estado
                )
                VALUES (
                    v_reserva_id, p.agencia_id, v_armador_id, v_pct_comision,
                    v_base_comision, v_comision, 'pendiente'
                )
                -- Sin target: `reserva_id` es también un OUT de la función y el
                -- ON CONFLICT con columna sería ambiguo dentro de PL/pgSQL.
                ON CONFLICT DO NOTHING;
            END IF;
        END IF;

        UPDATE public.propuestas
        SET status = 'aceptada'
        WHERE propuestas.id = p_propuesta_id AND propuestas.status <> 'aceptada';

        UPDATE public.disponibilidad
        SET estado = 'reservado', expires_at = NULL
        WHERE disponibilidad.barco_id = p.barco_id
          AND disponibilidad.fecha = p.fecha
          AND disponibilidad.clave_franja = p.clave_franja;

        IF p.agencia_id IS NOT NULL THEN
            INSERT INTO public.notificaciones (usuario_id, type, content)
            SELECT m.usuario_id,
                   'reserva_confirmada',
                   format(
                       'El cliente ha pagado la propuesta del barco %s (%s, %s). Reserva confirmada.',
                       COALESCE(v_barco_nombre, 'la embarcación'),
                       to_char(p.fecha, 'DD/MM/YYYY'),
                       p.clave_franja
                   )
            FROM public.membresias m
            WHERE m.empresa_id = p.agencia_id
              AND m.activo = true;
        END IF;

        UPDATE public.reservas SET total_price = v_total WHERE reservas.id = v_reserva_id;
    END IF;

    SELECT r.status::text INTO v_estado
    FROM public.reservas r
    WHERE r.id = v_reserva_id;

    RETURN QUERY
    SELECT v_reserva_id,
           v_total,
           v_pago_inicial,
           v_saldo,
           v_deposito,
           COALESCE(v_tasa, 0),
           v_estado,
           v_ya_confirmada;
END;
$$;

COMMENT ON FUNCTION public.confirmar_pago_propuesta(uuid, jsonb) IS
    'Confirma la propuesta SOLO después de cobrar: crea la reserva confirmada, sus lineas_reserva, los pagos completados de Stripe, marca la franja reservada, acepta la propuesta y genera la comisión pendiente (v3 §5.1–§5.2 y §6.2).';

-- =============================================================================
-- 2. RETIRAR LA ACEPTACIÓN SIN COBRO
-- =============================================================================
-- `aceptar_propuesta` creaba la reserva en `pendiente_pago` (y bloqueaba la
-- franja) antes de que el cliente pagara: si abandonaba la pantalla quedaba una
-- reserva sin pagar. La única vía de aceptación pasa a ser
-- `confirmar_pago_propuesta`, que exige los cargos de Stripe ya cobrados.
DROP FUNCTION IF EXISTS public.aceptar_propuesta(uuid);

-- =============================================================================
-- 3. PRIVILEGIOS: solo service_role (portal público server-side, §3.3)
-- =============================================================================
REVOKE ALL ON FUNCTION public.confirmar_pago_propuesta(uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.confirmar_pago_propuesta(uuid, jsonb) FROM anon;
REVOKE ALL ON FUNCTION public.confirmar_pago_propuesta(uuid, jsonb) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.confirmar_pago_propuesta(uuid, jsonb) TO service_role;

NOTIFY pgrst, 'reload schema';
