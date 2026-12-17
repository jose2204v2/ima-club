-- =============================================================================
-- 0050 · Canales externos: bloqueo temporal TBC por API (IMA Club y terceros)
-- =============================================================================
-- El webhook `POST /api/canales/reservas` pasa a aceptar tres estados:
--   confirmada · tbc · cancelada
-- y un `expira_el` opcional (ISO 8601). Un TBC mantiene la franja retenida en
-- `disponibilidad` (`estado = 'tbc'`, `expires_at`, `reserva_externa_id`) hasta
-- que el canal confirma, cancela o vence la retención.
--
-- Aquí:
--   1. `reservas_externas.expira_el timestamptz` (nullable): vencimiento del TBC.
--   2. CHECK de `estado` ampliado con `'tbc'`.
--   3. Índice parcial para localizar los TBC caducados.
--   4. `public.liberar_tbc_externas_expiradas()`: libera los bloqueos de los TBC
--      vencidos (libera `disponibilidad`, marca la reserva `cancelada` y deja
--      constancia en `movimientos_historial`), programada cada minuto con
--      `pg_cron` (job `liberar-tbc-externas-cada-minuto`), igual que
--      `liberar-tbc-expirados-cada-minuto` (0018) para los TBC de agencia.
--
-- Idempotente: reejecutable sin efectos colaterales.
-- =============================================================================

ALTER TABLE public.reservas_externas
  ADD COLUMN IF NOT EXISTS expira_el timestamptz;

ALTER TABLE public.reservas_externas
  DROP CONSTRAINT IF EXISTS reservas_externas_estado_check;

ALTER TABLE public.reservas_externas
  ADD CONSTRAINT reservas_externas_estado_check
  CHECK (estado IN ('confirmada', 'cancelada', 'tbc'));

CREATE INDEX IF NOT EXISTS idx_reservas_externas_tbc_expira
  ON public.reservas_externas (expira_el)
  WHERE estado = 'tbc';

COMMENT ON COLUMN public.reservas_externas.expira_el IS
  '0050: vencimiento del bloqueo temporal TBC recibido por el webhook de canales (NULL en confirmadas/canceladas).';

-- Libera los TBC externos vencidos: borra sus franjas en `disponibilidad`,
-- marca la reserva externa como cancelada y registra el movimiento.
CREATE OR REPLACE FUNCTION public.liberar_tbc_externas_expiradas()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reg record;
  v_franjas integer := 0;
  v_total integer := 0;
BEGIN
  FOR v_reg IN
    SELECT r.id, r.empresa_id, r.plataforma, r.uid_externo,
           r.fecha_inicio, r.fecha_fin, b.nombre AS barco_nombre
      FROM public.reservas_externas r
      JOIN public.barcos b ON b.id = r.barco_id
     WHERE r.estado = 'tbc'
       AND r.expira_el IS NOT NULL
       AND r.expira_el < now()
  LOOP
    DELETE FROM public.disponibilidad
     WHERE reserva_externa_id = v_reg.id
       AND estado = 'tbc';
    GET DIAGNOSTICS v_franjas = ROW_COUNT;

    UPDATE public.reservas_externas
       SET estado = 'cancelada', updated_at = now()
     WHERE id = v_reg.id;

    INSERT INTO public.movimientos_historial
      (armador_id, categoria, titulo, detalle, actor_nombre)
    VALUES (
      v_reg.empresa_id,
      'cancelacion',
      'TBC externo caducado · ' || coalesce(nullif(v_reg.plataforma, ''), 'Canal externo'),
      format(
        'Barco %s · %s → %s · uid %s · %s franja(s) liberada(s) al vencer la retención TBC del canal.',
        v_reg.barco_nombre,
        to_char(v_reg.fecha_inicio, 'DD/MM/YYYY'),
        to_char(v_reg.fecha_fin, 'DD/MM/YYYY'),
        v_reg.uid_externo,
        v_franjas
      ),
      coalesce(nullif(v_reg.plataforma, ''), 'Canal externo')
    );

    v_total := v_total + 1;
  END LOOP;

  RETURN v_total;
END;
$$;

REVOKE ALL ON FUNCTION public.liberar_tbc_externas_expiradas() FROM PUBLIC, anon, authenticated;

COMMENT ON FUNCTION public.liberar_tbc_externas_expiradas() IS
  '0050: libera los bloqueos TBC de reservas_externas vencidos (disponibilidad + estado cancelada + movimiento). Job pg_cron cada minuto.';

DO $$
BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'liberar-tbc-externas-cada-minuto';
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'liberar-tbc-externas-cada-minuto: no habia job previo que desprogramar (%).', SQLERRM;
END $$;

SELECT cron.schedule(
  'liberar-tbc-externas-cada-minuto',
  '* * * * *',
  'SELECT public.liberar_tbc_externas_expiradas();'
);

NOTIFY pgrst, 'reload schema';
