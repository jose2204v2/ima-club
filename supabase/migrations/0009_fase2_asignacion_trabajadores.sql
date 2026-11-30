-- Migración 0009: Fase 2 — Asignación de trabajadores sin solapes + operación diaria
-- Versión: 2026-11-29
-- Referencias: v3 §3.2 (trabajadores, solapes multiempresa, documentación y días
--             libres), v3 §5.1 (estado EN CURSO), v3 §5.2 paso 7 (día del charter),
--             v3 §5.3 (solapes por franja) y v3 §10 (operación, propinas).
--
-- Contenido:
--   1. Enum `reservation_status`: nuevo valor `en_curso` (v3 §5.1)
--   2. Índices de apoyo (asignaciones, documentación, días libres)
--   3. `public.asignar_trabajador(...)`: validación + control de solapes multiempresa
--   4. `public.operacion_salidas(...)`: vista diaria sin fugar precios ni clientes
--   5. `public.saldo_pendiente_reserva(...)`: único importe visible por un trabajador
--   6. `public.cobrar_saldo_manual(...)`: cobro del saldo en efectivo/TPV sin abrir
--      la tabla `pagos` al capitán (v3 §3.2: nunca ve pagos ni comisiones)
--   7. Privilegios: solo `authenticated`
--
-- Regla §8 de CONTEXT.md: ningún importe ni porcentaje va fijo en el código.

-- =============================================================================
-- 1. ESTADO `en_curso` (v3 §5.1: CONFIRMADA → EN CURSO → COMPLETADA)
-- =============================================================================
-- Se añade el valor al enum. No se usa en esta misma migración: PostgreSQL no
-- permite utilizar un valor de enum en la transacción que lo crea.
ALTER TYPE public.reservation_status ADD VALUE IF NOT EXISTS 'en_curso';

-- =============================================================================
-- 2. ÍNDICES DE APOYO
-- =============================================================================
-- Una persona no puede estar dos veces en la misma reserva (idempotencia del RPC).
CREATE UNIQUE INDEX IF NOT EXISTS asignaciones_reserva_usuario_key
    ON public.asignaciones (reserva_id, usuario_id);

CREATE INDEX IF NOT EXISTS asignaciones_usuario_id_idx
    ON public.asignaciones (usuario_id);

CREATE INDEX IF NOT EXISTS documentos_trabajador_usuario_id_idx
    ON public.documentos_trabajador (usuario_id, caduca_el);

CREATE INDEX IF NOT EXISTS dias_libres_usuario_rango_idx
    ON public.dias_libres (usuario_id, fecha_desde, fecha_hasta);

