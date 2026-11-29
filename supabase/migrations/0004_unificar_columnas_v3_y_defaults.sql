-- Migración 0004: Unificación de columnas en español (v3 §4) + defaults de tenant
-- Versión: 2026-11-28
-- Referencias: v3 §3.3 (aislamiento), v3 §4 (modelo de datos) y CONTEXT.md §6.6
--
-- Contenido:
--   1. Función `private.mi_empresa_principal()` (empresa activa del usuario)
--   2. Renombrado a español snake_case de las columnas que quedaron en inglés
--   3. `empresas`: se conserva `nombre`/`tipos` y se elimina `type`
--   4. `clientes`: unificación de `agency_id` en `agencia_propietaria_id`
--   5. Defaults de tenant/capitán para que los INSERT pasen RLS sin ser admin
--   6. Índice único de `tarifas` para el `upsert` (barco+temporada+duración+ruta)
--   7. `extras.empresa_proveedora_id` (v3 §4 #23)
--   8. Recreación de las funciones `private` que citaban columnas renombradas
--
-- Todas las operaciones conservan los datos: se usan RENAME COLUMN (no DROP+ADD)
-- salvo en las columnas redundantes, donde primero se copian los datos.

-- =============================================================================
-- 1. FUNCIÓN: EMPRESA ACTIVA DEL USUARIO AUTENTICADO
-- =============================================================================
-- Devuelve la empresa "principal" del usuario autenticado a partir de sus
-- membresías activas (v3 §4 #3). Prioridad: agencia, luego armador, luego resto;
-- dentro de cada grupo, la membresía más antigua. Punto de partida único para
-- los defaults de tenant de la sección 5.
CREATE OR REPLACE FUNCTION private.mi_empresa_principal()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT m.empresa_id
    FROM public.membresias m
    JOIN public.empresas e ON e.id = m.empresa_id
    WHERE m.activo = true
      AND m.usuario_id = private.mi_usuario_id()
    ORDER BY
        CASE
            WHEN 'agencia' = ANY (COALESCE(e.tipos, '{}'::text[])) THEN 0
            WHEN 'armador' = ANY (COALESCE(e.tipos, '{}'::text[])) THEN 1
            ELSE 2
        END,
        m.created_at
    LIMIT 1;
$$;

COMMENT ON FUNCTION private.mi_empresa_principal() IS
    'Empresa activa (principal) del usuario autenticado según `membresias`. Default de las columnas de tenant (v3 §4).';

-- =============================================================================
-- 2. RENOMBRADOS A ESPAÑOL SNAKE_CASE (v3 §4)
-- =============================================================================
-- Idempotente: solo renombra si la columna vieja existe y la nueva no.
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('empresas',           'name',              'nombre'),
            ('barcos',             'description',       'descripcion'),
            ('barcos',             'images',            'imagenes'),
            ('clientes',           'first_name',        'nombre'),
            ('clientes',           'last_name',         'apellidos'),
            ('clientes',           'id_document',       'documento'),
            ('clientes',           'consent_gdpr',      'consentimiento_rgpd'),
            ('tarifas',            'boat_id',           'barco_id'),
            ('tarifas',            'season_id',         'temporada_id'),
            ('tarifas',            'duration_hours',    'duracion_horas'),
            ('reservas',           'boat_id',           'barco_id'),
            ('reservas',           'date',              'fecha'),
            ('reservas',           'time_slot',         'clave_franja'),
            ('propuestas',         'boat_id',           'barco_id'),
            ('propuestas',         'date',              'fecha'),
            ('propuestas',         'time_slot',         'clave_franja'),
            ('propuestas',         'agency_id',         'agencia_id'),
            ('leads',              'agency_id',         'agencia_id'),
            ('pagos',              'reservation_id',    'reserva_id'),
            ('pasajeros',          'reservation_id',    'reserva_id'),
            ('propinas',           'reservation_id',    'reserva_id'),
            ('propinas',           'amount',            'importe'),
            ('propinas',           'notes',             'notas'),
            ('conversaciones',     'proposal_id',       'propuesta_id'),
            ('mensajes',           'conversation_id',   'conversacion_id'),
            ('notificaciones',     'user_id',           'usuario_id'),
            ('comisiones',         'reservation_id',    'reserva_id'),
            ('comisiones',         'percentage',        'porcentaje')
        ) AS v(tabla, vieja, nueva)
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = r.tabla AND column_name = r.vieja
        ) AND NOT EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = r.tabla AND column_name = r.nueva
        ) THEN
            EXECUTE format('ALTER TABLE public.%I RENAME COLUMN %I TO %I', r.tabla, r.vieja, r.nueva);
            RAISE NOTICE 'Renombrada %.% -> %', r.tabla, r.vieja, r.nueva;
        END IF;
    END LOOP;
