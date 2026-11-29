-- Migración 0005: Acuerdo piloto IMA Club ↔ Marc + motor transaccional de TBC
-- Versión: 2026-11-28
-- Referencias: v3 §5.1 (estados), §5.2 paso 3 (TBC), §5.3 (disponibilidad)
--             y §7 (acuerdos de agencia)
--
-- Contenido:
--   1. `config_armador` de Marc y `acuerdos_agencia` IMA Club ↔ Marc
--      (valores iniciales del piloto, editables desde BD/configuración)
--   2. `public.liberar_tbc_expirados()`: libera TBC caducados y avisa a la agencia
--   3. `public.reservar_tbc(...)`: bloqueo TBC transaccional (barco + fecha + franja)
--   4. `public.liberar_tbc(...)`: liberación manual del TBC de la propia agencia
--   5. `public.barcos_disponibles(...)`: flota autorizada y libre para una franja
--
-- Regla §8 de CONTEXT.md: ningún porcentaje ni minuto va fijo en el código.
-- `pct_comision` vive en `acuerdos_agencia` y `minutos_tbc` en `config_armador`;
-- las funciones solo leen esos valores (y fallan si no existen).

-- =============================================================================
-- 1. CONFIGURACIÓN DEL PILOTO (EDITABLE EN BD)
-- =============================================================================
-- `pct_deposito` y `minutos_tbc` son valores de arranque del piloto: se cambian
-- con un UPDATE sobre `config_armador`, sin desplegar código.
INSERT INTO public.config_armador (empresa_id, pct_deposito, minutos_tbc)
SELECT e.id, 30.00, 60
FROM public.empresas e
WHERE e.nombre = 'Marc'
  AND 'armador' = ANY (e.tipos)
  AND NOT EXISTS (
      SELECT 1 FROM public.config_armador c WHERE c.empresa_id = e.id
  );

COMMENT ON TABLE public.config_armador IS
    'Configuración por armador (v3 §4 #10). `pct_deposito` y `minutos_tbc` son editables desde BD/configuración; ninguna función los lleva fijos en el código.';

-- Acuerdo comercial IMA Club (agencia) ↔ Marc (armador).
-- `pct_comision`, `base_comisionable` y `conceptos_excluidos` son decisiones de
-- negocio editables (v3 §7). El 20 % / `solo_barco` es el punto de partida del piloto.
INSERT INTO public.acuerdos_agencia (
    armador_id, agencia_id, flota_completa, barcos, pct_comision, base_comisionable, conceptos_excluidos
)
SELECT arm.id, ag.id, true, NULL, 20.00, 'solo_barco', ARRAY['combustible', 'extras']::text[]
FROM public.empresas arm
JOIN public.empresas ag
  ON ag.nombre = 'IMA Club' AND 'agencia' = ANY (ag.tipos)
WHERE arm.nombre = 'Marc'
  AND 'armador' = ANY (arm.tipos)
  AND NOT EXISTS (
      SELECT 1 FROM public.acuerdos_agencia a
      WHERE a.armador_id = arm.id AND a.agencia_id = ag.id
  );

COMMENT ON COLUMN public.acuerdos_agencia.pct_comision IS
    'Comisión armador→agencia (v3 §7). Editable por acuerdo; ninguna función la lleva fija.';
COMMENT ON COLUMN public.acuerdos_agencia.base_comisionable IS
    'Base de cálculo de la comisión: solo_barco | barco_capitan_combustible_iva (v3 §7).';
