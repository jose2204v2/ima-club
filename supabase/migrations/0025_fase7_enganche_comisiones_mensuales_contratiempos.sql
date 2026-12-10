-- =============================================================================
-- 0025_fase7_enganche_comisiones_mensuales_contratiempos.sql — Bloque 2
--
-- Referencias: v3 §3.3 (aislamiento), §7 (comisiones y liquidaciones),
--              §8 (cancelaciones y fuerza mayor) y §10 (incidencias).
--
-- Contenido:
--   1. `incidencias.cliente_id` + `incidencias.resolucion` (contratiempos
--      formales ligados a reserva y cliente) con su check de `tipo` ampliado,
--      índice por cliente, backfill histórico y trigger que copia
--      `reservas.cliente_id`.
--   2. `comisiones.declarada_por_agencia`: la agencia puede declarar el cobro
--      cuando el armador liquidó lo debido.
--   3. `public.comisiones_ledger()`: libro de comisiones con nombres resueltos
--      (armador, agencia, barco y cliente) **sin mezclar cuentas entre
--      armadores**: solo devuelve las reservas que el usuario puede ver y el
--      nombre del cliente solo se expone a la agencia dueña.
--
-- Es idempotente: se puede reaplicar sin duplicar columnas, índices, trigger
-- ni funciones.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Contratiempos ligados a reserva y cliente
-- -----------------------------------------------------------------------------
ALTER TABLE public.incidencias
    ADD COLUMN IF NOT EXISTS cliente_id uuid REFERENCES public.clientes (id) ON DELETE SET NULL;

ALTER TABLE public.incidencias
    ADD COLUMN IF NOT EXISTS resolucion text NOT NULL DEFAULT 'pendiente';

-- Tipos formales de contratiempo (§8 y §10): se añade `no_show`.
ALTER TABLE public.incidencias DROP CONSTRAINT IF EXISTS incidencias_tipo_check;
ALTER TABLE public.incidencias
    ADD CONSTRAINT incidencias_tipo_check
    CHECK (tipo IN ('meteorologia', 'no_show', 'averia', 'retraso_cliente', 'otro'));

ALTER TABLE public.incidencias DROP CONSTRAINT IF EXISTS incidencias_resolucion_check;
ALTER TABLE public.incidencias
    ADD CONSTRAINT incidencias_resolucion_check
    CHECK (
        resolucion IN (
            'reprogramada',
            'reembolso_fuerza_mayor',
            'sin_reembolso_noshow',
            'penalizacion',
            'pendiente'
        )
    );

CREATE INDEX IF NOT EXISTS incidencias_cliente_idx
    ON public.incidencias (cliente_id);

COMMENT ON COLUMN public.incidencias.cliente_id IS
    'Cliente afectado por el contratiempo. Se rellena solo desde reservas.cliente_id (trigger), para poder avisar de un No-Show o una meteorología en su historial.';

COMMENT ON COLUMN public.incidencias.resolucion IS
    'Resolución pactada del contratiempo: reprogramada, reembolso_fuerza_mayor, sin_reembolso_noshow, penalizacion o pendiente.';

COMMENT ON COLUMN public.incidencias.tipo IS
    'Tipo de contratiempo: meteorologia, no_show, averia, retraso_cliente u otro.';

-- Trigger: toda incidencia con reserva hereda el cliente de la reserva.
CREATE OR REPLACE FUNCTION private.incidencias_cliente_desde_reserva()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF NEW.cliente_id IS NULL AND NEW.reservation_id IS NOT NULL THEN
        SELECT r.cliente_id
          INTO NEW.cliente_id
          FROM public.reservas r
         WHERE r.id = NEW.reservation_id;
    END IF;

    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.incidencias_cliente_desde_reserva() FROM public;

DROP TRIGGER IF EXISTS incidencias_cliente_reserva_bi ON public.incidencias;
CREATE TRIGGER incidencias_cliente_reserva_bi
    BEFORE INSERT OR UPDATE OF reservation_id ON public.incidencias
    FOR EACH ROW
    EXECUTE FUNCTION private.incidencias_cliente_desde_reserva();

-- Backfill de las incidencias históricas.
UPDATE public.incidencias i
   SET cliente_id = r.cliente_id
  FROM public.reservas r
 WHERE i.reservation_id = r.id
   AND i.cliente_id IS NULL;

-- -----------------------------------------------------------------------------
-- 2. La agencia puede declarar el cobro de la comisión
-- -----------------------------------------------------------------------------
ALTER TABLE public.comisiones
    ADD COLUMN IF NOT EXISTS declarada_por_agencia boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.comisiones.declarada_por_agencia IS
    'La agencia declaró el cobro de la comisión (el armador le pagó lo debido) aunque el armador no lo hubiera marcado en la plataforma (v3 §7).';

-- -----------------------------------------------------------------------------
-- 3. Libro de comisiones con nombres resueltos
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.comisiones_ledger()
RETURNS TABLE (
    comision_id uuid,
    reserva_id uuid,
    estado text,
    porcentaje numeric,
    base_amount numeric,
    commission_amount numeric,
    creada_el timestamptz,
    pagada_el timestamptz,
    confirmada_el timestamptz,
    referencia text,
    declarada_por_agencia boolean,
    owner_id uuid,
    owner_nombre text,
    agency_id uuid,
    agency_nombre text,
    barco_nombre text,
    fecha_charter date,
    clave_franja text,
    cliente_nombre text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT
        c.id,
        c.reserva_id,
        c.estado,
        c.porcentaje,
        c.base_amount,
        c.commission_amount,
        c.created_at,
        c.pagada_el,
        c.confirmada_el,
        c.referencia,
        c.declarada_por_agencia,
        c.owner_id,
        own.nombre,
        c.agency_id,
        ag.nombre,
        b.nombre,
        r.fecha,
        r.clave_franja,
        CASE
            WHEN private.es_miembro(c.agency_id) OR private.es_admin_plataforma()
                THEN NULLIF(btrim(concat_ws(' ', cl.nombre, cl.apellidos)), '')
            ELSE NULL
        END
    FROM public.comisiones c
    LEFT JOIN public.reservas r ON r.id = c.reserva_id
    LEFT JOIN public.empresas own ON own.id = c.owner_id
    LEFT JOIN public.empresas ag ON ag.id = c.agency_id
    LEFT JOIN public.barcos b ON b.id = r.barco_id
    LEFT JOIN public.clientes cl ON cl.id = r.cliente_id
    WHERE private.reserva_visible_empresa(c.reserva_id)
    ORDER BY r.fecha DESC NULLS LAST, c.created_at DESC;
$$;

REVOKE ALL ON FUNCTION public.comisiones_ledger() FROM public;
REVOKE ALL ON FUNCTION public.comisiones_ledger() FROM anon;
GRANT EXECUTE ON FUNCTION public.comisiones_ledger() TO authenticated;

COMMENT ON FUNCTION public.comisiones_ledger() IS
    'Libro de comisiones visible para el armador y la agencia de cada reserva (v3 §7). Devuelve nombres resueltos para poder agrupar por armador y mes sin mezclar cuentas; el nombre del cliente solo se expone a la agencia dueña.';

NOTIFY pgrst, 'reload schema';
