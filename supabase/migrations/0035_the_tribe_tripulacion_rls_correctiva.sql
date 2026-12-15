-- THE TRIBE (0035): correcciones de RLS sobre reserva_tripulacion.
--
-- 1) private.reserva_asignada pasa a incluir public.reserva_tripulacion:
--    sin esto, un tripulante adicional no veía su propia fila vía
--    reserva_accesible y la política histórica "Users can read own
--    assignments" era imprescindible.
-- 2) Se eliminan las dos políticas SELECT históricas de 0033:
--    - "Company members can read assignments for their reservations" era
--      además incorrecta (unía barcos.id = reserva_id en vez de barcos vía
--      reservas.barco_id).
--    - "Users can read own assignments" queda cubierta por
--      reserva_tripulacion_reserva_select + reserva_asignada ampliada.
-- 3) Las políticas de escritura pasan de igualdad exacta de puesto
--    ('coordinador') a LIKE '%coordinador%' para cubrir los puestos reales
--    ('coordinador de oficina', 'marinero/azafata', etc.), igual que
--    puestoPuedeMutarFinanzas() en utils/sesion.ts.

CREATE OR REPLACE FUNCTION private.reserva_asignada(p_reserva_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.asignaciones a
        WHERE a.reserva_id = p_reserva_id
          AND a.usuario_id = private.mi_usuario_id()
    )
    OR EXISTS (
        SELECT 1
        FROM public.reservas r
        WHERE r.id = p_reserva_id
          AND r.assigned_captain_id = private.mi_usuario_id()
    )
    OR EXISTS (
        SELECT 1
        FROM public.reserva_tripulacion rt
        WHERE rt.reserva_id = p_reserva_id
          AND rt.usuario_id = private.mi_usuario_id()
    );
$$;

REVOKE ALL ON FUNCTION private.reserva_asignada(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.reserva_asignada(uuid) TO authenticated;

DROP POLICY IF EXISTS "Company members can read assignments for their reservations" ON public.reserva_tripulacion;
DROP POLICY IF EXISTS "Users can read own assignments" ON public.reserva_tripulacion;
DROP POLICY IF EXISTS "reserva_tripulacion_insert" ON public.reserva_tripulacion;
DROP POLICY IF EXISTS "reserva_tripulacion_update" ON public.reserva_tripulacion;

CREATE POLICY "reserva_tripulacion_insert" ON public.reserva_tripulacion
    FOR INSERT TO authenticated
    WITH CHECK (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND (
                      lower(COALESCE(m.puesto, '')) LIKE '%admin%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%agencia%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%armador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%titular%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%propietario%'
                  )
            )
        )
    );

CREATE POLICY "reserva_tripulacion_update" ON public.reserva_tripulacion
    FOR UPDATE TO authenticated
    USING (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND (
                      lower(COALESCE(m.puesto, '')) LIKE '%admin%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%agencia%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%armador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%titular%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%propietario%'
                  )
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
                  AND (
                      lower(COALESCE(m.puesto, '')) LIKE '%admin%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%agencia%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%armador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%titular%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%propietario%'
                  )
            )
        )
    );

CREATE POLICY "reserva_tripulacion_delete" ON public.reserva_tripulacion
    FOR DELETE TO authenticated
    USING (
        private.reserva_accesible(reserva_id)
        AND (
            private.es_admin_plataforma()
            OR EXISTS (
                SELECT 1 FROM public.membresias m
                WHERE m.usuario_id = private.mi_usuario_id()
                  AND COALESCE(m.activo, false) = true
                  AND (
                      lower(COALESCE(m.puesto, '')) LIKE '%admin%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%coordinador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%agencia%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%armador%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%titular%'
                      OR lower(COALESCE(m.puesto, '')) LIKE '%propietario%'
                  )
            )
        )
    );

COMMENT ON FUNCTION private.reserva_asignada(uuid) IS 'THE TRIBE (0035): incluye reserva_tripulacion para que el tripulante vea su fila vía reserva_accesible.';

DROP POLICY IF EXISTS "reserva_tripulacion_delete" ON public.reserva_tripulacion;
