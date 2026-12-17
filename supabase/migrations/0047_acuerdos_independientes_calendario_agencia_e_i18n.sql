-- 0047 · Acuerdos firmables por agencia, calendario de disponibilidad para
--        agencias (broker) y textos EN del interior.
--
-- * `acuerdos_agencia` suma condiciones libres, firma de ambas partes
--   (armador y agencia) y el permiso `puede_cobrar_deposito` (el broker solo
--   puede declarar depósitos si su acuerdo firmado se lo permite).
-- * Las columnas de firma solo las escribe el servidor (`service_role`): la
--   policy `acuerdos_agencia_update` deja actualizar a la agencia, así que un
--   trigger BEFORE INSERT/UPDATE bloquea cualquier cambio de firma hecho con
--   el JWT del usuario.
-- * `reservar_tbc` exige que el acuerdo que cubre el barco esté firmado por
--   armador y agencia: es la puerta de entrada de todo TBC (propuestas y
--   calendario).

begin;

alter table public.acuerdos_agencia
  add column if not exists puede_cobrar_deposito boolean not null default false,
  add column if not exists condiciones_texto text,
  add column if not exists firmado_armador_el timestamptz,
  add column if not exists firmado_armador_nombre text,
  add column if not exists firmado_agencia_el timestamptz,
  add column if not exists firmado_agencia_nombre text;

comment on column public.acuerdos_agencia.puede_cobrar_deposito is
  'Si es true, la agencia (broker) puede declarar depósitos cobrados en reservas cubiertas por este acuerdo.';
comment on column public.acuerdos_agencia.condiciones_texto is
  'Condiciones libres del acuerdo redactadas por el armador (se muestran a la agencia antes de firmar).';
comment on column public.acuerdos_agencia.firmado_armador_el is
  'Momento en que el armador firmó las condiciones (solo servidor).';
comment on column public.acuerdos_agencia.firmado_agencia_el is
  'Momento en que la agencia firmó las condiciones (solo servidor).';

-- Las firmas nunca se escriben desde el navegador: la agencia tiene policy de
-- UPDATE sobre su acuerdo, así que sin este trigger podría marcarse firmada.
create or replace function private.proteger_firmas_acuerdo()
returns trigger
language plpgsql
set search_path to ''
as $$
begin
  if auth.role() is distinct from 'service_role' and current_user is distinct from 'service_role' then
    if tg_op = 'INSERT' then
      if new.firmado_armador_el is not null
         or new.firmado_armador_nombre is not null
         or new.firmado_agencia_el is not null
         or new.firmado_agencia_nombre is not null then
        raise exception 'Las firmas del acuerdo solo pueden registrarse desde el servidor'
          using errcode = '42501';
      end if;
    elsif new.firmado_armador_el is distinct from old.firmado_armador_el
       or new.firmado_armador_nombre is distinct from old.firmado_armador_nombre
       or new.firmado_agencia_el is distinct from old.firmado_agencia_el
       or new.firmado_agencia_nombre is distinct from old.firmado_agencia_nombre then
      raise exception 'Las firmas del acuerdo solo pueden registrarse desde el servidor'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_proteger_firmas_acuerdo on public.acuerdos_agencia;
create trigger trg_proteger_firmas_acuerdo
  before insert or update on public.acuerdos_agencia
  for each row execute function private.proteger_firmas_acuerdo();

