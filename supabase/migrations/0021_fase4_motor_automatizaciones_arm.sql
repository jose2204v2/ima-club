-- =============================================================================
-- 0021_fase4_motor_automatizaciones_arm.sql — Fase 4 (Motor ARM)
--
-- Autonomous Relationship & Operations Management (ARM):
--   1. Tabla `public.automatizaciones_log` con índice único
--      `(tipo_evento, entidad_id)` → idempotencia absoluta: un recordatorio o
--      una alerta nunca se ejecutan dos veces para la misma entidad.
--   2. `public.arm_detectar_alertas_operativas()` detecta y notifica:
--      · reservas confirmadas que zarpan en < 48 h sin capitán asignado,
--      · documentación de trabajadores a 30 / 7 días o ya vencida,
--      · bloqueos TBC a menos de 15 minutos de expirar.
--   3. Job `pg_cron` cada 15 minutos (idempotente al reaplicar la migración).
--
-- Todo el motor vive en PostgreSQL (`SECURITY DEFINER`, `search_path = ''`)
-- para que un coordinador reciba la alerta sin abrir tablas ni políticas nuevas
-- (v3 §3.2, §3.3, §10 y §11).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Registro de automatizaciones ejecutadas (idempotencia)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.automatizaciones_log (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tipo_evento text NOT NULL,
    entidad_tipo text NOT NULL,
    entidad_id uuid NOT NULL,
    destinatario_email text,
    estado text NOT NULL DEFAULT 'ejecutado',
    detalle jsonb NOT NULL DEFAULT '{}'::jsonb,
    ejecutado_el timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT automatizaciones_log_estado_check
        CHECK (estado IN ('pendiente', 'ejecutado', 'error', 'omitido'))
);

-- Idempotencia absoluta: una fila por evento y entidad.
CREATE UNIQUE INDEX IF NOT EXISTS automatizaciones_log_evento_entidad_uidx
    ON public.automatizaciones_log (tipo_evento, entidad_id);

CREATE INDEX IF NOT EXISTS automatizaciones_log_ejecutado_idx
    ON public.automatizaciones_log (ejecutado_el DESC);

CREATE INDEX IF NOT EXISTS automatizaciones_log_entidad_idx
    ON public.automatizaciones_log (entidad_tipo, entidad_id);

ALTER TABLE public.automatizaciones_log ENABLE ROW LEVEL SECURITY;

-- RLS cerrado: la service role (cron y Server Actions) escribe sin políticas y
-- el panel admin puede leer los últimos eventos con su rol de plataforma.
REVOKE ALL ON public.automatizaciones_log FROM anon;
GRANT SELECT ON public.automatizaciones_log TO authenticated;

DROP POLICY IF EXISTS automatizaciones_log_admin_select ON public.automatizaciones_log;
CREATE POLICY automatizaciones_log_admin_select
    ON public.automatizaciones_log
    FOR SELECT
    TO authenticated
    USING (private.es_admin_plataforma());

COMMENT ON TABLE public.automatizaciones_log IS
    'Eventos ejecutados por el motor ARM. El índice único (tipo_evento, entidad_id) garantiza que no se repitan alertas ni recordatorios (v3 §11).';

-- -----------------------------------------------------------------------------
-- 2. Incidencias operativas: tipo, fuerza mayor y auditoría de actualización
--    Las columnas históricas en inglés (`description`, `reservation_id`) se
--    conservan para no romper la pantalla de reservas (ver CONTEXT §6.6).
-- -----------------------------------------------------------------------------
ALTER TABLE public.incidencias
    ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'otro',
    ADD COLUMN IF NOT EXISTS es_fuerza_mayor boolean NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.incidencias DROP CONSTRAINT IF EXISTS incidencias_tipo_check;
ALTER TABLE public.incidencias
    ADD CONSTRAINT incidencias_tipo_check
    CHECK (tipo IN ('meteorologia', 'averia', 'retraso_cliente', 'otro'));

ALTER TABLE public.incidencias ALTER COLUMN status SET DEFAULT 'abierta';

CREATE INDEX IF NOT EXISTS incidencias_reservation_created_idx
    ON public.incidencias (reservation_id, created_at DESC);

COMMENT ON COLUMN public.incidencias.tipo IS
    'Tipo de incidencia operativa: meteorologia, averia, retraso_cliente u otro.';