-- =============================================================================
-- 2. LIBERACIÓN DE TBC CADUCADOS (cron / antes de consultar disponibilidad)
-- =============================================================================
-- Devuelve cuántas franjas se liberaron. Los avisos van a todos los usuarios
-- activos de la agencia que tenía el TBC (v3 §5.2 paso 3: "se libera sola y se
-- avisa a la agencia").
CREATE OR REPLACE FUNCTION public.liberar_tbc_expirados()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_liberados integer := 0;
    r record;
BEGIN
    FOR r IN
        SELECT d.id,
               d.fecha,
               d.clave_franja,
               d.agencia_reservada_id,
               b.nombre AS barco_nombre
        FROM public.disponibilidad d
        JOIN public.barcos b ON b.id = d.barco_id
        WHERE d.estado = 'tbc'
          AND d.expires_at IS NOT NULL
          AND d.expires_at <= now()
        FOR UPDATE OF d SKIP LOCKED
    LOOP
        UPDATE public.disponibilidad
        SET estado = 'disponible',
            expires_at = NULL,
            agencia_reservada_id = NULL
        WHERE id = r.id;

        IF r.agencia_reservada_id IS NOT NULL THEN
            INSERT INTO public.notificaciones (usuario_id, type, content)
            SELECT m.usuario_id,
                   'tbc_expirado',
                   format(
                       'El TBC del barco %s (%s, %s) ha expirado y la franja vuelve a estar disponible.',
                       r.barco_nombre,
                       to_char(r.fecha, 'DD/MM/YYYY'),
                       r.clave_franja
                   )
            FROM public.membresias m
            WHERE m.empresa_id = r.agencia_reservada_id
              AND m.activo = true;
        END IF;

        v_liberados := v_liberados + 1;
    END LOOP;

    RETURN v_liberados;
END;
$$;

COMMENT ON FUNCTION public.liberar_tbc_expirados() IS
    'Libera las franjas TBC caducadas y notifica a la agencia (v3 §5.2 paso 3). Invocable por cron o antes de consultar disponibilidad.';

-- =============================================================================
-- 3. LIBERACIÓN MANUAL DEL TBC PROPIO
-- =============================================================================
-- La agencia puede soltar su TBC sin esperar a que caduque. El armador también
-- puede liberar los de su flota y el admin de plataforma cualquiera.
CREATE OR REPLACE FUNCTION public.liberar_tbc(
    p_barco_id uuid,
    p_fecha date,
    p_clave_franja text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_agencia uuid := private.mi_empresa_principal();
    v_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    SELECT d.id
    INTO v_id
    FROM public.disponibilidad d
    WHERE d.barco_id = p_barco_id
      AND d.fecha = p_fecha
      AND d.clave_franja = p_clave_franja
      AND d.estado = 'tbc'
      AND (
          private.es_admin_plataforma()
          OR (v_agencia IS NOT NULL AND d.agencia_reservada_id = v_agencia)
          OR private.es_miembro((SELECT b.empresa_id FROM public.barcos b WHERE b.id = d.barco_id))
      )
    FOR UPDATE;

    IF v_id IS NULL THEN
        RETURN false;
    END IF;

    UPDATE public.disponibilidad
    SET estado = 'disponible',
        expires_at = NULL,
        agencia_reservada_id = NULL
    WHERE id = v_id;

    RETURN true;
END;
$$;

COMMENT ON FUNCTION public.liberar_tbc(uuid, date, text) IS
    'Libera el TBC de una franja (propia agencia, armador del barco o admin).';

-- =============================================================================
-- 4. RESERVA TRANSACCIONAL DE TBC (v3 §5.3)
-- =============================================================================
-- Reglas aplicadas:
--   * fechas pasadas bloqueadas (día natural en Europe/Madrid);
--   * serialización por barco+fecha con `pg_advisory_xact_lock` (evita carreras);
--   * se liberan antes los TBC caducados;
--   * solape real por horas de `franjas_horarias` (Full Day ⇄ Morning/Afternoon);
--   * `UNIQUE (barco_id, fecha, clave_franja)` como última barrera;
--   * expiración calculada con `config_armador.minutos_tbc` del armador.
CREATE OR REPLACE FUNCTION public.reservar_tbc(
    p_barco_id uuid,
    p_fecha date,
    p_clave_franja text,
    p_agencia_id uuid DEFAULT NULL
)
RETURNS TABLE (
    disponibilidad_id uuid,
    expira_el timestamptz,
    minutos_tbc integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_hoy date := (now() AT TIME ZONE 'Europe/Madrid')::date;
    v_agencia uuid := COALESCE(p_agencia_id, private.mi_empresa_principal());
    v_armador uuid;
    v_minutos integer;
    v_franja_id uuid;
    v_inicio time;
    v_fin time;
    v_conflicto record;
    v_id uuid;
    v_expira timestamptz;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_barco_id IS NULL OR p_fecha IS NULL
       OR p_clave_franja IS NULL OR length(btrim(p_clave_franja)) = 0 THEN
        RAISE EXCEPTION 'Barco, fecha y franja son obligatorios' USING ERRCODE = '22023';
    END IF;

    IF v_agencia IS NULL THEN
        RAISE EXCEPTION 'El usuario no tiene una empresa activa' USING ERRCODE = '42501';
    END IF;

    -- 5.3: las fechas pasadas quedan bloqueadas.
    IF p_fecha < v_hoy THEN
        RAISE EXCEPTION 'No se puede bloquear una fecha pasada (%)', p_fecha USING ERRCODE = '22007';
    END IF;

    SELECT b.empresa_id INTO v_armador
    FROM public.barcos b
    WHERE b.id = p_barco_id;

    IF v_armador IS NULL THEN
        RAISE EXCEPTION 'El barco % no existe o no tiene armador', p_barco_id USING ERRCODE = 'P0002';
    END IF;

    IF NOT (
        private.es_admin_plataforma()
        OR private.es_miembro(v_armador)
        OR private.es_miembro(v_agencia)
    ) THEN
        RAISE EXCEPTION 'Sin permiso sobre el barco %', p_barco_id USING ERRCODE = '42501';
    END IF;

    -- La agencia solo puede bloquear barcos que su acuerdo le autoriza (v3 §7).
    IF NOT (private.es_admin_plataforma() OR private.es_miembro(v_armador)) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.acuerdos_agencia a
            WHERE a.armador_id = v_armador
              AND a.agencia_id = v_agencia
              AND (a.flota_completa OR p_barco_id = ANY (COALESCE(a.barcos, '{}'::uuid[])))
        ) THEN
            RAISE EXCEPTION 'La agencia no tiene acuerdo para el barco %', p_barco_id USING ERRCODE = '42501';
        END IF;
    END IF;

    -- Serializa todas las comprobaciones de este barco y fecha.
    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_barco_id::text || ':' || p_fecha::text, 0)
    );

    -- 5.2 paso 3: un TBC caducado se libera antes de evaluar disponibilidad.
    PERFORM public.liberar_tbc_expirados();

    SELECT f.id, f.hora_inicio, f.hora_fin
    INTO v_franja_id, v_inicio, v_fin
    FROM public.franjas_horarias f
    WHERE f.clave = p_clave_franja
    ORDER BY f.empresa_id NULLS FIRST
    LIMIT 1;

    IF v_inicio IS NULL THEN
        RAISE EXCEPTION 'La franja % no está configurada en franjas_horarias', p_clave_franja USING ERRCODE = 'P0002';
    END IF;

    -- Regla §8: los minutos se leen del armador, nunca del código.
    SELECT c.minutos_tbc INTO v_minutos
    FROM public.config_armador c
    WHERE c.empresa_id = v_armador;

    IF v_minutos IS NULL OR v_minutos <= 0 THEN
        RAISE EXCEPTION 'El armador del barco no tiene config_armador.minutos_tbc'
            USING ERRCODE = 'P0002';
    END IF;

    -- 5.3: doble reserva y solapes (Full Day bloquea Morning/Afternoon y viceversa).
    SELECT d.id, d.clave_franja, d.estado
    INTO v_conflicto
    FROM public.disponibilidad d
    WHERE d.barco_id = p_barco_id
      AND d.fecha = p_fecha
      AND d.estado <> 'disponible'
      AND (d.expires_at IS NULL OR d.expires_at > now())
      -- Renovar el propio TBC de la misma franja está permitido.
      AND NOT (
          d.estado = 'tbc'
          AND d.clave_franja = p_clave_franja
          AND d.agencia_reservada_id = v_agencia
      )
      AND (
          d.clave_franja = p_clave_franja
          OR EXISTS (
              SELECT 1
              FROM public.franjas_horarias f2
              WHERE f2.clave = d.clave_franja
                AND f2.hora_inicio < v_fin
                AND v_inicio < f2.hora_fin
          )
      )
    ORDER BY (d.clave_franja = p_clave_franja) DESC
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Franja no disponible: % está en estado %',
            v_conflicto.clave_franja, v_conflicto.estado
            USING ERRCODE = '23P01';
    END IF;

    v_expira := now() + make_interval(mins => v_minutos);

    INSERT INTO public.disponibilidad (
        barco_id, fecha, clave_franja, estado, expires_at, agencia_reservada_id, franja_id
    )
    VALUES (
        p_barco_id, p_fecha, p_clave_franja, 'tbc', v_expira, v_agencia, v_franja_id
    )
    ON CONFLICT (barco_id, fecha, clave_franja) DO UPDATE
    SET estado = 'tbc',
        expires_at = EXCLUDED.expires_at,
        agencia_reservada_id = EXCLUDED.agencia_reservada_id,
        franja_id = COALESCE(public.disponibilidad.franja_id, EXCLUDED.franja_id)
    WHERE public.disponibilidad.estado IN ('disponible', 'tbc')
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
        RAISE EXCEPTION 'La franja ya está reservada' USING ERRCODE = '23P01';
    END IF;

    RETURN QUERY SELECT v_id, v_expira, v_minutos;
