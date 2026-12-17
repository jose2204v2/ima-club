-- =============================================================================
-- 0046_galeria_vip_y_boton_whatsapp_agente.sql — Galería propia por barco del
-- agente VIP (Joel / IMA Club) y botón WhatsApp para toda agencia
--
-- Referencias: v3 §3.3 (aislamiento y permisos), §4 #7 (barcos) y §5.2
--              (propuesta personalizada al cliente).
--
-- Contexto:
--   * La galería base de cada barco (`barcos.imagenes`, del armador Marc) no se
--     toca: sigue siendo la fuente por defecto y nunca se sobrescribe.
--   * El agente VIP (agencia con `nivel_agente = 'vip'`) puede subir sus
--     **propias fotos** por barco, ordenar la selección final (propias + base)
--     y decidir cuáles se muestran. Eso vive en `public.agencia_barco_media`,
--     aislada por agencia con RLS estricto.
--   * `empresas.whatsapp_comercial` (0024) ya alimenta el botón `wa.me` de la
--     propuesta y de la captación pública. El helper de servidor cae a
--     `empresas.cliente_contacto_telefono` cuando una agencia (vip o simple) no
--     ha rellenado su WhatsApp comercial.
--
-- Tabla `public.agencia_barco_media`:
--   * `fotos_propias`: fotos que sube el agente VIP (bucket `barcos-media`,
--     carpeta `<auth.uid()>/…`).
--   * `seleccion_ordenada`: orden y subconjunto final de fotos (URLs propias o
--     base) que se pintan en la ficha PDF A4 y en el portal `/client/[id]` de
--     esa agencia. Vacía ⇒ se usan las fotos base del armador tal como hasta
--     ahora.
--
-- Idempotente: reaplicable sin duplicar tabla, índices ni políticas.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Galería propia del agente VIP por barco
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.agencia_barco_media (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    agencia_id uuid NOT NULL REFERENCES public.empresas (id) ON DELETE CASCADE,
    barco_id uuid NOT NULL REFERENCES public.barcos (id) ON DELETE CASCADE,
    fotos_propias text[] NOT NULL DEFAULT '{}'::text[],
    seleccion_ordenada text[] NOT NULL DEFAULT '{}'::text[],
    updated_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT agencia_barco_media_agencia_barco_key UNIQUE (agencia_id, barco_id)
);

CREATE INDEX IF NOT EXISTS agencia_barco_media_barco_idx
    ON public.agencia_barco_media (barco_id);

CREATE INDEX IF NOT EXISTS agencia_barco_media_agencia_idx
    ON public.agencia_barco_media (agencia_id);

COMMENT ON TABLE public.agencia_barco_media IS
    'Galería propia del agente VIP por barco (0046): fotos subidas por el agente y selección ordenada que sustituye a la galería base solo en su ficha PDF y su portal. La galería base del armador (`barcos.imagenes`) no se modifica nunca.';

COMMENT ON COLUMN public.agencia_barco_media.fotos_propias IS
    'Fotos propias subidas por el agente VIP (URLs públicas del bucket `barcos-media`, carpeta `<auth.uid()>/…`).';

COMMENT ON COLUMN public.agencia_barco_media.seleccion_ordenada IS
    'Orden y subconjunto final de fotos (propias o base del armador) que se pintan en la ficha PDF A4 y el portal de la agencia. Vacía ⇒ se usan las fotos base de `barcos.imagenes`.';

ALTER TABLE public.agencia_barco_media ENABLE ROW LEVEL SECURITY;

-- RLS estricto por tenant: solo los miembros activos de la agencia dueña de la
-- fila (más el admin de plataforma) pueden leerla o modificarla. El armador no
-- ve la galería ni las fotos propias de la agencia.
REVOKE ALL ON public.agencia_barco_media FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.agencia_barco_media TO authenticated;

DROP POLICY IF EXISTS agencia_barco_media_select ON public.agencia_barco_media;
CREATE POLICY agencia_barco_media_select
    ON public.agencia_barco_media
    FOR SELECT
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS agencia_barco_media_insert ON public.agencia_barco_media;
CREATE POLICY agencia_barco_media_insert
    ON public.agencia_barco_media
    FOR INSERT
    TO authenticated
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS agencia_barco_media_update ON public.agencia_barco_media;
CREATE POLICY agencia_barco_media_update
    ON public.agencia_barco_media
    FOR UPDATE
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id))
    WITH CHECK (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

DROP POLICY IF EXISTS agencia_barco_media_delete ON public.agencia_barco_media;
CREATE POLICY agencia_barco_media_delete
    ON public.agencia_barco_media
    FOR DELETE
    TO authenticated
    USING (private.es_admin_plataforma() OR private.es_miembro(agencia_id));

NOTIFY pgrst, 'reload schema';
