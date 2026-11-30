-- =============================================================================
-- 0019_franjas_horarias_por_armador.sql — Fase 3 (Piloto IMA Club + Marc)
--
-- v3 §4 #8: `franjas_horarias` es configurable por empresa (`empresa_id`),
-- nunca fija en el código; `empresa_id IS NULL` sigue siendo el catálogo de
-- plataforma. Hasta ahora el armador no tenía ni pantalla ni acciones para
-- gestionar las suyas, y una agencia no podía leerlas.
--
-- Contenido:
--   1. Una misma empresa no puede repetir la misma clave (horario + nombre).
--   2. Índice de apoyo para ordenar por hora.
--   3. RLS: la agencia puede leer las franjas del armador con el que tiene
--      acuerdo (v3 §3.3 y §5.3), igual que `barcos_agencia_autorizada_select`.
-- =============================================================================

-- 1. Clave única por empresa (las globales ya tienen su índice parcial).
CREATE UNIQUE INDEX IF NOT EXISTS franjas_horarias_empresa_clave_key
    ON public.franjas_horarias (empresa_id, clave)
    WHERE empresa_id IS NOT NULL;

-- 2. Índice de apoyo para listar y ordenar las franjas de una empresa.
CREATE INDEX IF NOT EXISTS franjas_horarias_empresa_hora_idx
    ON public.franjas_horarias (empresa_id, hora_inicio);

COMMENT ON COLUMN public.franjas_horarias.clave IS
    'Clave exacta de la franja: `HH:MM-HH:MM (Nombre)`. Coincide con disponibilidad.clave_franja y es la que usa el motor de TBC.';

-- 3. Lectura para agencias con acuerdo con el armador.
DROP POLICY IF EXISTS franjas_horarias_agencia_autorizada_select ON public.franjas_horarias;

CREATE POLICY franjas_horarias_agencia_autorizada_select ON public.franjas_horarias
    FOR SELECT TO authenticated
    USING (
        empresa_id IS NOT NULL
        AND EXISTS (
            SELECT 1
            FROM public.acuerdos_agencia a
            WHERE a.armador_id = franjas_horarias.empresa_id
              AND private.es_miembro(a.agencia_id)
        )
    );

NOTIFY pgrst, 'reload schema';
