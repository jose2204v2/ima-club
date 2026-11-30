-- Migración 0017: Fase 2 — Contexto de sesión robusto (adiós "SIN EMPRESA ACTIVA")
-- Versión: 2026-11-30
-- Referencias: v3 §3.1–§3.3 (empresas, membresías y permisos)
--
-- Problema: `obtenerContextoSesion()` resolvía el contexto con un embed de
-- PostgREST (`membresias ... empresas (id, nombre, tipos)`). El dashboard caía en
-- "SIN EMPRESA ACTIVA" con las cuentas de Marc por dos motivos:
--   1. `vincular_perfil()` solo se llamaba cuando **no existía** fila en
--      `usuarios`; si el trigger había creado una fila vinculada al token sin
--      membresías y la membresía colgaba de otra fila con el mismo email
--      (`auth_id = NULL`), nunca se fusionaban.
--   2. El contexto dependía del embed de PostgREST y del RLS de `empresas`: si
--      cualquiera de los dos fallaba, `data` llegaba vacío y el menú se quedaba
--      sin empresa sin ningún error visible.
--
-- Contenido:
--   1. `private.fusionar_perfiles()`: reapunta dependencias y elimina el duplicado
--   2. `public.vincular_perfil()`: fusiona también cuando la fila del token no
--      tiene membresías y otra fila del mismo email sí
--   3. `public.mi_contexto_empresas()`: contexto multiempresa por RPC
--      `SECURITY DEFINER` (una sola llamada, sin embed y sin depender del RLS)

