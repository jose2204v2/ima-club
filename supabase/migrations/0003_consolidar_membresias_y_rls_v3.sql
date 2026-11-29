-- Migración 0003: Consolidación de membresías + RLS estricto v3
-- Versión: 2026-11-28
-- Referencias: v3 §3.3 (matriz de permisos y aislamiento) y v3 §4 (modelo de datos)
--
-- Contenido:
--   1. Limpieza de tablas residuales vacías que no existen en v3 §4
--   2. Ajuste de columnas en `propinas` (capitan_id, metodo) según v3 §4
--   3. Semilla de `empresas` + `membresias` y backfill de propiedad de datos piloto
--   4. Funciones auxiliares de aislamiento en el esquema `private` (no expuesto por PostgREST)
--   5. Eliminación de todas las políticas previas y creación del RLS estricto por tenant
--   6. Endurecimiento de handle_new_user() y rls_auto_enable()
--
-- Nota: no se toca `app/`. Las páginas siguen con los nombres antiguos en inglés y se
-- actualizarán en el siguiente bloque de Fase 0 (ver CONTEXT.md §6.4).

-- =============================================================================
-- 1. LIMPIEZA DE TABLAS RESIDUALES (vacías y ausentes en v3 §4)
-- =============================================================================
-- propinas_cerradas  -> duplica `propinas` (v3 §4 #29 incluye capitan_id en propinas)
-- extras_servicios   -> duplica `extras` (v3 §4 #23)
-- reservas_extras    -> sustituida por `lineas_reserva` (tipo = 'extra', v3 §4 #17)
-- acceso_barcos      -> sustituida por `acuerdos_agencia.barcos[]` (v3 §4 #11)
-- Se guarda un control de seguridad: si alguna tuviera filas, la migración aborta.
DO $$
DECLARE
    t text;
    n bigint;
BEGIN
    FOREACH t IN ARRAY ARRAY['propinas_cerradas', 'extras_servicios', 'reservas_extras', 'acceso_barcos'] LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.tables
            WHERE table_schema = 'public' AND table_name = t
        ) THEN
            EXECUTE format('SELECT count(*) FROM public.%I', t) INTO n;
            IF n > 0 THEN
                RAISE EXCEPTION 'La tabla % no está vacía (% filas): limpieza cancelada', t, n;
            END IF;
            EXECUTE format('DROP TABLE public.%I', t);
            RAISE NOTICE 'Tabla residual % eliminada (0 filas)', t;
        END IF;
    END LOOP;
END $$;

-- `temporadas` se conserva: tiene datos (4 filas) y `tarifas.season_id` depende de ella.
-- `publicaciones_marketing` se conserva: respalda el módulo de marketing del dashboard
-- (pendiente de reflejar en v3 §4; ver CONTEXT.md §6.6).

-- =============================================================================
-- 2. COLUMNAS DE `propinas` SEGÚN v3 §4 (#29)
-- =============================================================================
ALTER TABLE public.propinas
    ADD COLUMN IF NOT EXISTS capitan_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS metodo text;

CREATE INDEX IF NOT EXISTS propinas_capitan_id_idx ON public.propinas (capitan_id);

COMMENT ON COLUMN public.propinas.capitan_id IS 'Capitán al que pertenece la propina. Solo él puede verla (v3 §3.3).';
COMMENT ON COLUMN public.propinas.metodo IS 'efectivo, paypal, revolut, stripe_link...';

-- =============================================================================
-- 3. SEMILLA: EMPRESAS + MEMBRESIAS + PROPIEDAD DE DATOS PILOTO
-- =============================================================================
-- v3 §4: relación N:M usuario–empresa a través de `membresias`.
-- Los 3 usuarios semilla (Jose Macias x2 y Joel Cevallos) pertenecen a IMA Club,
-- la agencia principal del piloto. El armador Marc es la segunda empresa del piloto.
INSERT INTO public.empresas (name, type, tipos, razon_social, locale)
SELECT 'IMA Club', 'agencia', ARRAY['agencia']::text[], 'IMA Club', 'es'
WHERE NOT EXISTS (SELECT 1 FROM public.empresas WHERE name = 'IMA Club');

INSERT INTO public.empresas (name, type, tipos, razon_social, locale)
SELECT 'Marc', 'armador', ARRAY['armador']::text[], 'Marc', 'es'
WHERE NOT EXISTS (SELECT 1 FROM public.empresas WHERE name = 'Marc');

INSERT INTO public.membresias (usuario_id, empresa_id, puesto, permisos, activo)
SELECT u.id,
       e.id,
       CASE u.role
           WHEN 'admin'   THEN 'admin'
           WHEN 'agencia' THEN 'agencia'
           ELSE u.role::text
       END,
       '{}'::jsonb,
       true
FROM public.usuarios u
JOIN public.empresas e ON e.name = 'IMA Club'
WHERE u.auth_id IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM public.membresias m
      WHERE m.usuario_id = u.id AND m.empresa_id = e.id
  );

-- Datos piloto sin dueño: se asignan a la empresa que corresponde para que el
-- aislamiento multi-tenant sea verificable (sin esto, RLS ocultaría el 100%).
UPDATE public.barcos
SET empresa_id = (SELECT id FROM public.empresas WHERE name = 'Marc')
WHERE empresa_id IS NULL;

UPDATE public.clientes
SET agency_id = (SELECT id FROM public.empresas WHERE name = 'IMA Club'),
    agencia_propietaria_id = (SELECT id FROM public.empresas WHERE name = 'IMA Club')
WHERE agencia_propietaria_id IS NULL;

UPDATE public.leads
SET agency_id = (SELECT id FROM public.empresas WHERE name = 'IMA Club')
WHERE agency_id IS NULL;

-- =============================================================================
-- 4. FUNCIONES DE AISLAMIENTO (esquema `private`, no expuesto por PostgREST)
-- =============================================================================
-- SECURITY DEFINER para poder leer `membresias`/`usuarios` sin recursión de RLS,
-- search_path vacío para evitar secuestro de esquemas y EXECUTE solo para
-- `authenticated` (ni `anon` ni `PUBLIC`).
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC;
REVOKE ALL ON SCHEMA private FROM anon;
GRANT USAGE ON SCHEMA private TO authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA private REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Usuario interno (public.usuarios.id) del token actual.
CREATE OR REPLACE FUNCTION private.mi_usuario_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT u.id
    FROM public.usuarios u
    WHERE u.auth_id = auth.uid()
    LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.autenticado()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
    SELECT auth.uid() IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION private.es_admin_plataforma()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.usuarios u
        WHERE u.auth_id = auth.uid()
          AND u.role = 'admin'::public.user_role
    );
$$;

-- Empresas donde el usuario tiene una membresía activa (v3 §4 #3).
CREATE OR REPLACE FUNCTION private.mis_empresas()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT m.empresa_id
    FROM public.membresias m
    WHERE m.activo = true
      AND m.usuario_id = private.mi_usuario_id();
$$;

CREATE OR REPLACE FUNCTION private.es_miembro(p_empresa_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT p_empresa_id IS NOT NULL
       AND EXISTS (
           SELECT 1
           FROM private.mis_empresas() AS e(empresa_id)
           WHERE e.empresa_id = p_empresa_id
       );
$$;

-- Compañeros de trabajo (mismas empresas activas).
CREATE OR REPLACE FUNCTION private.usuarios_de_mis_empresas()
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT DISTINCT m.usuario_id
    FROM public.membresias m
    WHERE m.activo = true
      AND m.empresa_id IN (
          SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
      );
$$;

-- Reserva visible por el lado empresa: armador dueño del barco o agencia de la propuesta.
CREATE OR REPLACE FUNCTION private.reserva_visible_empresa(p_reserva_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.reservas r
        LEFT JOIN public.barcos b ON b.id = r.boat_id
        LEFT JOIN public.propuestas p ON p.id = r.proposal_id
        WHERE r.id = p_reserva_id
          AND (
              private.es_admin_plataforma()
              OR private.es_miembro(b.empresa_id)
              OR private.es_miembro(p.agency_id)
          )
    );
$$;

-- Reserva asignada al trabajador autenticado (capitán, marinero, coordinador...).
CREATE OR REPLACE FUNCTION private.reserva_asignada(p_reserva_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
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
    );
$$;

CREATE OR REPLACE FUNCTION private.reserva_accesible(p_reserva_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT private.reserva_visible_empresa(p_reserva_id)
        OR private.reserva_asignada(p_reserva_id);
$$;

-- Propuesta visible: agencia dueña, armador del barco o admin de plataforma.
CREATE OR REPLACE FUNCTION private.propuesta_visible(p_propuesta_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.propuestas p
        LEFT JOIN public.barcos b ON b.id = p.boat_id
        WHERE p.id = p_propuesta_id
          AND (
              private.es_admin_plataforma()
              OR private.es_miembro(p.agency_id)
              OR private.es_miembro(b.empresa_id)
          )
    );
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated;

-- =============================================================================
-- 5. RLS ESTRICTO SEGÚN v3 §3.3
-- =============================================================================
-- 5.1 Se eliminan TODAS las políticas previas: varias eran `USING (true)` para
--     `anon` en clientes, leads, propuestas, conversaciones, mensajes y
--     notificaciones (fuga de datos entre empresas y a usuarios sin sesión).
DO $$
DECLARE
    p record;
BEGIN
    FOR p IN SELECT tablename, policyname FROM pg_policies WHERE schemaname = 'public' LOOP
        EXECUTE format('DROP POLICY %I ON public.%I', p.policyname, p.tablename);
    END LOOP;
END $$;

-- 5.2 Tablas de tenant con columna de empresa directa.
--     SELECT/INSERT/UPDATE/DELETE: admin de plataforma o miembro activo.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT * FROM (VALUES
            ('barcos',               'empresa_id'),
            ('franjas_horarias',     'empresa_id'),
            ('config_armador',       'empresa_id'),
            ('dias_libres',          'empresa_id'),
            ('politicas_cancelacion','empresa_id'),
            ('membresias',           'empresa_id'),
            ('clientes',             'agencia_propietaria_id'),
            ('leads',                'agency_id'),
            ('propuestas',           'agency_id'),
            ('productos_agencia',    'agencia_id')
        ) AS v(tabla, columna)
    LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING (private.es_admin_plataforma() OR private.es_miembro(%I))',
            t.tabla || '_tenant_select', t.tabla, t.columna);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(%I))',
            t.tabla || '_tenant_insert', t.tabla, t.columna);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING (private.es_admin_plataforma() OR private.es_miembro(%I)) WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(%I))',
            t.tabla || '_tenant_update', t.tabla, t.columna, t.columna);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR DELETE TO authenticated USING (private.es_admin_plataforma() OR private.es_miembro(%I))',
            t.tabla || '_tenant_delete', t.tabla, t.columna);
    END LOOP;
