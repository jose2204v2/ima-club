-- Migración 0016: Fase 2 — Auto-vinculación del perfil tras el login
-- Versión: 2026-11-30
--
-- Red de seguridad para cuentas creadas por SQL sin `auth_id` (o perfiles que no
-- llegaron a crearse): `obtenerContextoSesion()` llama a esta función si no
-- encuentra su fila en `public.usuarios`, y así el menú multiempresa nunca queda
-- vacío por un desajuste de identidad.

CREATE OR REPLACE FUNCTION public.vincular_perfil()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid uuid := auth.uid();
    v_email text;
    v_meta jsonb;
    v_id uuid;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    SELECT u.id INTO v_id FROM public.usuarios u WHERE u.auth_id = v_uid;
    IF v_id IS NOT NULL THEN
        RETURN v_id;
    END IF;

    SELECT au.email, au.raw_user_meta_data INTO v_email, v_meta
    FROM auth.users au
    WHERE au.id = v_uid;

    IF v_email IS NOT NULL THEN
        SELECT u.id INTO v_id
        FROM public.usuarios u
        WHERE u.email IS NOT NULL
          AND lower(u.email) = lower(v_email)
          AND u.auth_id IS NULL
        LIMIT 1;

        IF v_id IS NOT NULL THEN
            UPDATE public.usuarios u
            SET auth_id = v_uid,
                email = v_email,
                first_name = COALESCE(u.first_name, v_meta->>'first_name'),
                last_name = COALESCE(u.last_name, v_meta->>'last_name'),
                updated_at = now()
            WHERE u.id = v_id;
            RETURN v_id;
        END IF;
    END IF;

    INSERT INTO public.usuarios (auth_id, first_name, last_name, email, role)
    VALUES (
        v_uid,
        v_meta->>'first_name',
        v_meta->>'last_name',
        v_email,
        COALESCE(v_meta->>'role', 'cliente')::public.user_role
    )
    RETURNING id INTO v_id;

    RETURN v_id;
END;
$$;

COMMENT ON FUNCTION public.vincular_perfil() IS
    'Devuelve el usuarios.id del token actual, vinculando por email o creando el perfil si falta (migración 0016).';

REVOKE ALL ON FUNCTION public.vincular_perfil() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vincular_perfil() FROM anon;
GRANT EXECUTE ON FUNCTION public.vincular_perfil() TO authenticated;

NOTIFY pgrst, 'reload schema';