-- =============================================================================
-- 3. ASIGNACIÓN DE TRABAJADORES (v3 §3.2 y §10)
-- =============================================================================
-- Reglas aplicadas:
--   * el llamante debe ser miembro de la empresa del barco o de la agencia de la
--     propuesta (o admin de plataforma);
--   * el trabajador debe tener `membresias.activo = true` en una de las empresas
--     implicadas en la reserva;
--   * se rechaza si tiene documentación caducada (`caduca_el < current_date`);
--   * se rechaza si la fecha cae en sus `dias_libres`;
--   * **solapes multiempresa**: se rechaza si ya tiene otra `asignaciones` ese día
--     cuya franja horaria se cruce, aunque pertenezca a otra empresa;
--   * si el puesto es de capitán se refleja en `reservas.assigned_captain_id`
--     (la política RLS ya lo usa para la vista del capitán);
--   * la notificación al trabajador la crea la propia función: la política de
--     `notificaciones` solo permite insertar para uno mismo.
CREATE OR REPLACE FUNCTION public.asignar_trabajador(
    p_reserva_id uuid,
    p_usuario_id uuid,
    p_puesto text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_fecha date;
    v_clave text;
    v_barco_id uuid;
    v_armador uuid;
    v_agencia uuid;
    v_estado public.reservation_status;
    v_barco_nombre text;
    v_puesto text := btrim(COALESCE(p_puesto, ''));
    v_inicio time;
    v_fin time;
    v_doc record;
    v_conflicto record;
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_reserva_id IS NULL OR p_usuario_id IS NULL THEN
        RAISE EXCEPTION 'La reserva y el trabajador son obligatorios' USING ERRCODE = '22023';
    END IF;

    IF v_puesto = '' THEN
        RAISE EXCEPTION 'El puesto es obligatorio' USING ERRCODE = '22023';
    END IF;

    SELECT r.fecha,
           r.clave_franja,
           r.barco_id,
           r.status,
           b.nombre,
           b.empresa_id,
           p.agencia_id
    INTO v_fecha, v_clave, v_barco_id, v_estado, v_barco_nombre, v_armador, v_agencia
    FROM public.reservas r
    LEFT JOIN public.barcos b ON b.id = r.barco_id
    LEFT JOIN public.propuestas p ON p.id = r.proposal_id
    WHERE r.id = p_reserva_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La reserva % no existe', p_reserva_id USING ERRCODE = 'P0002';
    END IF;

    IF v_estado = 'cancelada' THEN
        RAISE EXCEPTION 'La reserva % está cancelada', p_reserva_id USING ERRCODE = '23514';
    END IF;

    -- Permiso del llamante sobre la reserva (empresa del barco o agencia).
    IF NOT (
        private.es_admin_plataforma()
        OR private.es_miembro(v_armador)
        OR private.es_miembro(v_agencia)
    ) THEN
        RAISE EXCEPTION 'Sin permiso para asignar trabajadores a la reserva %', p_reserva_id
            USING ERRCODE = '42501';
    END IF;

    -- v3 §3.2: el trabajador pertenece (membresía activa) a una empresa de la reserva.
    IF NOT EXISTS (
        SELECT 1
        FROM public.membresias m
        WHERE m.usuario_id = p_usuario_id
          AND m.activo = true
          AND m.empresa_id IN (v_armador, v_agencia)
    ) THEN
        RAISE EXCEPTION 'El trabajador no tiene membresía activa en la empresa de la reserva'
            USING ERRCODE = '42501';
    END IF;

    -- v3 §3.2: documentación caducada bloquea la asignación.
    SELECT d.tipo, d.caduca_el
    INTO v_doc
    FROM public.documentos_trabajador d
    WHERE d.usuario_id = p_usuario_id
      AND d.caduca_el IS NOT NULL
      AND d.caduca_el < current_date
    ORDER BY d.caduca_el
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'El trabajador tiene documentación caducada (% caducó el %)',
            v_doc.tipo, to_char(v_doc.caduca_el, 'DD/MM/YYYY')
            USING ERRCODE = '23514';
    END IF;

    -- v3 §3.2: los días libres los marca la empresa y bloquean la asignación.
    IF EXISTS (
        SELECT 1
        FROM public.dias_libres dl
        WHERE dl.usuario_id = p_usuario_id
          AND v_fecha BETWEEN dl.fecha_desde AND dl.fecha_hasta
    ) THEN
        RAISE EXCEPTION 'El trabajador está de día libre el %',
            to_char(v_fecha, 'DD/MM/YYYY')
            USING ERRCODE = '23514';
    END IF;

    -- Horas reales de la franja de la reserva (full day ⇄ morning/afternoon).
    SELECT f.hora_inicio, f.hora_fin
    INTO v_inicio, v_fin
    FROM public.franjas_horarias f
    WHERE f.clave = v_clave
    ORDER BY f.empresa_id NULLS FIRST
    LIMIT 1;

    IF v_inicio IS NULL THEN
        RAISE EXCEPTION 'La franja % no está configurada en franjas_horarias', v_clave
            USING ERRCODE = 'P0002';
    END IF;

    -- Serializa las asignaciones del trabajador en esa fecha (concurrencia).
    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_usuario_id::text || ':' || v_fecha::text, 0)
    );

    -- v3 §3.2: solapes entre empresas distintas.
    SELECT r2.id, r2.clave_franja, r2.barco_id, f2.hora_inicio, f2.hora_fin
    INTO v_conflicto
    FROM public.asignaciones a
    JOIN public.reservas r2 ON r2.id = a.reserva_id
    JOIN LATERAL (
        SELECT f3.hora_inicio, f3.hora_fin
        FROM public.franjas_horarias f3
        WHERE f3.clave = r2.clave_franja
        ORDER BY f3.empresa_id NULLS FIRST
        LIMIT 1
    ) f2 ON true
    WHERE a.usuario_id = p_usuario_id
      AND a.reserva_id <> p_reserva_id
      AND r2.fecha = v_fecha
      AND r2.status <> 'cancelada'
      AND f2.hora_inicio < v_fin
      AND v_inicio < f2.hora_fin
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'El trabajador ya tiene otra salida solapada el % (reserva %)',
            to_char(v_fecha, 'DD/MM/YYYY'), v_conflicto.id
            USING ERRCODE = '23P01';
    END IF;

    INSERT INTO public.asignaciones (reserva_id, usuario_id, puesto)
    VALUES (p_reserva_id, p_usuario_id, v_puesto)
    ON CONFLICT (reserva_id, usuario_id) DO UPDATE
        SET puesto = EXCLUDED.puesto,
            updated_at = now()
    RETURNING id INTO v_id;

    -- El capitán de la salida queda también en `reservas.assigned_captain_id`.
    IF lower(v_puesto) IN ('capitán', 'capitan') THEN
        UPDATE public.reservas
        SET assigned_captain_id = p_usuario_id
        WHERE id = p_reserva_id;
    END IF;

    -- Aviso al trabajador (la RLS de `notificaciones` no permite insertar por otros).
    INSERT INTO public.notificaciones (usuario_id, type, content)
    VALUES (
        p_usuario_id,
        'asignacion_salida',
        format(
            'Nueva salida asignada como %s: %s el %s (%s).',
            v_puesto,
            COALESCE(v_barco_nombre, 'Barco'),
            to_char(v_fecha, 'DD/MM/YYYY'),
            v_clave
        )
    );

    RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.asignar_trabajador(uuid, uuid, text) IS
    'Asigna un trabajador a una reserva validando membresía activa, documentación, días libres y solapes multiempresa (v3 §3.2 y §10).';

