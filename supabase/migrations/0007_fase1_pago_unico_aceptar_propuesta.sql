-- Migración 0007: Página de pago única — desglose y aceptación de propuesta
-- Versión: 2026-11-28
-- Referencias: v3 §5.2 pasos 2–4 y §6.2–§6.3 (página de pago única y fórmulas)
--
-- Contenido:
--   1. `private.lineas_propuesta(id)`: desglose con las fórmulas de v3 §6.3
--      (preview antes de aceptar; líneas guardadas si ya hay reserva).
--   2. `public.desglose_propuesta(id)`: lectura del desglose para el portal.
--   3. `public.aceptar_propuesta(id)`: crea reserva + `lineas_reserva`, valida el
--      TBC vigente y pasa la franja a `reservado` (todo en una transacción).
--
-- Regla §8: la tasa sale de `config_plataforma.tasa_reserva` y el depósito de
-- `config_armador.pct_deposito`. Nada de importes fijos en código.

-- =============================================================================
-- 1. DESGLOSE DE UNA PROPUESTA (privado)
-- =============================================================================
-- Fórmulas v3 §6.3:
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
    v_tasa numeric;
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

    SELECT cp.tasa_reserva INTO v_tasa
    FROM public.config_plataforma cp
    WHERE cp.id = 1;

    IF v_tasa IS NULL THEN
        RAISE EXCEPTION 'config_plataforma.tasa_reserva no configurada' USING ERRCODE = 'P0002';
    END IF;

    v_precio := COALESCE(NULLIF(p.base_price, 0), p.total_price, 0);
    v_extras := GREATEST(COALESCE(p.extras_price, 0), 0);
    v_tarifa := GREATEST(
        COALESCE(p.total_price, 0) - v_precio - v_extras + COALESCE(p.discount, 0),
        0
    );
    v_deposito := ROUND(v_precio * v_pct / 100.0, 2);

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

    -- Línea 4: tasa de plataforma (siempre; cobrador NULL = plataforma).
    RETURN QUERY
    SELECT 'tasa_plataforma'::text,
           NULL::uuid,
           NULL::uuid,
           'Boating Ibiza'::text,
           'Tasa de plataforma'::text,
           v_tasa,
           NULL::numeric;
END;
$$;

COMMENT ON FUNCTION private.lineas_propuesta(uuid) IS
    'Desglose de una propuesta según v3 §6.3: depósito del barco, tarifa de agencia, extras y tasa de plataforma.';

