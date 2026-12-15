-- THE TRIBE (Bloque A): cerebro mono-armador de Marc.
-- 0033: nivel de agente VIP/simple y tripulación múltiple por salida.
--
-- - empresas.nivel_agente: solo relevante para empresas de tipo 'agencia'.
--   Joel / IMA Club es 'vip'; los agentes externos creados por Marc son
--   'simple' (menú esencial). Marc, como armador mono, no usa este nivel.
-- - reserva_tripulacion: capitán principal + tripulantes adicionales
--   (marinero / azafata / otro) por reserva, con UNIQUE(reserva_id, usuario_id).
-- - Backfill histórico desde reservas.assigned_captain_id (uuid); la columna
--   'capitan_id' no existe en public.reservas.
-- Este fichero reproduce lo aplicado vía MCP; 0034 afina RPC/RLS y 0035
-- corrige la autorización por puesto y amplía reserva_asignada.

ALTER TABLE public.empresas
    ADD COLUMN IF NOT EXISTS nivel_agente text NOT NULL DEFAULT 'simple'
        CHECK (nivel_agente IN ('vip', 'simple'));

COMMENT ON COLUMN public.empresas.nivel_agente IS
    'THE TRIBE: nivel de agente (vip = Joel/IMA Club completo; simple = agente externo de Marc, menú esencial).';

CREATE TABLE IF NOT EXISTS public.reserva_tripulacion (
    id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    reserva_id    uuid NOT NULL REFERENCES public.reservas(id) ON DELETE CASCADE,
    usuario_id    uuid NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
    rol_en_salida text NOT NULL DEFAULT 'capitan'
        CHECK (rol_en_salida IN ('capitan', 'marinero', 'azafata', 'otro')),
    created_at    timestamptz NOT NULL DEFAULT now(),
    UNIQUE (reserva_id, usuario_id)
);

COMMENT ON TABLE public.reserva_tripulacion IS
    'THE TRIBE: tripulación asignada a cada salida (capitán + adicionales).';

ALTER TABLE public.reserva_tripulacion ENABLE ROW LEVEL SECURITY;

INSERT INTO public.reserva_tripulacion (reserva_id, usuario_id, rol_en_salida)
SELECT r.id, r.assigned_captain_id, 'capitan'
FROM public.reservas r
WHERE r.assigned_captain_id IS NOT NULL
ON CONFLICT (reserva_id, usuario_id) DO NOTHING;

-- Estado inicial de políticas (afinado en 0034/0035; se conservan aquí los
-- nombres históricos para que el historial sea reproducible).
DROP POLICY IF EXISTS "Company members can read assignments for their reservations" ON public.reserva_tripulacion;
DROP POLICY IF EXISTS "Users can read own assignments" ON public.reserva_tripulacion;

CREATE POLICY "Company members can read assignments for their reservations"
    ON public.reserva_tripulacion FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.membresias m
            WHERE m.usuario_id = auth.uid()
              AND m.empresa_id IN (
                  SELECT b.empresa_id FROM public.barcos b WHERE b.id = reserva_tripulacion.reserva_id
              )
        )
    );

CREATE POLICY "Users can read own assignments"
    ON public.reserva_tripulacion FOR SELECT TO authenticated
    USING (usuario_id = auth.uid());