-- =============================================================================
-- 4. VISTA DIARIA DE OPERACIÓN (v3 §10)
-- =============================================================================
-- Devuelve las salidas de una fecha con los datos que necesita el equipo:
-- barco, franja, titular, pasajeros, extras, capitán/tripulación y pendiente de
-- cobro. No expone precios, comisiones ni márgenes (v3 §3.2): el único importe
-- es el pendiente de cobro, el único que puede ver un trabajador.
--
-- Se resuelve con SECURITY DEFINER porque:
--   * el armador necesita el titular de una reserva de agencia (§3.3), aunque el
--     CRM de clientes está aislado por `agencia_propietaria_id`;
--   * el capitán no puede leer `lineas_reserva` ni `pagos` (RLS estricta), pero
--     sí debe ver los extras y el pendiente de su salida.
-- El control de acceso es `private.reserva_accesible()` (empresa del barco,
-- agencia de la propuesta o trabajador asignado).
--
-- `p_fecha` nulo = hoy en Europe/Madrid.
-- `p_solo_asignadas = true` = solo las salidas del usuario autenticado (vista capitán).
CREATE OR REPLACE FUNCTION public.operacion_salidas(
    p_fecha date DEFAULT NULL,
    p_solo_asignadas boolean DEFAULT false
)
RETURNS TABLE (
    reserva_id uuid,
    fecha date,
    clave_franja text,
    hora_inicio time,
    hora_fin time,
    barco_nombre text,
    barco_empresa text,
    titular text,
    pasajeros integer,
    extras text,
    estado text,
    capitan text,
    tripulacion text,
    pendiente_cobro numeric
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH dia AS (
        SELECT COALESCE(p_fecha, (now() AT TIME ZONE 'Europe/Madrid')::date) AS fecha
    ),
    franjas AS (
        SELECT DISTINCT ON (f.clave) f.clave, f.hora_inicio, f.hora_fin
        FROM public.franjas_horarias f
        ORDER BY f.clave, f.empresa_id NULLS FIRST
    )
    SELECT r.id,
           r.fecha,
           r.clave_franja,
           fr.hora_inicio,
           fr.hora_fin,
           b.nombre,
           e.nombre,
           NULLIF(btrim(concat_ws(' ', c.nombre, c.apellidos)), ''),
           (SELECT count(*)::integer
              FROM public.pasajeros ps
             WHERE ps.reserva_id = r.id),
           (SELECT string_agg(COALESCE(x.name, 'Extra'), ', ' ORDER BY x.name)
              FROM public.lineas_reserva l
              JOIN public.extras x ON x.id = l.referencia_id
             WHERE l.reserva_id = r.id
               AND l.tipo = 'extra'),
           r.status::text,
           (SELECT string_agg(
                       NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''),
                       ', ' ORDER BY a.created_at)
              FROM public.asignaciones a
              JOIN public.usuarios u ON u.id = a.usuario_id
             WHERE a.reserva_id = r.id
               AND lower(COALESCE(a.puesto, '')) IN ('capitán', 'capitan')),
           (SELECT string_agg(
                       NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '')
                           || ' (' || COALESCE(NULLIF(a.puesto, ''), 'equipo') || ')',
                       ', ' ORDER BY a.created_at)
              FROM public.asignaciones a
              JOIN public.usuarios u ON u.id = a.usuario_id
             WHERE a.reserva_id = r.id
               AND lower(COALESCE(a.puesto, '')) NOT IN ('capitán', 'capitan')),
           r.total_price - COALESCE((
               SELECT sum(g.amount)
               FROM public.pagos g
               WHERE g.reserva_id = r.id
                 AND g.status = 'completado'
           ), 0)
    FROM public.reservas r
    CROSS JOIN dia
    LEFT JOIN public.barcos b ON b.id = r.barco_id
    LEFT JOIN public.empresas e ON e.id = b.empresa_id
    LEFT JOIN public.clientes c ON c.id = r.cliente_id
    LEFT JOIN franjas fr ON fr.clave = r.clave_franja
    WHERE r.fecha = dia.fecha
      AND r.status <> 'cancelada'
      AND private.reserva_accesible(r.id)
      AND (NOT p_solo_asignadas OR private.reserva_asignada(r.id))
    ORDER BY fr.hora_inicio NULLS LAST, b.nombre;
