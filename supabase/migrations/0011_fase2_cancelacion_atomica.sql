-- Migración 0011: Fase 2 — Cancelación atómica de una reserva (v3 §8)
-- Versión: 2026-11-29
--
-- La Server Action ejecuta los reembolsos en Stripe Connect (no se puede hacer
-- desde SQL) y esta función cierra la parte de base de datos en una sola
-- transacción: reserva cancelada, comisión anulada (si cancela el armador) y
-- franja liberada en `disponibilidad`. Se resuelve con SECURITY DEFINER porque
-- la agencia debe poder liberar una franja de un barco que no es suyo.

CREATE OR REPLACE FUNCTION public.registrar_cancelacion(
    p_reserva_id uuid,
    p_motivo text,
    p_detalle text DEFAULT NULL
)
RETURNS TABLE (reserva_id uuid, estado text, comision_anulada boolean, franja_liberada boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_motivo text := lower(btrim(COALESCE(p_motivo, '')));
    v_armador uuid;
    v_agencia uuid;
    v_barco uuid;
    v_fecha date;
    v_clave text;
    v_estado public.reservation_status;
    v_comision boolean := false;
    v_franja boolean := false;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF v_motivo NOT IN ('armador', 'agencia', 'fuerza_mayor', 'cliente') THEN
        RAISE EXCEPTION 'Motivo de cancelación no válido: %', p_motivo USING ERRCODE = '22023';
    END IF;

    SELECT r.status, r.barco_id, r.fecha, r.clave_franja, b.empresa_id, p.agencia_id
    INTO v_estado, v_barco, v_fecha, v_clave, v_armador, v_agencia
    FROM public.reservas r
    LEFT JOIN public.barcos b ON b.id = r.barco_id
    LEFT JOIN public.propuestas p ON p.id = r.proposal_id
    WHERE r.id = p_reserva_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'La reserva % no existe', p_reserva_id USING ERRCODE = 'P0002';
    END IF;

    IF NOT (
        private.es_admin_plataforma()
        OR private.es_miembro(v_armador)
        OR private.es_miembro(v_agencia)
    ) THEN
        RAISE EXCEPTION 'Sin permiso para cancelar la reserva %', p_reserva_id
            USING ERRCODE = '42501';
    END IF;

    IF v_estado = 'cancelada' THEN
        RAISE EXCEPTION 'La reserva % ya está cancelada', p_reserva_id USING ERRCODE = '23514';
    END IF;

    UPDATE public.reservas
    SET status = 'cancelada'::public.reservation_status,
        cancelada_el = now(),
        cancelada_por = private.mi_usuario_id(),
        motivo_cancelacion = v_motivo || COALESCE(' · ' || NULLIF(btrim(p_detalle), ''), '')
    WHERE id = p_reserva_id;

    -- v3 §8: "La comisión de esa reserva se anula" cuando cancela el armador.
    IF v_motivo = 'armador' THEN
        UPDATE public.comisiones AS c
        SET estado = 'anulada'
        WHERE c.reserva_id = p_reserva_id
          AND c.estado IN ('pendiente', 'pagada_armador');
        v_comision := FOUND;
    END IF;

    -- Se libera la franja reservada de esa salida (v3 §5.3 y §8).
    IF v_barco IS NOT NULL AND v_fecha IS NOT NULL AND v_clave IS NOT NULL THEN
        UPDATE public.disponibilidad AS d
        SET estado = 'disponible',
            expires_at = NULL,
            agencia_reservada_id = NULL
        WHERE d.barco_id = v_barco
          AND d.fecha = v_fecha
          AND d.clave_franja = v_clave
          AND d.estado <> 'disponible';
        v_franja := FOUND;
    END IF;

    RETURN QUERY SELECT p_reserva_id, 'cancelada'::text, v_comision, v_franja;
END;
$$;

COMMENT ON FUNCTION public.registrar_cancelacion(uuid, text, text) IS
    'Cancela la reserva, anula la comisión si cancela el armador y libera la franja (v3 §8). Los reembolsos de Stripe los ejecuta la Server Action.';

REVOKE ALL ON FUNCTION public.registrar_cancelacion(uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registrar_cancelacion(uuid, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.registrar_cancelacion(uuid, text, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