END $$;

-- Catálogo de franjas compartidas (filas sin empresa, según v3 §4 #8).
CREATE POLICY franjas_horarias_catalogo_select ON public.franjas_horarias
    FOR SELECT TO authenticated USING (empresa_id IS NULL);

-- 5.3 `clientes`: aislamiento estricto por agencia propietaria (v3 §3.3).
--     Una agencia NUNCA ve clientes de otra; el admin de plataforma sí.
--     El armador solo accede a los datos de cliente necesarios para operar su
--     reserva (vía `reservas`/`pasajeros`), nunca al CRM de la agencia.
COMMENT ON COLUMN public.clientes.agencia_propietaria_id IS
    'Agencia dueña del cliente. Base del aislamiento de v3 §3.3: una agencia nunca ve clientes de otra.';

-- 5.4 `propuestas`: el armador del barco puede ver las propuestas de su flota.
CREATE POLICY propuestas_armador_select ON public.propuestas
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.barcos b
        WHERE b.id = propuestas.boat_id AND private.es_miembro(b.empresa_id)
    ));

-- 5.5 `acuerdos_agencia`: visible para ambas partes del acuerdo.
CREATE POLICY acuerdos_agencia_select ON public.acuerdos_agencia
    FOR SELECT TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(armador_id) OR private.es_miembro(agencia_id));