-- =============================================================================
-- 2. DESGLOSE PÚBLICO (solo lectura, para el portal)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.desglose_propuesta(p_propuesta_id uuid)
RETURNS TABLE (
    tipo text,
    referencia_id uuid,
    empresa_cobradora_id uuid,
    empresa_nombre text,
    concepto text,
    importe numeric,
    pct_deposito numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT * FROM private.lineas_propuesta(p_propuesta_id);
$$;

COMMENT ON FUNCTION public.desglose_propuesta(uuid) IS
    'Desglose de la página de pago única (v3 §6.2): líneas con su destinatario y fórmula §6.3.';

-- =============================================================================
-- 3. ACEPTACIÓN DE PROPUESTA (reserva + líneas, atómico)
-- =============================================================================
CREATE OR REPLACE FUNCTION public.aceptar_propuesta(p_propuesta_id uuid)
RETURNS TABLE (
    reserva_id uuid,
    total numeric,
    pago_inicial numeric,
    saldo_barco numeric,
    deposito_barco numeric,
    tasa_plataforma numeric,
    estado text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    p record;
    v_reserva_id uuid;
    v_dispo_id uuid;
    v_dispo_estado text;
    v_dispo_expira timestamptz;
    v_pct numeric;
    v_precio numeric;
    v_deposito numeric;
    v_pago_inicial numeric;
    v_saldo numeric;
    v_total numeric;
    v_tasa numeric;
    v_estado text;
BEGIN
    SELECT pr.id, pr.status, pr.barco_id, pr.fecha, pr.clave_franja, pr.cliente_id,
           pr.agencia_id, pr.base_price, pr.total_price, pr.extras_price, pr.discount,
           b.empresa_id AS armador_id, b.nombre AS barco_nombre
    INTO p
    FROM public.propuestas pr
    LEFT JOIN public.barcos b ON b.id = pr.barco_id
    WHERE pr.id = p_propuesta_id
    FOR UPDATE OF pr;

    IF p.id IS NULL THEN
        RAISE EXCEPTION 'Propuesta % no encontrada', p_propuesta_id USING ERRCODE = 'P0002';
    END IF;

    IF p.status IN ('rechazada', 'expirada') THEN
        RAISE EXCEPTION 'La propuesta está en estado % y no se puede aceptar', p.status USING ERRCODE = '22023';
    END IF;

    SELECT r.id INTO v_reserva_id
    FROM public.reservas r
    WHERE r.proposal_id = p_propuesta_id
    LIMIT 1;

    IF v_reserva_id IS NULL THEN
        IF p.status NOT IN ('borrador', 'enviada') THEN
            RAISE EXCEPTION 'La propuesta no se puede aceptar en estado %', p.status USING ERRCODE = '22023';
        END IF;

        IF p.armador_id IS NULL THEN
            RAISE EXCEPTION 'La propuesta no tiene barco con armador' USING ERRCODE = 'P0002';
        END IF;

        SELECT c.pct_deposito INTO v_pct
        FROM public.config_armador c
        WHERE c.empresa_id = p.armador_id;

        IF v_pct IS NULL THEN
            RAISE EXCEPTION 'El armador no tiene config_armador.pct_deposito' USING ERRCODE = 'P0002';
        END IF;

        -- TBC vigente de la franja (v3 §5.2 paso 3): se bloquea la fila.
        SELECT d.id, d.estado::text, d.expires_at
        INTO v_dispo_id, v_dispo_estado, v_dispo_expira
        FROM public.disponibilidad d
        WHERE d.barco_id = p.barco_id
          AND d.fecha = p.fecha
          AND d.clave_franja = p.clave_franja
        FOR UPDATE;

        IF v_dispo_id IS NULL
           OR v_dispo_estado NOT IN ('tbc', 'reservado')
           OR (v_dispo_estado = 'tbc' AND (v_dispo_expira IS NULL OR v_dispo_expira <= now())) THEN
            RAISE EXCEPTION 'El TBC de la franja no está vigente; pide una nueva propuesta' USING ERRCODE = '23P01';
        END IF;

        INSERT INTO public.reservas (
            proposal_id, cliente_id, barco_id, fecha, clave_franja, status, total_price
        )
        VALUES (
            p_propuesta_id, p.cliente_id, p.barco_id, p.fecha, p.clave_franja, 'pendiente_pago', 0
        )
        RETURNING id INTO v_reserva_id;

        INSERT INTO public.lineas_reserva (
            reserva_id, tipo, referencia_id, empresa_cobradora_id, importe, pct_deposito
        )
        SELECT v_reserva_id, l.tipo, l.referencia_id, l.empresa_cobradora_id, l.importe, l.pct_deposito
        FROM private.lineas_propuesta(p_propuesta_id) l;

        UPDATE public.propuestas SET status = 'aceptada' WHERE id = p_propuesta_id;
        UPDATE public.disponibilidad
        SET estado = 'reservado', expires_at = NULL
        WHERE id = v_dispo_id;

        IF p.agencia_id IS NOT NULL THEN
            INSERT INTO public.notificaciones (usuario_id, type, content)
            SELECT m.usuario_id,
                   'propuesta_aceptada',
                   format(
                       'El cliente ha aceptado la propuesta del barco %s (%s, %s). Reserva pendiente de pago.',
                       p.barco_nombre,
                       to_char(p.fecha, 'DD/MM/YYYY'),
                       p.clave_franja
                   )
            FROM public.membresias m
            WHERE m.empresa_id = p.agencia_id
              AND m.activo = true;
        END IF;
    ELSE
        UPDATE public.propuestas SET status = 'aceptada'
        WHERE id = p_propuesta_id AND status <> 'aceptada';
    END IF;

    -- Recalcular siempre desde las líneas guardadas (idempotente).
    SELECT COALESCE(SUM(l.importe), 0),
           COALESCE(SUM(l.importe) FILTER (WHERE l.tipo = 'barco'), 0)
    INTO v_pago_inicial, v_deposito
    FROM public.lineas_reserva l
    WHERE l.reserva_id = v_reserva_id;

    SELECT COALESCE(NULLIF(pr.base_price, 0), pr.total_price, 0)
    INTO v_precio
    FROM public.propuestas pr
    WHERE pr.id = p_propuesta_id;

    SELECT cp.tasa_reserva INTO v_tasa
    FROM public.config_plataforma cp
    WHERE cp.id = 1;

    v_saldo := ROUND(GREATEST(v_precio - v_deposito, 0), 2);
    v_total := v_pago_inicial + v_saldo;

    UPDATE public.reservas SET total_price = v_total WHERE id = v_reserva_id;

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
           v_estado;
END;
$$;

COMMENT ON FUNCTION public.aceptar_propuesta(uuid) IS
    'Acepta una propuesta: crea la reserva pendiente de pago y sus lineas_reserva con las fórmulas de v3 §6.3, validando el TBC vigente.';

-- =============================================================================
-- 4. PRIVILEGIOS: solo service_role (portal público server-side)
-- =============================================================================
-- §3.3: no se abre nada a `anon`; el portal llama a estas RPC desde el servidor
-- con la service role key, validando el id de la propuesta.
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM anon;
REVOKE ALL ON FUNCTION private.lineas_propuesta(uuid) FROM authenticated;

REVOKE ALL ON FUNCTION public.desglose_propuesta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.desglose_propuesta(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.desglose_propuesta(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.desglose_propuesta(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.aceptar_propuesta(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aceptar_propuesta(uuid) FROM anon;
REVOKE ALL ON FUNCTION public.aceptar_propuesta(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.aceptar_propuesta(uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