-- TBC con acuerdo firmado: mismo cuerpo que la versión anterior más la puerta
-- de firma. El armador y el admin siguen exentos (bloquean su propia flota).
create or replace function public.reservar_tbc(p_barco_id uuid, p_fecha date, p_clave_franja text, p_agencia_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(disponibilidad_id uuid, expira_el timestamp with time zone, minutos_tbc integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
    v_hoy date := (now() AT TIME ZONE 'Europe/Madrid')::date;
    v_agencia uuid := COALESCE(p_agencia_id, private.mi_empresa_principal());
    v_armador uuid;
    v_minutos integer;
    v_franja_id uuid;
    v_inicio time;
    v_fin time;
    v_conflicto record;
    v_id uuid;
    v_expira timestamptz;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
    END IF;

    IF p_barco_id IS NULL OR p_fecha IS NULL
       OR p_clave_franja IS NULL OR length(btrim(p_clave_franja)) = 0 THEN
        RAISE EXCEPTION 'Barco, fecha y franja son obligatorios' USING ERRCODE = '22023';
    END IF;

    IF v_agencia IS NULL THEN
        RAISE EXCEPTION 'El usuario no tiene una empresa activa' USING ERRCODE = '42501';
    END IF;

    IF p_fecha < v_hoy THEN
        RAISE EXCEPTION 'No se puede bloquear una fecha pasada (%)', p_fecha USING ERRCODE = '22007';
    END IF;

    SELECT b.empresa_id INTO v_armador
    FROM public.barcos b
    WHERE b.id = p_barco_id;

    IF v_armador IS NULL THEN
        RAISE EXCEPTION 'El barco % no existe o no tiene armador', p_barco_id USING ERRCODE = 'P0002';
    END IF;

    IF NOT (
        private.es_admin_plataforma()
        OR private.es_miembro(v_armador)
        OR private.es_miembro(v_agencia)
    ) THEN
        RAISE EXCEPTION 'Sin permiso sobre el barco %', p_barco_id USING ERRCODE = '42501';
    END IF;

    IF NOT (private.es_admin_plataforma() OR private.es_miembro(v_armador)) THEN
        IF NOT EXISTS (
            SELECT 1
            FROM public.acuerdos_agencia a
            WHERE a.armador_id = v_armador
              AND a.agencia_id = v_agencia
              AND (a.flota_completa OR p_barco_id = ANY (COALESCE(a.barcos, '{}'::uuid[])))
        ) THEN
            RAISE EXCEPTION 'La agencia no tiene acuerdo para el barco %', p_barco_id USING ERRCODE = '42501';
        END IF;

        -- 0047: acuerdo firmable. Sin firma del armador y de la agencia no se
        -- pueden retener franjas en TBC.
        IF NOT EXISTS (
            SELECT 1
            FROM public.acuerdos_agencia a
            WHERE a.armador_id = v_armador
              AND a.agencia_id = v_agencia
              AND (a.flota_completa OR p_barco_id = ANY (COALESCE(a.barcos, '{}'::uuid[])))
              AND a.firmado_armador_el IS NOT NULL
              AND a.firmado_agencia_el IS NOT NULL
        ) THEN
            RAISE EXCEPTION 'Acuerdo pendiente de firma: la agencia y el armador deben firmar el acuerdo antes de retener franjas en TBC'
                USING ERRCODE = '42501';
        END IF;
    END IF;

    PERFORM pg_advisory_xact_lock(
        hashtextextended(p_barco_id::text || ':' || p_fecha::text, 0)
    );

    PERFORM public.liberar_tbc_expirados();

    SELECT f.id, f.hora_inicio, f.hora_fin
    INTO v_franja_id, v_inicio, v_fin
    FROM public.franjas_horarias f
    WHERE f.clave = p_clave_franja
    ORDER BY f.empresa_id NULLS FIRST
    LIMIT 1;

    IF v_inicio IS NULL THEN
        RAISE EXCEPTION 'La franja % no está configurada en franjas_horarias', p_clave_franja USING ERRCODE = 'P0002';
    END IF;

    SELECT c.minutos_tbc INTO v_minutos
    FROM public.config_armador c
    WHERE c.empresa_id = v_armador;

    IF v_minutos IS NULL OR v_minutos <= 0 THEN
        RAISE EXCEPTION 'El armador del barco no tiene config_armador.minutos_tbc'
            USING ERRCODE = 'P0002';
    END IF;

    SELECT d.id, d.clave_franja, d.estado
    INTO v_conflicto
    FROM public.disponibilidad d
    WHERE d.barco_id = p_barco_id
      AND d.fecha = p_fecha
      AND d.estado <> 'disponible'
      AND (d.expires_at IS NULL OR d.expires_at > now())
      AND NOT (
          d.estado = 'tbc'
          AND d.clave_franja = p_clave_franja
          AND d.agencia_reservada_id = v_agencia
      )
      AND (
          d.clave_franja = p_clave_franja
          OR EXISTS (
              SELECT 1
              FROM public.franjas_horarias f2
              WHERE f2.clave = d.clave_franja
                AND f2.hora_inicio < v_fin
                AND v_inicio < f2.hora_fin
          )
      )
    ORDER BY (d.clave_franja = p_clave_franja) DESC
    LIMIT 1;

    IF FOUND THEN
        RAISE EXCEPTION 'Franja no disponible: % está en estado %',
            v_conflicto.clave_franja, v_conflicto.estado
            USING ERRCODE = '23P01';
    END IF;

    v_expira := now() + make_interval(mins => v_minutos);

    INSERT INTO public.disponibilidad (
        barco_id, fecha, clave_franja, estado, expires_at, agencia_reservada_id, franja_id
    )
    VALUES (
        p_barco_id, p_fecha, p_clave_franja, 'tbc', v_expira, v_agencia, v_franja_id
    )
    ON CONFLICT (barco_id, fecha, clave_franja) DO UPDATE
    SET estado = 'tbc',
        expires_at = EXCLUDED.expires_at,
        agencia_reservada_id = EXCLUDED.agencia_reservada_id,
        franja_id = COALESCE(public.disponibilidad.franja_id, EXCLUDED.franja_id)
    WHERE public.disponibilidad.estado IN ('disponible', 'tbc')
    RETURNING id INTO v_id;

    IF v_id IS NULL THEN
        RAISE EXCEPTION 'La franja ya está reservada' USING ERRCODE = '23P01';
    END IF;

    RETURN QUERY SELECT v_id, v_expira, v_minutos;
END;
$function$;

commit;