CREATE POLICY acuerdos_agencia_insert ON public.acuerdos_agencia
    FOR INSERT TO authenticated
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(armador_id));

CREATE POLICY acuerdos_agencia_update ON public.acuerdos_agencia
    FOR UPDATE TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(armador_id) OR private.es_miembro(agencia_id))
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(armador_id) OR private.es_miembro(agencia_id));

CREATE POLICY acuerdos_agencia_delete ON public.acuerdos_agencia
    FOR DELETE TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(armador_id));

-- 5.6 `tarifas` y `disponibilidad`: pertenecen a la empresa del barco.
--     Ojo: `tarifas.boat_id` y `disponibilidad.barco_id` conviven en el esquema actual.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT * FROM (VALUES
            ('tarifas',       'boat_id'),
            ('disponibilidad','barco_id')
        ) AS v(tabla, columna)
    LOOP
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
            USING (private.es_admin_plataforma() OR EXISTS (
                SELECT 1 FROM public.barcos b
                WHERE b.id = public.%I.%I AND private.es_miembro(b.empresa_id)));
        $f$, t.tabla || '_tenant_select', t.tabla, t.tabla, t.columna);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
            WITH CHECK (private.es_admin_plataforma() OR EXISTS (
                SELECT 1 FROM public.barcos b
                WHERE b.id = public.%I.%I AND private.es_miembro(b.empresa_id)));
        $f$, t.tabla || '_tenant_insert', t.tabla, t.tabla, t.columna);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
            USING (private.es_admin_plataforma() OR EXISTS (
                SELECT 1 FROM public.barcos b
                WHERE b.id = public.%I.%I AND private.es_miembro(b.empresa_id)));
        $f$, t.tabla || '_tenant_update', t.tabla, t.tabla, t.columna);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
            USING (private.es_admin_plataforma() OR EXISTS (
                SELECT 1 FROM public.barcos b
                WHERE b.id = public.%I.%I AND private.es_miembro(b.empresa_id)));
        $f$, t.tabla || '_tenant_delete', t.tabla, t.tabla, t.columna);
    END LOOP;