END $$;

-- =============================================================================
-- 3. `empresas`: datos de `type` a `tipos` y eliminación del redundante `type`
-- =============================================================================
-- v3 §4 #1 pide `nombre` y `tipos[]`. El esquema arrastraba `name`/`type` de v2;
-- `name` ya se ha renombrado a `nombre` en la sección 2. Aquí se vierte el valor
-- de `type` en `tipos` (mapeando `proveedor` -> `proveedor_servicios`, el valor
-- admitido por el CHECK de `tipos`) antes de eliminar la columna.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'empresas' AND column_name = 'type'
    ) THEN
        UPDATE public.empresas
        SET tipos = ARRAY[
                CASE WHEN type = 'proveedor' THEN 'proveedor_servicios' ELSE type END
            ]
        WHERE (tipos IS NULL OR cardinality(tipos) = 0)
          AND type IS NOT NULL;

        UPDATE public.empresas
        SET tipos = array_replace(tipos, 'proveedor', 'proveedor_servicios')
        WHERE 'proveedor' = ANY (tipos);

        ALTER TABLE public.empresas DROP COLUMN type;  -- arrastra companies_type_check
        RAISE NOTICE 'empresas.type eliminada (datos migrados a tipos)';
    END IF;
END $$;

-- =============================================================================
-- 4. `clientes`: unificación de `agency_id` en `agencia_propietaria_id`
-- =============================================================================
-- v3 §3.3 y §4 #6 solo contemplan `agencia_propietaria_id`. Si conviven ambas,
-- se copian los datos que falten y se elimina la vieja.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'clientes' AND column_name = 'agency_id'
    ) THEN
        UPDATE public.clientes
        SET agencia_propietaria_id = agency_id
        WHERE agencia_propietaria_id IS NULL
          AND agency_id IS NOT NULL;

        ALTER TABLE public.clientes DROP COLUMN agency_id;  -- arrastra clients_agency_id_fkey
        RAISE NOTICE 'clientes.agency_id unificada en agencia_propietaria_id';
    END IF;
END $$;

-- =============================================================================
-- 5. DEFAULTS DE TENANT Y DE CAPITÁN
-- =============================================================================
-- Bajo RLS estricto, un INSERT que no envía la columna de tenant falla si el
-- usuario no es admin de plataforma. El default rellena la empresa activa del
-- usuario para que la UI no tenga que conocerla (CONTEXT.md §6.6).
DO $$
DECLARE
    r record;
BEGIN
    FOR r IN
        SELECT * FROM (VALUES
            ('clientes',     'agencia_propietaria_id', 'private.mi_empresa_principal()'),
            ('propuestas',   'agencia_id',             'private.mi_empresa_principal()'),
            ('leads',        'agencia_id',             'private.mi_empresa_principal()'),
            ('barcos',       'empresa_id',             'private.mi_empresa_principal()'),
            ('propinas',     'capitan_id',             'private.mi_usuario_id()')
        ) AS v(tabla, columna, default_expr)
    LOOP
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = r.tabla AND column_name = r.columna
        ) THEN
            EXECUTE format(
                'ALTER TABLE public.%I ALTER COLUMN %I SET DEFAULT %s',
                r.tabla, r.columna, r.default_expr
            );
            RAISE NOTICE 'Default % aplicado a %.%', r.default_expr, r.tabla, r.columna;
        END IF;
    END LOOP;
