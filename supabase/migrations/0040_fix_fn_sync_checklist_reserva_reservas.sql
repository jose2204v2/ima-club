-- 0040 — Fix de private.fn_sync_checklist_reserva(): la misma función cuelga de
-- dos triggers con columnas distintas:
--   * trg_checklist_sync_linea   -> public.lineas_reserva  (NEW.reserva_id)
--   * trg_checklist_sync_reserva -> public.reservas        (NEW.id)
-- Al referenciar siempre NEW.reserva_id, cualquier INSERT/UPDATE en reservas
-- fallaba con `record "new" has no field "reserva_id"`. Se discrimina por
-- TG_TABLE_NAME.

CREATE OR REPLACE FUNCTION private.fn_sync_checklist_reserva() RETURNS trigger
LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        IF TG_TABLE_NAME = 'reservas' THEN
            PERFORM private.sincronizar_checklist_reserva(OLD.id);
        ELSE
            PERFORM private.sincronizar_checklist_reserva(OLD.reserva_id);
        END IF;
        RETURN OLD;
    END IF;

    IF TG_TABLE_NAME = 'reservas' THEN
        PERFORM private.sincronizar_checklist_reserva(NEW.id);
    ELSE
        PERFORM private.sincronizar_checklist_reserva(NEW.reserva_id);
    END IF;
    RETURN NEW;
END $$;