END $$;

-- La agencia que bloqueó una franja debe poder verla.
CREATE POLICY disponibilidad_agencia_select ON public.disponibilidad
    FOR SELECT TO authenticated
    USING (agencia_reservada_id IN (
        SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
    ));

-- 5.7 `empresas`: cada empresa ve la suya; alta/baja solo admin de plataforma.
CREATE POLICY empresas_select ON public.empresas
    FOR SELECT TO authenticated
    USING (private.es_admin_plataforma() OR id IN (
        SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
    ));

CREATE POLICY empresas_insert ON public.empresas
    FOR INSERT TO authenticated WITH CHECK (private.es_admin_plataforma());

CREATE POLICY empresas_update ON public.empresas
    FOR UPDATE TO authenticated
    USING (private.es_admin_plataforma() OR id IN (
        SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
    ))
    WITH CHECK (private.es_admin_plataforma() OR id IN (
        SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
    ));

CREATE POLICY empresas_delete ON public.empresas
    FOR DELETE TO authenticated USING (private.es_admin_plataforma());

-- 5.8 `usuarios`: perfil propio, compañeros de empresa y admin de plataforma.
CREATE POLICY usuarios_select ON public.usuarios
    FOR SELECT TO authenticated
    USING (
        id = private.mi_usuario_id()
        OR private.es_admin_plataforma()
        OR id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id))
    );

CREATE POLICY usuarios_insert ON public.usuarios
    FOR INSERT TO authenticated WITH CHECK (private.es_admin_plataforma());

CREATE POLICY usuarios_update ON public.usuarios
    FOR UPDATE TO authenticated
    USING (
        id = private.mi_usuario_id()
        OR private.es_admin_plataforma()
        OR id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id))
    )
    WITH CHECK (
        id = private.mi_usuario_id()
        OR private.es_admin_plataforma()
        OR id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id))
    );

CREATE POLICY usuarios_delete ON public.usuarios
    FOR DELETE TO authenticated USING (private.es_admin_plataforma());

-- 5.9 Documentos y métodos de cobro del trabajador: propios o de la empresa.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN SELECT * FROM (VALUES ('documentos_trabajador'), ('metodos_cobro_trabajador')) AS v(tabla)
    LOOP
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
            USING (
                usuario_id = private.mi_usuario_id()
                OR private.es_admin_plataforma()
                OR usuario_id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id)));
        $f$, t.tabla || '_acceso_select', t.tabla);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
            WITH CHECK (
                usuario_id = private.mi_usuario_id()
                OR private.es_admin_plataforma()
                OR usuario_id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id)));
        $f$, t.tabla || '_acceso_insert', t.tabla);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
            USING (
                usuario_id = private.mi_usuario_id()
                OR private.es_admin_plataforma()
                OR usuario_id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id)));
        $f$, t.tabla || '_acceso_update', t.tabla);
        EXECUTE format($f$
            CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
            USING (
                usuario_id = private.mi_usuario_id()
                OR private.es_admin_plataforma()
                OR usuario_id IN (SELECT u.usuario_id FROM private.usuarios_de_mis_empresas() AS u(usuario_id)));
        $f$, t.tabla || '_acceso_delete', t.tabla);
    END LOOP;