$$;

COMMENT ON FUNCTION public.operacion_salidas(date, boolean) IS
    'Salidas de una fecha para la vista diaria y la vista capitán (v3 §10). Sin precios ni comisiones: solo el pendiente de cobro (v3 §3.2).';

-- =============================================================================
-- 5. SALDO PENDIENTE DE LA SALIDA (único importe visible por un trabajador)
-- =============================================================================
-- v3 §3.2: "lo único que ve un trabajador es el importe pendiente de cobrar en la
-- salida". Se calcula como `total_price` menos los pagos completados y devuelve
-- solo ese número (nunca el total, la comisión ni el margen).
CREATE OR REPLACE FUNCTION public.saldo_pendiente_reserva(p_reserva_id uuid)
RETURNS numeric
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_total numeric;
    v_pagado numeric;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF NOT private.reserva_accesible(p_reserva_id) THEN
        RAISE EXCEPTION 'Sin permiso sobre la reserva %', p_reserva_id USING ERRCODE = '42501';
    END IF;

    SELECT r.total_price
    INTO v_total
    FROM public.reservas r
    WHERE r.id = p_reserva_id;

    IF v_total IS NULL THEN
        RAISE EXCEPTION 'La reserva % no existe', p_reserva_id USING ERRCODE = 'P0002';
    END IF;

    SELECT COALESCE(sum(g.amount), 0)
    INTO v_pagado
    FROM public.pagos g
    WHERE g.reserva_id = p_reserva_id
      AND g.status = 'completado';

    RETURN round(v_total - v_pagado, 2);
END;
$$;

COMMENT ON FUNCTION public.saldo_pendiente_reserva(uuid) IS
    'Importe pendiente de cobro de una salida (v3 §3.2 y §10). Único dato económico visible por un trabajador.';