COMMENT ON COLUMN public.incidencias.es_fuerza_mayor IS
    'Marca la incidencia como causa de fuerza mayor (v3 §8 y §10).';

-- -----------------------------------------------------------------------------
-- 3. Helpers internos del motor (esquema `private`, no expuesto por PostgREST)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.arm_usuarios_empresa(
    p_empresa_id uuid,
    p_solo_coordinacion boolean DEFAULT true
)
RETURNS SETOF uuid
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_hay_coordinacion boolean;
BEGIN
    IF p_empresa_id IS NULL THEN
        RETURN;
    END IF;

    IF NOT p_solo_coordinacion THEN
        RETURN QUERY
            SELECT m.usuario_id
            FROM public.membresias m
            WHERE m.empresa_id = p_empresa_id
              AND m.activo = true;
        RETURN;
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.membresias m
        WHERE m.empresa_id = p_empresa_id
          AND m.activo = true
          AND (
              lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
              OR lower(COALESCE(m.puesto, '')) IN ('admin', 'armador')
          )
    ) INTO v_hay_coordinacion;

    IF v_hay_coordinacion THEN
        RETURN QUERY
            SELECT m.usuario_id
            FROM public.membresias m
            WHERE m.empresa_id = p_empresa_id
              AND m.activo = true
              AND (
                  lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
                  OR lower(COALESCE(m.puesto, '')) IN ('admin', 'armador')
              );
    ELSE
        -- Empresa sin coordinadores: la alerta va a todos sus miembros activos.
        RETURN QUERY
            SELECT m.usuario_id
            FROM public.membresias m
            WHERE m.empresa_id = p_empresa_id
              AND m.activo = true;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION private.arm_notificar_empresa(
    p_empresa_id uuid,
    p_tipo text,
    p_contenido text,
    p_solo_coordinacion boolean DEFAULT true
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_usuario_id uuid;
    v_total integer := 0;
BEGIN
    IF p_empresa_id IS NULL THEN
        RETURN 0;
    END IF;

    FOR v_usuario_id IN
        SELECT * FROM private.arm_usuarios_empresa(p_empresa_id, p_solo_coordinacion)
    LOOP
        INSERT INTO public.notificaciones (usuario_id, type, content, is_read)
        VALUES (v_usuario_id, p_tipo, p_contenido, false);
        v_total := v_total + 1;
    END LOOP;

    RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION private.arm_usuarios_empresa(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.arm_notificar_empresa(uuid, text, text, boolean) FROM PUBLIC;

-- -----------------------------------------------------------------------------
-- 4. Motor ARM: detección de alertas operativas
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.arm_detectar_alertas_operativas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_total integer := 0;
    v_log_id uuid;
    v_reserva record;
    v_doc record;
    v_tbc record;
    v_tipo_evento text;
    v_contenido text;
    v_destinatarios integer;
    v_trabajador text;
BEGIN
    -- -------------------------------------------------------------------------
    -- A) Reservas confirmadas que zarpan en <= 48 h y siguen sin capitán.
    -- -------------------------------------------------------------------------
    FOR v_reserva IN
        SELECT r.id,
               r.fecha,
               r.clave_franja,
               b.nombre AS barco_nombre,
               b.empresa_id AS armador_id,
               e.nombre AS armador_nombre,
               f.hora_inicio
        FROM public.reservas r
        JOIN public.barcos b ON b.id = r.barco_id
        JOIN public.empresas e ON e.id = b.empresa_id
        LEFT JOIN LATERAL (
            SELECT fh.hora_inicio
            FROM public.franjas_horarias fh
            WHERE fh.clave = r.clave_franja
            ORDER BY (fh.empresa_id = b.empresa_id) DESC NULLS LAST,
                     fh.empresa_id NULLS FIRST
            LIMIT 1
        ) f ON true
        WHERE r.status = 'confirmada'
          AND r.assigned_captain_id IS NULL
          AND ((r.fecha + COALESCE(f.hora_inicio, time '00:00')) AT TIME ZONE 'Europe/Madrid') > now()
          AND ((r.fecha + COALESCE(f.hora_inicio, time '00:00')) AT TIME ZONE 'Europe/Madrid') <= now() + interval '48 hours'
    LOOP
        INSERT INTO public.automatizaciones_log
            (tipo_evento, entidad_tipo, entidad_id, estado, detalle)
        VALUES (
            'salida_sin_capitan_48h',
            'reserva',
            v_reserva.id,
            'ejecutado',
            jsonb_build_object(
                'reserva_id', v_reserva.id,
                'barco', v_reserva.barco_nombre,
                'armador', v_reserva.armador_nombre,
                'fecha', to_char(v_reserva.fecha, 'YYYY-MM-DD'),
                'clave_franja', v_reserva.clave_franja,
                'hora_inicio', v_reserva.hora_inicio
            )
        )
        ON CONFLICT (tipo_evento, entidad_id) DO NOTHING
        RETURNING id INTO v_log_id;

        IF v_log_id IS NULL THEN
            CONTINUE;
        END IF;

        v_contenido := '⚠️ Salida sin capitán: ' || v_reserva.barco_nombre || ' · ' ||
            to_char(v_reserva.fecha, 'DD/MM/YYYY') || ' · ' || v_reserva.clave_franja ||
            '. Zarpa en menos de 48 horas y no tiene capitán asignado.';

        v_destinatarios := private.arm_notificar_empresa(
            v_reserva.armador_id, 'alerta_operativa', v_contenido, true
        );

        UPDATE public.automatizaciones_log
        SET detalle = detalle || jsonb_build_object('notificados', v_destinatarios)
        WHERE id = v_log_id;

        v_total := v_total + 1;
    END LOOP;

    -- -------------------------------------------------------------------------
    -- B) Documentación de trabajadores: 30 días, 7 días o vencida.
    -- -------------------------------------------------------------------------
    FOR v_doc IN
        SELECT d.id,
               d.tipo,
               d.caduca_el,
               u.first_name,
               u.last_name,
               u.email,
               COALESCE(
                   m.empresa_id,
                   (
                       SELECT m2.empresa_id
                       FROM public.membresias m2
                       WHERE m2.usuario_id = d.usuario_id
                         AND m2.activo = true
                       ORDER BY m2.created_at
                       LIMIT 1
                   )
               ) AS empresa_id
        FROM public.documentos_trabajador d
        LEFT JOIN public.membresias m ON m.id = d.membresia_id
        LEFT JOIN public.usuarios u ON u.id = d.usuario_id
        WHERE d.caduca_el IS NOT NULL
          AND d.caduca_el <= current_date + 30
    LOOP
        IF v_doc.empresa_id IS NULL THEN
            CONTINUE;
        END IF;

        v_tipo_evento := CASE
            WHEN v_doc.caduca_el < current_date THEN 'documento_vencido'
            WHEN v_doc.caduca_el <= current_date + 7 THEN 'documento_7d'
            ELSE 'documento_30d'
        END;

        INSERT INTO public.automatizaciones_log
            (tipo_evento, entidad_tipo, entidad_id, estado, detalle)
        VALUES (
            v_tipo_evento,
            'documento_trabajador',
            v_doc.id,
            'ejecutado',
            jsonb_build_object(
                'documento_id', v_doc.id,
                'tipo_documento', v_doc.tipo,
                'trabajador', NULLIF(btrim(concat_ws(' ', v_doc.first_name, v_doc.last_name)), ''),
                'caduca_el', to_char(v_doc.caduca_el, 'YYYY-MM-DD')
            )
        )
        ON CONFLICT (tipo_evento, entidad_id) DO NOTHING
        RETURNING id INTO v_log_id;

        IF v_log_id IS NULL THEN
            CONTINUE;
        END IF;

        v_trabajador := COALESCE(
            NULLIF(btrim(concat_ws(' ', v_doc.first_name, v_doc.last_name)), ''),
            v_doc.email,
            'un trabajador'
        );

        v_contenido := CASE
            WHEN v_doc.caduca_el < current_date THEN
                '📄 Documento vencido: ' || v_doc.tipo || ' de ' || v_trabajador ||
                ' caducó el ' || to_char(v_doc.caduca_el, 'DD/MM/YYYY') ||
                '. Renueva la documentación antes de asignar salidas.'
            WHEN v_doc.caduca_el <= current_date + 7 THEN
                '📄 Documento a punto de caducar: ' || v_doc.tipo || ' de ' || v_trabajador ||
                ' caduca el ' || to_char(v_doc.caduca_el, 'DD/MM/YYYY') || ' (menos de 7 días).'
            ELSE
                '📄 Documento próximo a caducar: ' || v_doc.tipo || ' de ' || v_trabajador ||
                ' caduca el ' || to_char(v_doc.caduca_el, 'DD/MM/YYYY') || ' (menos de 30 días).'
        END;

        v_destinatarios := private.arm_notificar_empresa(
            v_doc.empresa_id, 'alerta_documento', v_contenido, true
        );

        UPDATE public.automatizaciones_log
        SET detalle = detalle || jsonb_build_object('notificados', v_destinatarios)
        WHERE id = v_log_id;

        v_total := v_total + 1;
    END LOOP;

    -- -------------------------------------------------------------------------
    -- C) Bloqueos TBC a menos de 15 minutos de expirar.
    -- -------------------------------------------------------------------------
    FOR v_tbc IN
        SELECT d.id,
               d.fecha,
               d.clave_franja,
               d.agencia_reservada_id,
               d.expires_at,
               b.nombre AS barco_nombre,
               e.nombre AS agencia_nombre
        FROM public.disponibilidad d
        LEFT JOIN public.barcos b ON b.id = d.barco_id
        LEFT JOIN public.empresas e ON e.id = d.agencia_reservada_id
        WHERE d.estado = 'tbc'
          AND d.agencia_reservada_id IS NOT NULL
          AND d.expires_at IS NOT NULL
          AND d.expires_at > now()
          AND d.expires_at <= now() + interval '15 minutes'
    LOOP
        INSERT INTO public.automatizaciones_log
            (tipo_evento, entidad_tipo, entidad_id, estado, detalle)
        VALUES (
            'tbc_por_expirar',
            'disponibilidad',
            v_tbc.id,
            'ejecutado',
            jsonb_build_object(
                'disponibilidad_id', v_tbc.id,
                'barco', v_tbc.barco_nombre,
                'agencia', v_tbc.agencia_nombre,
                'fecha', to_char(v_tbc.fecha, 'YYYY-MM-DD'),
                'clave_franja', v_tbc.clave_franja,
                'expira_el', v_tbc.expires_at
            )
        )
        ON CONFLICT (tipo_evento, entidad_id) DO NOTHING
        RETURNING id INTO v_log_id;

        IF v_log_id IS NULL THEN
            CONTINUE;
        END IF;

        v_contenido := '⏳ TBC a punto de expirar: ' || COALESCE(v_tbc.barco_nombre, 'Barco') ||
            ' · ' || to_char(v_tbc.fecha, 'DD/MM/YYYY') || ' · ' || v_tbc.clave_franja ||
            '. Quedan menos de 15 minutos para cerrar la propuesta.';

        -- La agencia propietaria recibe el aviso en todos sus usuarios activos.
        v_destinatarios := private.arm_notificar_empresa(
            v_tbc.agencia_reservada_id, 'alerta_tbc', v_contenido, false
        );

        UPDATE public.automatizaciones_log
        SET detalle = detalle || jsonb_build_object('notificados', v_destinatarios)
        WHERE id = v_log_id;

        v_total := v_total + 1;
    END LOOP;

    RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.arm_detectar_alertas_operativas() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.arm_detectar_alertas_operativas() TO service_role;

COMMENT ON FUNCTION public.arm_detectar_alertas_operativas() IS
    'Motor ARM: alerta de salidas sin capitán (48 h), documentación (30/7 días o vencida) y TBC a punto de expirar. Idempotente por automatizaciones_log (v3 §3.2, §10 y §11).';

-- -----------------------------------------------------------------------------
-- 5. Job de pg_cron cada 15 minutos (idempotente al reaplicar la migración)
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;

DO $$
DECLARE
    v_job_id bigint;
BEGIN
    FOR v_job_id IN
        SELECT jobid FROM cron.job WHERE jobname = 'arm-alertas-operativas-cada-15m'
    LOOP
        PERFORM cron.unschedule(v_job_id);
    END LOOP;
END
$$;

SELECT cron.schedule(
    'arm-alertas-operativas-cada-15m',
    '*/15 * * * *',
    'SELECT public.arm_detectar_alertas_operativas();'
);