END $$;

-- 5.10 `notificaciones`: solo su destinatario.
CREATE POLICY notificaciones_propias ON public.notificaciones
    FOR ALL TO authenticated
    USING (user_id = private.mi_usuario_id())
    WITH CHECK (user_id = private.mi_usuario_id());

-- 5.11 `propinas`: SOLO el capitán dueño de la propina (v3 §3.3 y §4 #29).
CREATE POLICY propinas_capitan ON public.propinas
    FOR ALL TO authenticated
    USING (capitan_id = private.mi_usuario_id())
    WITH CHECK (capitan_id = private.mi_usuario_id());

-- 5.12 `reservas`: empresa del barco, agencia de la propuesta o trabajador asignado.
CREATE POLICY reservas_acceso ON public.reservas
    FOR SELECT TO authenticated USING (private.reserva_accesible(id));

CREATE POLICY reservas_insert ON public.reservas
    FOR INSERT TO authenticated WITH CHECK (private.autenticado());

CREATE POLICY reservas_update ON public.reservas
    FOR UPDATE TO authenticated
    USING (private.reserva_accesible(id))
    WITH CHECK (private.reserva_accesible(id));

CREATE POLICY reservas_delete ON public.reservas
    FOR DELETE TO authenticated USING (private.reserva_visible_empresa(id));

-- 5.13 Líneas, pagos y comisiones: solo lado empresa.
--      El capitán no ve importes, comisiones ni márgenes (v3 §3.2).
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT * FROM (VALUES
            ('lineas_reserva', 'reserva_id'),
            ('pagos',          'reservation_id'),
            ('comisiones',     'reservation_id')
        ) AS v(tabla, columna)
    LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (private.reserva_visible_empresa(%I)) WITH CHECK (private.reserva_visible_empresa(%I))',
            t.tabla || '_empresa', t.tabla, t.columna, t.columna);
    END LOOP;
END $$;

-- La empresa cobradora de una línea también la ve (v3 §4 #17).
CREATE POLICY lineas_reserva_cobradora_select ON public.lineas_reserva
    FOR SELECT TO authenticated
    USING (empresa_cobradora_id IN (
        SELECT e.empresa_id FROM private.mis_empresas() AS e(empresa_id)
    ));

-- 5.14 Reembolsos: dependen del pago reembolsado.
CREATE POLICY reembolsos_empresa ON public.reembolsos
    FOR ALL TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.pagos g
        WHERE g.id = reembolsos.pago_id AND private.reserva_visible_empresa(g.reservation_id)
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM public.pagos g
        WHERE g.id = reembolsos.pago_id AND private.reserva_visible_empresa(g.reservation_id)
    ));

-- 5.15 Contenido operativo: empresa + trabajadores asignados a la reserva.
DO $$
DECLARE
    t record;
BEGIN
    FOR t IN
        SELECT * FROM (VALUES
            ('pasajeros',          'reservation_id'),
            ('asignaciones',       'reserva_id'),
            ('tareas',             'reservation_id'),
            ('cambios_operativos', 'reserva_id'),
            ('incidencias',        'reservation_id'),
            ('contratos',          'reservation_id')
        ) AS v(tabla, columna)
    LOOP
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (private.reserva_accesible(%I)) WITH CHECK (private.reserva_accesible(%I))',
            t.tabla || '_reserva', t.tabla, t.columna, t.columna);
    END LOOP;
END $$;

-- 5.16 Conversaciones y mensajes: solo si la propuesta es visible.
CREATE POLICY conversaciones_propuesta ON public.conversaciones
    FOR ALL TO authenticated
    USING (private.propuesta_visible(proposal_id))
    WITH CHECK (private.propuesta_visible(proposal_id));

CREATE POLICY mensajes_conversacion ON public.mensajes
    FOR ALL TO authenticated
    USING (EXISTS (
        SELECT 1 FROM public.conversaciones c
        WHERE c.id = mensajes.conversation_id AND private.propuesta_visible(c.proposal_id)
    ))
    WITH CHECK (EXISTS (
        SELECT 1 FROM public.conversaciones c
        WHERE c.id = mensajes.conversation_id AND private.propuesta_visible(c.proposal_id)
    ));