-- =============================================================================
-- 6. COBRO MANUAL DEL SALDO (v3 §5.2 paso 7 y §10)
-- =============================================================================
-- Registra el pago del saldo (`pagos.type = 'saldo'`) en efectivo o TPV y deja la
-- reserva en `completada`. Se hace con SECURITY DEFINER para no abrir `pagos` al
-- capitán: la RLS solo deja leer pagos al lado empresa (v3 §3.2).
CREATE OR REPLACE FUNCTION public.cobrar_saldo_manual(
    p_reserva_id uuid,
    p_metodo text
)
RETURNS TABLE (pago_id uuid, importe numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_metodo text := lower(btrim(COALESCE(p_metodo, '')));
    v_metodo_enum public.payment_method;
    v_estado public.reservation_status;
    v_pendiente numeric;
    v_pago uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_reserva_id IS NULL THEN
        RAISE EXCEPTION 'La reserva es obligatoria' USING ERRCODE = '22023';
    END IF;

    IF NOT (
        private.reserva_visible_empresa(p_reserva_id)
        OR private.reserva_asignada(p_reserva_id)
    ) THEN
        RAISE EXCEPTION 'Sin permiso sobre la reserva %', p_reserva_id USING ERRCODE = '42501';
    END IF;

    -- 'tpv' se guarda como `tarjeta_manual` (enum payment_method, v3 §4 #20).
    v_metodo_enum := CASE v_metodo
        WHEN 'efectivo' THEN 'efectivo'::public.payment_method
        WHEN 'tpv' THEN 'tarjeta_manual'::public.payment_method
        ELSE NULL
    END;

    IF v_metodo_enum IS NULL THEN
        RAISE EXCEPTION 'Método de cobro no admitido (%): usa efectivo o tpv', p_metodo
            USING ERRCODE = '22023';
    END IF;

    -- Bloquea la reserva para que dos cobros simultáneos no dupliquen el saldo.
    SELECT r.status
    INTO v_estado
    FROM public.reservas r
    WHERE r.id = p_reserva_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La reserva % no existe', p_reserva_id USING ERRCODE = 'P0002';
    END IF;

    IF v_estado = 'cancelada' THEN
        RAISE EXCEPTION 'La reserva % está cancelada', p_reserva_id USING ERRCODE = '23514';
    END IF;

    IF v_estado = 'pendiente_pago' THEN
        RAISE EXCEPTION 'La reserva % aún no tiene el depósito pagado', p_reserva_id
            USING ERRCODE = '23514';
    END IF;

    v_pendiente := public.saldo_pendiente_reserva(p_reserva_id);

    IF v_pendiente IS NULL OR v_pendiente <= 0 THEN
        RAISE EXCEPTION 'La reserva % no tiene saldo pendiente', p_reserva_id
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.pagos (reserva_id, type, method, amount, status)
    VALUES (p_reserva_id, 'saldo', v_metodo_enum, v_pendiente, 'completado')
    RETURNING id INTO v_pago;

    UPDATE public.reservas
    SET status = 'completada'
    WHERE id = p_reserva_id;

    RETURN QUERY SELECT v_pago, v_pendiente;
END;
$$;

COMMENT ON FUNCTION public.cobrar_saldo_manual(uuid, text) IS
    'Cobra el saldo pendiente en efectivo o TPV, lo registra en `pagos` y deja la reserva completada (v3 §5.2 paso 7 y §10).';

-- =============================================================================
-- 7. PRIVILEGIOS: solo usuarios autenticados, nunca anon/PUBLIC
-- =============================================================================
REVOKE ALL ON FUNCTION public.asignar_trabajador(uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.asignar_trabajador(uuid, uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.asignar_trabajador(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.operacion_salidas(date, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.operacion_salidas(date, boolean) FROM anon;
GRANT EXECUTE ON FUNCTION public.operacion_salidas(date, boolean) TO authenticated;

REVOKE ALL ON FUNCTION public.saldo_pendiente_reserva(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.saldo_pendiente_reserva(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.saldo_pendiente_reserva(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.cobrar_saldo_manual(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.cobrar_saldo_manual(uuid, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.cobrar_saldo_manual(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