-- =============================================================================
-- 1. FUSIÓN DE PERFILES DUPLICADOS
-- =============================================================================
CREATE OR REPLACE FUNCTION private.fusionar_perfiles(
    p_conservar uuid,
    p_borrar uuid,
    p_auth_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF p_conservar IS NULL OR p_borrar IS NULL OR p_conservar = p_borrar THEN
        RETURN p_conservar;
    END IF;

    -- Reapuntar dependencias antes de borrar la fila duplicada.
    UPDATE public.membresias                SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.asignaciones              SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.dias_libres               SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.documentos_trabajador     SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.propinas                  SET capitan_id  = p_conservar WHERE capitan_id  = p_borrar;
    UPDATE public.notificaciones            SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.metodos_cobro_trabajador  SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.reservas                  SET assigned_captain_id = p_conservar WHERE assigned_captain_id = p_borrar;
    UPDATE public.reservas                  SET cancelada_por = p_conservar WHERE cancelada_por = p_borrar;
    UPDATE public.reembolsos                SET cancelado_por = p_conservar WHERE cancelado_por = p_borrar;
    UPDATE public.comisiones                SET pagada_por = p_conservar WHERE pagada_por = p_borrar;
    UPDATE public.tareas                    SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.incidencias               SET usuario_id = p_conservar WHERE usuario_id = p_borrar;
    UPDATE public.incidencias               SET resolved_by = p_conservar WHERE resolved_by = p_borrar;
    UPDATE public.cambios_operativos        SET solicitado_por = p_conservar WHERE solicitado_por = p_borrar;
    UPDATE public.cambios_operativos        SET aprobado_por = p_conservar WHERE aprobado_por = p_borrar;

    DELETE FROM public.usuarios WHERE id = p_borrar;

    UPDATE public.usuarios u
    SET auth_id = p_auth_id,
        updated_at = now()
    WHERE u.id = p_conservar
      AND (u.auth_id IS NULL OR u.auth_id = p_auth_id)
      AND NOT EXISTS (
          SELECT 1 FROM public.usuarios x
          WHERE x.auth_id = p_auth_id AND x.id <> p_conservar
      );

    RETURN p_conservar;
END;
$$;

COMMENT ON FUNCTION private.fusionar_perfiles(uuid, uuid, uuid) IS
    'Fusiona el perfil duplicado p_borrar en p_conservar reapuntando dependencias y vinculando el auth_id (migración 0017).';

REVOKE ALL ON FUNCTION private.fusionar_perfiles(uuid, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION private.fusionar_perfiles(uuid, uuid, uuid) FROM anon;
REVOKE ALL ON FUNCTION private.fusionar_perfiles(uuid, uuid, uuid) FROM authenticated;

-- =============================================================================
-- 2. AUTO-VINCULACIÓN DEL PERFIL (FUSIONA DUPLICADOS POR EMAIL)
-- =============================================================================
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
    v_actual uuid;
    v_candidato uuid;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    SELECT au.email, au.raw_user_meta_data
    INTO v_email, v_meta
    FROM auth.users au
    WHERE au.id = v_uid;

    -- Fila que ya está vinculada al token.
    SELECT u.id
    INTO v_actual
    FROM public.usuarios u
    WHERE u.auth_id = v_uid
    ORDER BY u.created_at
    LIMIT 1;

    -- Perfil del mismo email con membresías (alta previa por SQL o duplicado del trigger).
    IF v_email IS NOT NULL THEN
        SELECT u.id
        INTO v_candidato
        FROM public.usuarios u
        WHERE u.email IS NOT NULL
          AND lower(u.email) = lower(v_email)
          AND (v_actual IS NULL OR u.id <> v_actual)
          AND (u.auth_id IS NULL OR u.auth_id = v_uid)
          AND EXISTS (SELECT 1 FROM public.membresias m WHERE m.usuario_id = u.id)
        ORDER BY u.created_at
        LIMIT 1;
    END IF;

    -- Caso A: el token apunta a un perfil sin membresías y existe el perfil real.
    IF v_actual IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.membresias m WHERE m.usuario_id = v_actual)
       AND v_candidato IS NOT NULL THEN
        RETURN private.fusionar_perfiles(v_candidato, v_actual, v_uid);
    END IF;

    IF v_actual IS NOT NULL THEN
        RETURN v_actual;
    END IF;

    -- Caso B: el perfil existe pero sin `auth_id` → se vincula.
    IF v_candidato IS NOT NULL THEN
        UPDATE public.usuarios u
        SET auth_id = v_uid,
            email = COALESCE(u.email, v_email),
            first_name = COALESCE(u.first_name, v_meta->>'first_name'),
            last_name = COALESCE(u.last_name, v_meta->>'last_name'),
            updated_at = now()
        WHERE u.id = v_candidato
          AND NOT EXISTS (
              SELECT 1 FROM public.usuarios x
              WHERE x.auth_id = v_uid AND x.id <> v_candidato
          );

        IF FOUND THEN
            RETURN v_candidato;
        END IF;

        SELECT u.id INTO v_actual FROM public.usuarios u WHERE u.auth_id = v_uid LIMIT 1;
        IF v_actual IS NOT NULL THEN
            RETURN v_actual;
        END IF;
    END IF;

    -- Caso C: no hay perfil → se crea.
    INSERT INTO public.usuarios (auth_id, first_name, last_name, email, role)
    VALUES (
        v_uid,
        v_meta->>'first_name',
        v_meta->>'last_name',
        v_email,
        COALESCE(v_meta->>'role', 'cliente')::public.user_role
    )
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_actual;

    IF v_actual IS NULL THEN
        SELECT u.id INTO v_actual FROM public.usuarios u WHERE u.auth_id = v_uid LIMIT 1;
    END IF;

    RETURN v_actual;
END;
$$;

COMMENT ON FUNCTION public.vincular_perfil() IS
    'Devuelve el usuarios.id del token, fusionando duplicados por email y vinculando el perfil si falta (migraciones 0016 y 0017).';

REVOKE ALL ON FUNCTION public.vincular_perfil() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.vincular_perfil() FROM anon;
GRANT EXECUTE ON FUNCTION public.vincular_perfil() TO authenticated;

-- =============================================================================
-- 3. CONTEXTO MULTIEMPRESA EN UNA SOLA RPC
-- =============================================================================
-- Devuelve el usuario y sus membresías activas con la empresa. Si el usuario no
-- tiene membresías se devuelve una fila con el usuario y el resto en NULL, para
-- que la app distinga "sin empresas" de "sesión sin perfil".
CREATE OR REPLACE FUNCTION public.mi_contexto_empresas()
RETURNS TABLE (
    usuario_id uuid,
    membresia_id uuid,
    empresa_id uuid,
    empresa_nombre text,
    tipos text[],
    puesto text,
    permisos jsonb,
    activo boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT u.id,
           m.id,
           e.id,
           e.nombre,
           COALESCE(e.tipos, '{}'::text[]),
           m.puesto,
           COALESCE(m.permisos, '{}'::jsonb),
           COALESCE(m.activo, false)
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

COMMENT ON FUNCTION public.mi_contexto_empresas() IS
    'Contexto multiempresa del usuario autenticado (empresa activa candidata, puesto y permisos) en una sola llamada (migración 0017).';

REVOKE ALL ON FUNCTION public.mi_contexto_empresas() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mi_contexto_empresas() FROM anon;
GRANT EXECUTE ON FUNCTION public.mi_contexto_empresas() TO authenticated;

NOTIFY pgrst, 'reload schema';