-- 5.17 Catálogo global sin `empresa_id` en el esquema actual.
--      Deuda Fase 0: `extras` debería tener `empresa_proveedora_id` (v3 §4 #23) y
--      `temporadas`/`publicaciones_marketing` su `empresa_id`.
CREATE POLICY extras_catalogo ON public.extras
    FOR ALL TO authenticated
    USING (private.autenticado())
    WITH CHECK (private.autenticado());

CREATE POLICY temporadas_catalogo ON public.temporadas
    FOR ALL TO authenticated
    USING (private.autenticado())
    WITH CHECK (private.autenticado());

CREATE POLICY publicaciones_marketing_acceso ON public.publicaciones_marketing
    FOR ALL TO authenticated
    USING (private.autenticado())
    WITH CHECK (private.autenticado());

-- 5.18 `config_plataforma`: lectura para todos los internos, escritura solo admin.
CREATE POLICY config_plataforma_select ON public.config_plataforma
    FOR SELECT TO authenticated USING (true);

CREATE POLICY config_plataforma_admin ON public.config_plataforma
    FOR ALL TO authenticated
    USING (private.es_admin_plataforma())
    WITH CHECK (private.es_admin_plataforma());

-- 5.19 `registro_auditoria`: solo lectura para admin. La escritura la realiza
--      `fn_registrar_auditoria()` (SECURITY DEFINER) desde los triggers.
CREATE POLICY registro_auditoria_admin_select ON public.registro_auditoria
    FOR SELECT TO authenticated USING (private.es_admin_plataforma());

-- =============================================================================
-- 6. ENDURECIMIENTO DE FUNCIONES
-- =============================================================================
-- 6.1 `handle_new_user()` apuntaba a `public.users` (tabla renombrada a
--     `usuarios` en 0001): el alta de usuarios estaba rota. Se corrige y blinda.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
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

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM anon;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM authenticated;

COMMENT ON FUNCTION public.handle_new_user() IS
    'Crea el perfil en public.usuarios al registrarse en auth.users (v3 §4 #2). Solo lo invoca el trigger de auth.';

-- 6.2 `rls_auto_enable()` (event trigger): no debe ser invocable por la API.
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM anon;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM authenticated;
ALTER FUNCTION public.rls_auto_enable() SET search_path = 'pg_catalog';

-- 6.3 `fn_registrar_auditoria()`: solo triggers, sin RPC público.
REVOKE ALL ON FUNCTION public.fn_registrar_auditoria() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.fn_registrar_auditoria() FROM anon;
REVOKE ALL ON FUNCTION public.fn_registrar_auditoria() FROM authenticated;

-- 6.4 La recarga del esquema en PostgREST se lanza al final de la migración.

-- =============================================================================
-- 7. BARCOS AUTORIZADOS A AGENCIAS (v3 §3.3: "Ver disponibilidad → 🔸 barcos autorizados")
-- =============================================================================
-- Una agencia ve el barco, sus tarifas y su disponibilidad solo si el armador
-- tiene un acuerdo activo que la autorice (flota completa o barcos concretos).
CREATE POLICY barcos_agencia_autorizada_select ON public.barcos
    FOR SELECT TO authenticated
    USING (empresa_id IS NOT NULL AND EXISTS (
        SELECT 1
        FROM public.acuerdos_agencia a
        WHERE a.armador_id = barcos.empresa_id
          AND private.es_miembro(a.agencia_id)
          AND (a.flota_completa OR barcos.id = ANY (a.barcos))
    ));

CREATE POLICY tarifas_agencia_autorizada_select ON public.tarifas
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1
        FROM public.barcos b
        JOIN public.acuerdos_agencia a ON a.armador_id = b.empresa_id
        WHERE b.id = tarifas.boat_id
          AND private.es_miembro(a.agencia_id)
          AND (a.flota_completa OR b.id = ANY (a.barcos))
    ));

CREATE POLICY disponibilidad_agencia_autorizada_select ON public.disponibilidad
    FOR SELECT TO authenticated
    USING (EXISTS (
        SELECT 1
        FROM public.barcos b
        JOIN public.acuerdos_agencia a ON a.armador_id = b.empresa_id
        WHERE b.id = disponibilidad.barco_id
          AND private.es_miembro(a.agencia_id)
          AND (a.flota_completa OR b.id = ANY (a.barcos))
    ));

NOTIFY pgrst, 'reload schema';






