-- 0048 · Ficha extendida del barco (pública) + seguro privado + consolidación
-- de acuerdos duplicados por par (armador, agencia).
--
-- 1) `barcos.ficha_extendida` (jsonb, visible en Flota y en el calendario):
--    eslora, manga, calado, año, motor, potencia, velocidad crucero, puerto base,
--    amenidades, incluye, no incluye, rutas de combustible y camarotes.
-- 2) `barcos.seguro_privado` (jsonb): aseguradora, póliza, vencimiento, cobertura,
--    teléfono de asistencia y notas. Solo lo lee el armador y el admin.
-- 3) Los acuerdos duplicados de un mismo par (armador, agencia) se consolidan en
--    una sola fila (la que ya tiene la flota completa / más reciente) y se crea un
--    índice único por par para que no vuelvan a duplicarse.

alter table public.barcos
  add column if not exists ficha_extendida jsonb not null default '{}'::jsonb;

alter table public.barcos
  add column if not exists seguro_privado jsonb not null default '{}'::jsonb;

comment on column public.barcos.ficha_extendida is
  'Ficha técnica ampliada del barco (eslora, manga, calado, año, motor, potencia, velocidad crucero, puerto base, amenidades, incluye, no incluye, rutas de combustible y camarotes). Validada con Zod en utils/ficha-barco.ts (0048).';

comment on column public.barcos.seguro_privado is
  'Seguro privado del barco (aseguradora, póliza, vencimiento, cobertura, teléfono de asistencia y notas). Solo visible para el armador y el admin de plataforma (0048).';

/* -----------------------------------------------------------------------------
 * Consolidación de acuerdos duplicados por par (armador, agencia)
 * -------------------------------------------------------------------------- */

do $$
declare
  duplicado record;
  v_principal uuid;
  v_flota boolean;
  v_deposito boolean;
  v_barcos uuid[];
begin
  for duplicado in
    select armador_id, agencia_id
      from public.acuerdos_agencia
     group by armador_id, agencia_id
    having count(*) > 1
  loop
    -- Fila principal: la que ya cubre la flota completa, después la más reciente.
    select a.id
      into v_principal
      from public.acuerdos_agencia a
     where a.armador_id = duplicado.armador_id
       and a.agencia_id = duplicado.agencia_id
     order by a.flota_completa desc,
              (a.firmado_armador_el is not null and a.firmado_agencia_el is not null) desc,
              a.updated_at desc nulls last,
              a.created_at desc nulls last,
              a.id
     limit 1;

    -- Se conserva lo más favorable de todas las filas del par: flota completa,
    -- permiso de depósito y la unión de barcos autorizados.
    select bool_or(a.flota_completa),
           bool_or(coalesce(a.puede_cobrar_deposito, false)),
           array_remove(array_agg(distinct barco.c), null)
      into v_flota, v_deposito, v_barcos
      from public.acuerdos_agencia a
      left join lateral unnest(coalesce(a.barcos, '{}'::uuid[])) as barco(c) on true
     where a.armador_id = duplicado.armador_id
       and a.agencia_id = duplicado.agencia_id;

    update public.acuerdos_agencia
       set flota_completa = coalesce(v_flota, false),
           barcos = case when coalesce(v_flota, false) then null else v_barcos end,
           puede_cobrar_deposito = coalesce(v_deposito, false),
           updated_at = now()
     where id = v_principal;

    delete from public.acuerdos_agencia
     where armador_id = duplicado.armador_id
       and agencia_id = duplicado.agencia_id
       and id <> v_principal;
  end loop;
end;
$$;

create unique index if not exists acuerdos_agencia_armador_agencia_uidx
  on public.acuerdos_agencia (armador_id, agencia_id);
