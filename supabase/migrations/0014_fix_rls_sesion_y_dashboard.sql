-- Migración 0014: Fase 2 — Sesión multiempresa en el dashboard
-- Versión: 2026-11-30
-- Referencias: v3 §3.1–§3.3 (empresas, trabajadores y permisos)
--
-- Problema detectado en producción: las cuentas de prueba de Marc mostraban
-- "SIN EMPRESA ACTIVA". El trigger `handle_new_user()` creó una fila en
-- `public.usuarios` con `auth_id`, mientras la membresía en Marc colgaba de otra
-- fila con el `id` igual al uid de Auth y `auth_id = NULL`.
-- `private.mi_usuario_id()` resolvía la fila sin membresías.
--
-- Contenido:
--   1. Fusión de usuarios duplicados por email (conserva la fila con membresías)
--   2. Rol de plataforma derivado del puesto de la membresía
--   3. Políticas RLS explícitas de lectura de la propia membresía y de sus empresas
--   4. Índice único por email (evita nuevos duplicados)
--   5. `handle_new_user()` idempotente: vincula por email antes de insertar

-- =============================================================================
-- 1. FUSIÓN DE USUARIOS DUPLICADOS (fila del trigger → fila con membresías)
-- =============================================================================
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT dup.id AS id_borrar,
               dup.auth_id AS auth_id_real,
               keep.id AS id_conservar
        FROM public.usuarios dup
        JOIN public.usuarios keep
          ON lower(keep.email) = lower(dup.email)
         AND keep.id <> dup.id
         AND keep.auth_id IS NULL
        WHERE dup.auth_id IS NOT NULL
          AND dup.email IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM public.membresias m WHERE m.usuario_id = dup.id)
    LOOP
        -- Reapuntar cualquier dependencia que hubiera quedado en la fila duplicada.
        UPDATE public.membresias               SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.asignaciones             SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.dias_libres              SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.documentos_trabajador    SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.propinas                 SET capitan_id  = r.id_conservar WHERE capitan_id  = r.id_borrar;
        UPDATE public.notificaciones           SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.metodos_cobro_trabajador SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.reservas                 SET assigned_captain_id = r.id_conservar WHERE assigned_captain_id = r.id_borrar;
        UPDATE public.reservas                 SET cancelada_por = r.id_conservar WHERE cancelada_por = r.id_borrar;
        UPDATE public.reembolsos               SET cancelado_por = r.id_conservar WHERE cancelado_por = r.id_borrar;
        UPDATE public.comisiones               SET pagada_por = r.id_conservar WHERE pagada_por = r.id_borrar;
        UPDATE public.tareas                   SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.incidencias              SET usuario_id = r.id_conservar WHERE usuario_id = r.id_borrar;
        UPDATE public.incidencias              SET resolved_by = r.id_conservar WHERE resolved_by = r.id_borrar;
        UPDATE public.cambios_operativos       SET solicitado_por = r.id_conservar WHERE solicitado_por = r.id_borrar;
        UPDATE public.cambios_operativos       SET aprobado_por = r.id_conservar WHERE aprobado_por = r.id_borrar;

        DELETE FROM public.usuarios WHERE id = r.id_borrar;

        UPDATE public.usuarios u
        SET auth_id = r.auth_id_real,
            email = COALESCE(u.email, (SELECT au.email FROM auth.users au WHERE au.id = r.auth_id_real)),
            first_name = COALESCE(u.first_name, (SELECT au.raw_user_meta_data->>'first_name' FROM auth.users au WHERE au.id = r.auth_id_real)),
            last_name = COALESCE(u.last_name, (SELECT au.raw_user_meta_data->>'last_name' FROM auth.users au WHERE au.id = r.auth_id_real)),
            updated_at = now()
        WHERE u.id = r.id_conservar
          AND NOT EXISTS (SELECT 1 FROM public.usuarios x WHERE x.auth_id = r.auth_id_real AND x.id <> r.id_conservar);

        RAISE NOTICE 'Fusión de usuario: se conserva % (auth_id %) y se elimina %',
            r.id_conservar, r.auth_id_real, r.id_borrar;
    END LOOP;
END $$;