END;
$$;

COMMENT ON FUNCTION public.reservar_tbc(uuid, date, text, uuid) IS
    'Bloquea una franja en TBC de forma transaccional (v3 §5.2-5.3). Expira según config_armador.minutos_tbc del armador.';

-- =============================================================================
-- 5. FLOTA DISPONIBLE PARA UNA AGENCIA (acuerdos_agencia + disponibilidad)
-- =============================================================================
-- Devuelve solo barcos autorizados por un acuerdo activo de la agencia y sin
-- conflicto de solape para la fecha/franja pedida. Ignora los TBC ya caducados
-- (aunque conviene ejecutar `liberar_tbc_expirados()` antes para persistirlo).
CREATE OR REPLACE FUNCTION public.barcos_disponibles(
    p_fecha date,
    p_clave_franja text,
    p_agencia_id uuid DEFAULT NULL
)
RETURNS TABLE (
    barco_id uuid,
    nombre text,
    capacidad integer,
    precio_base numeric,
    empresa_id uuid,
    empresa_nombre text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    WITH params AS (
        SELECT COALESCE(p_agencia_id, private.mi_empresa_principal()) AS agencia_id,
               (now() AT TIME ZONE 'Europe/Madrid')::date AS hoy,
               f.hora_inicio,
               f.hora_fin
        FROM public.franjas_horarias f
        WHERE f.clave = p_clave_franja
        ORDER BY f.empresa_id NULLS FIRST
        LIMIT 1
    )
    SELECT b.id,
           b.nombre,
           b.capacidad,
           b.precio_base,
           b.empresa_id,
           e.nombre
    FROM public.barcos b
    JOIN public.empresas e ON e.id = b.empresa_id
    JOIN public.acuerdos_agencia a ON a.armador_id = b.empresa_id
    CROSS JOIN params p
    WHERE p.agencia_id IS NOT NULL
      AND (private.es_admin_plataforma() OR private.es_miembro(p.agencia_id))
      AND a.agencia_id = p.agencia_id
      AND (a.flota_completa OR b.id = ANY (COALESCE(a.barcos, '{}'::uuid[])))
      AND b.activo IS NOT FALSE
      AND p_fecha >= p.hoy
      AND NOT EXISTS (
          SELECT 1
          FROM public.disponibilidad d
          JOIN public.franjas_horarias f2 ON f2.clave = d.clave_franja
          WHERE d.barco_id = b.id
            AND d.fecha = p_fecha
            AND d.estado <> 'disponible'
            AND (d.expires_at IS NULL OR d.expires_at > now())
            AND f2.hora_inicio < p.hora_fin
            AND p.hora_inicio < f2.hora_fin
      )
    ORDER BY e.nombre, b.nombre;
$$;

COMMENT ON FUNCTION public.barcos_disponibles(date, text, uuid) IS
    'Flota autorizada por acuerdos_agencia y libre para fecha+franja (v3 §5.2 paso 2 y §5.3).';

-- =============================================================================
-- 6. PRIVILEGIOS: solo usuarios autenticados, nunca anon/PUBLIC
-- =============================================================================
REVOKE ALL ON FUNCTION public.liberar_tbc_expirados() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.liberar_tbc_expirados() FROM anon;
GRANT EXECUTE ON FUNCTION public.liberar_tbc_expirados() TO authenticated;

REVOKE ALL ON FUNCTION public.liberar_tbc(uuid, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.liberar_tbc(uuid, date, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.liberar_tbc(uuid, date, text) TO authenticated;

REVOKE ALL ON FUNCTION public.reservar_tbc(uuid, date, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.reservar_tbc(uuid, date, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.reservar_tbc(uuid, date, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.barcos_disponibles(date, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.barcos_disponibles(date, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.barcos_disponibles(date, text, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