END $$;

-- =============================================================================
-- 6. `tarifas`: índice único del `upsert` (barco + temporada + duración + ruta)
-- =============================================================================
-- La pantalla de Tarifas hace `upsert(..., onConflict: 'barco_id, temporada_id,
-- duracion_horas, route')`. Sin un único con esas columnas, el upsert duplica.
-- `rates_unique_key` ya existía con las columnas antiguas: al renombrarlas en la
-- sección 2 pasa a cubrir exactamente esta combinación. Se asegura además que
-- `route` no sea nulo (un NULL rompería la unicidad en PostgreSQL).
UPDATE public.tarifas SET route = 'Estándar' WHERE route IS NULL;
ALTER TABLE public.tarifas ALTER COLUMN route SET NOT NULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conrelid = 'public.tarifas'::regclass
          AND conname = 'rates_unique_key'
          AND contype = 'u'
    ) THEN
        CREATE UNIQUE INDEX IF NOT EXISTS tarifas_barco_temporada_duracion_route_key
            ON public.tarifas (barco_id, temporada_id, duracion_horas, route);
        RAISE NOTICE 'Creado índice único de tarifas (barco_id, temporada_id, duracion_horas, route)';
    END IF;
END $$;

-- =============================================================================
-- 7. `extras.empresa_proveedora_id` (v3 §4 #23)
-- =============================================================================
ALTER TABLE public.extras
    ADD COLUMN IF NOT EXISTS empresa_proveedora_id uuid REFERENCES public.empresas(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS extras_empresa_proveedora_id_idx
    ON public.extras (empresa_proveedora_id);

COMMENT ON COLUMN public.extras.empresa_proveedora_id IS
    'Empresa proveedora del servicio (v3 §4 #23). NULL = extra global de plataforma.';

-- =============================================================================
-- 8. FUNCIONES `private` QUE CITABAN COLUMNAS RENOMBRADAS
-- =============================================================================
-- El cuerpo de una función SQL se guarda como texto: RENAME COLUMN no lo
-- actualiza. Se recrean con los nombres nuevos (mismas firmas y privilegios).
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
        LEFT JOIN public.barcos b ON b.id = r.barco_id
        LEFT JOIN public.propuestas p ON p.id = r.proposal_id
        WHERE r.id = p_reserva_id
          AND (
              private.es_admin_plataforma()
              OR private.es_miembro(b.empresa_id)
              OR private.es_miembro(p.agencia_id)
          )
    );
$$;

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
        LEFT JOIN public.barcos b ON b.id = p.barco_id
        WHERE p.id = p_propuesta_id
          AND (
              private.es_admin_plataforma()
              OR private.es_miembro(p.agencia_id)
              OR private.es_miembro(b.empresa_id)
          )
    );
$$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA private FROM anon;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA private TO authenticated;

-- =============================================================================
-- 9. COMENTARIOS DE DOCUMENTACIÓN
-- =============================================================================
COMMENT ON COLUMN public.clientes.agencia_propietaria_id IS
    'Agencia dueña del cliente (v3 §4 #6). Default: empresa activa del usuario. Aislamiento de v3 §3.3.';
COMMENT ON COLUMN public.propuestas.agencia_id IS
    'Agencia que emite la propuesta (v3 §4 #14). Default: empresa activa del usuario.';
COMMENT ON COLUMN public.leads.agencia_id IS
    'Agencia dueña del lead (v3 §4 #13). Default: empresa activa del usuario.';
COMMENT ON COLUMN public.barcos.empresa_id IS
    'Empresa (armador) dueña del barco (v3 §4 #7). Default: empresa activa del usuario.';
COMMENT ON COLUMN public.propinas.capitan_id IS
    'Capitán al que pertenece la propina (v3 §4 #29). Default: usuario autenticado.';
COMMENT ON COLUMN public.propinas.importe IS 'Importe de la propina (antes `amount`).';
COMMENT ON COLUMN public.propinas.notas IS 'Notas de la propina (antes `notes`).';

NOTIFY pgrst, 'reload schema';
