-- THE TRIBE (0034): RPC de sesión con nivel_agente, RLS gobernada por
-- private.reserva_accesible y operacion_salidas con tripulación múltiple.
-- OJO (Postgres 42P13): cambiar el RETURNS TABLE exige DROP FUNCTION previo.

DROP FUNCTION IF EXISTS public.mi_contexto_empresas();

CREATE FUNCTION public.mi_contexto_empresas()
RETURNS TABLE (
    usuario_id uuid,
    membresia_id uuid,
    empresa_id uuid,
    empresa_nombre text,
    tipos text[],
    puesto text,
    permisos jsonb,
    activo boolean,
    nivel_agente text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT u.id,
           m.id,
           e.id,
           e.nombre,
           COALESCE(e.tipos, '{}'::text[]),
           m.puesto,
           COALESCE(m.permisos, '{}'::jsonb),
           COALESCE(m.activo, false),
           COALESCE(e.nivel_agente, 'simple')
    FROM public.usuarios u
    LEFT JOIN public.membresias m
           ON m.usuario_id = u.id
          AND m.activo = true
    LEFT JOIN public.empresas e
           ON e.id = m.empresa_id
    WHERE u.auth_id = auth.uid()
    ORDER BY
        CASE
            WHEN 'agencia' = ANY (COALESCE(e.tipos, '{}'::text[])) THEN 0
            WHEN 'armador' = ANY (COALESCE(e.tipos, '{}'::text[])) THEN 1
            ELSE 2
        END,
        e.nombre;
$$;

REVOKE ALL ON FUNCTION public.mi_contexto_empresas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mi_contexto_empresas() TO authenticated;

COMMENT ON FUNCTION public.mi_contexto_empresas() IS
    'Contexto multiempresa del usuario (THE TRIBE 0034: incluye empresas.nivel_agente vip/simple).';

-- Joel / IMA Club es la agencia VIP; Marc (armador mono) queda 'simple'.
UPDATE public.empresas
SET nivel_agente = 'vip'
WHERE id = '299f0996-90dd-4585-a4f6-fa32346ce411';

-- NOTA: las políticas de escritura de 0034 comparaban el puesto con '= ANY(...)';
-- 0035 las reemplaza por LIKE '%...%' para cubrir 'coordinador de oficina'.
CREATE POLICY "reserva_tripulacion_insert"
    ON public.reserva_tripulacion FOR INSERT TO authenticated
    WITH CHECK (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND lower(COALESCE(m.puesto, '')) = ANY (ARRAY['admin','coordinador','agencia','armador','titular','propietario'])
            )
        )
    );

CREATE POLICY "reserva_tripulacion_update"
    ON public.reserva_tripulacion FOR UPDATE TO authenticated
    USING (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND lower(COALESCE(m.puesto, '')) = ANY (ARRAY['admin','coordinador','agencia','armador','titular','propietario'])
            )
        )
    )
    WITH CHECK (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND lower(COALESCE(m.puesto, '')) = ANY (ARRAY['admin','coordinador','agencia','armador','titular','propietario'])
            )
        )
    );

CREATE POLICY "reserva_tripulacion_delete"
    ON public.reserva_tripulacion FOR DELETE TO authenticated
    USING (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND lower(COALESCE(m.puesto, '')) = ANY (ARRAY['admin','coordinador','agencia','armador','titular','propietario'])
            )
        )
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.reserva_tripulacion TO authenticated;

CREATE POLICY "reserva_tripulacion_reserva_select"
    ON public.reserva_tripulacion FOR SELECT TO authenticated
    USING (private.reserva_accesible(reserva_id));

-- operacion_salidas: capitán = asignaciones(capitan) + reserva_tripulacion(capitan);
-- tripulación = asignaciones no-capitán no duplicadas + reserva_tripulacion(<>'capitan').
CREATE OR REPLACE FUNCTION public.operacion_salidas(p_fecha date DEFAULT NULL, p_solo_asignadas boolean DEFAULT false)
RETURNS TABLE (
    reserva_id uuid,
    fecha date,
    clave_franja text,
    hora_inicio time without time zone,
    hora_fin time without time zone,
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
SET search_path TO ''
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
           (SELECT string_agg(nombre, ', ' ORDER BY orden, creado_en)
              FROM (
                  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS nombre,
                         0 AS orden, a.created_at AS creado_en
                    FROM public.asignaciones a
                    JOIN public.usuarios u ON u.id = a.usuario_id
                   WHERE a.reserva_id = r.id
                     AND lower(COALESCE(a.puesto, '')) IN ('capitán', 'capitan')
                  UNION ALL
                  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS nombre,
                         0 AS orden, rt.created_at AS creado_en
                    FROM public.reserva_tripulacion rt
                    JOIN public.usuarios u ON u.id = rt.usuario_id
                   WHERE rt.reserva_id = r.id
                     AND rt.rol_en_salida = 'capitan'
              ) equipo_capitan
             WHERE nombre IS NOT NULL),
           (SELECT string_agg(etiqueta, ', ' ORDER BY orden, creado_en)
              FROM (
                  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') || ' (' || COALESCE(NULLIF(a.puesto, ''), 'equipo') || ')' AS etiqueta,
                         1 AS orden, a.created_at AS creado_en
                    FROM public.asignaciones a
                    JOIN public.usuarios u ON u.id = a.usuario_id
                   WHERE a.reserva_id = r.id
                     AND lower(COALESCE(a.puesto, '')) NOT IN ('capitán', 'capitan')
                     AND NOT EXISTS (
                         SELECT 1 FROM public.reserva_tripulacion rt
                          WHERE rt.reserva_id = r.id AND rt.usuario_id = a.usuario_id
                     )
                  UNION ALL
                  SELECT NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') || ' (' || COALESCE(NULLIF(rt.rol_en_salida, ''), 'equipo') || ')' AS etiqueta,
                         1 AS orden, rt.created_at AS creado_en
                    FROM public.reserva_tripulacion rt
                    JOIN public.usuarios u ON u.id = rt.usuario_id
                   WHERE rt.reserva_id = r.id
                     AND rt.rol_en_salida <> 'capitan'
              ) equipo_tripulacion
             WHERE etiqueta IS NOT NULL),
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