-- =============================================================================
-- 2. ROL DE PLATAFORMA DESDE EL PUESTO DE LA MEMBRESÍA
-- =============================================================================
-- Solo afecta a filas creadas por el trigger (role 'cliente') que en realidad son
-- trabajadores con membresía activa.
UPDATE public.usuarios u
SET role = CASE lower(m.puesto)
        WHEN 'capitán' THEN 'capitan'::public.user_role
        WHEN 'capitan' THEN 'capitan'::public.user_role
        WHEN 'marinero/azafata' THEN 'capitan'::public.user_role
        WHEN 'coordinador de oficina' THEN 'coordinador'::public.user_role
        WHEN 'armador' THEN 'armador'::public.user_role
        WHEN 'agencia' THEN 'agencia'::public.user_role
        WHEN 'comercial' THEN 'agencia'::public.user_role
        ELSE u.role
    END,
    updated_at = now()
FROM public.membresias m
WHERE m.usuario_id = u.id
  AND m.activo = true
  AND m.puesto IS NOT NULL
  AND u.role = 'cliente'
  AND lower(m.puesto) IN ('capitán', 'capitan', 'marinero/azafata', 'coordinador de oficina', 'armador', 'agencia', 'comercial');

-- =============================================================================
-- 3. POLÍTICAS RLS: LEER LA PROPIA MEMBRESÍA Y SUS EMPRESAS
-- =============================================================================
-- `membresias_tenant_select` depende de `private.es_miembro()`, que a su vez
-- necesita resolver el usuario. Esta política permite leer siempre la propia
-- membresía (incluso inactiva), evitando que un `auth_id` mal enlazado deje el
-- menú sin empresa.
DROP POLICY IF EXISTS membresias_propia_select ON public.membresias;
CREATE POLICY membresias_propia_select ON public.membresias
    FOR SELECT TO authenticated
    USING (usuario_id = private.mi_usuario_id());

-- `empresas_select` ya cubre las empresas del usuario; se refuerza de forma
-- explícita por si cambia la política base en el futuro.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'empresas'
          AND policyname = 'empresas_miembro_select'
    ) THEN
        CREATE POLICY empresas_miembro_select ON public.empresas
            FOR SELECT TO authenticated
            USING (id IN (SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)));
    END IF;
END $$;

-- =============================================================================
-- 4. UN SOLO USUARIO POR EMAIL
-- =============================================================================
CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_lower_key
    ON public.usuarios (lower(email))
    WHERE email IS NOT NULL;

-- =============================================================================
-- 5. `handle_new_user()` IDEMPOTENTE
-- =============================================================================
-- Si ya existe una fila con ese email sin `auth_id` (alta previa por SQL), se
-- vincula en lugar de duplicar. Si el email ya está vinculado a otro `auth_id`,
-- no se toca y se inserta la fila nueva (caso legítimo de cuentas distintas).
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_existente uuid;
BEGIN
    IF NEW.email IS NOT NULL THEN
        SELECT u.id
        INTO v_existente
        FROM public.usuarios u
        WHERE u.email IS NOT NULL
          AND lower(u.email) = lower(NEW.email)
        ORDER BY (u.auth_id IS NULL) DESC, u.created_at
        LIMIT 1;

        IF v_existente IS NOT NULL THEN
            UPDATE public.usuarios u
            SET auth_id = NEW.id,
                email = NEW.email,
                first_name = COALESCE(u.first_name, NEW.raw_user_meta_data->>'first_name'),
                last_name = COALESCE(u.last_name, NEW.raw_user_meta_data->>'last_name'),
                updated_at = now()
            WHERE u.id = v_existente
              AND (u.auth_id IS NULL OR u.auth_id = NEW.id);

            IF FOUND THEN
                RETURN NEW;
            END IF;
        END IF;
    END IF;

    INSERT INTO public.usuarios (auth_id, first_name, last_name, email, role)
    VALUES (
        NEW.id,
        NEW.raw_user_meta_data->>'first_name',
        NEW.raw_user_meta_data->>'last_name',
        NEW.email,
        COALESCE(NEW.raw_user_meta_data->>'role', 'cliente')::public.user_role
    );

    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION public.handle_new_user() IS
    'Crea el perfil en `usuarios` al registrarse. Idempotente: vincula por email si la fila ya existía sin auth_id (migración 0014).';

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM anon;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM authenticated;

NOTIFY pgrst, 'reload schema';
