-- Fase 11: abonos parciales de comisiones + historial unificado de movimientos.
-- 1) comisiones.monto_pagado (backfill pagadas)
alter table public.comisiones
  add column if not exists monto_pagado numeric(10,2) not null default 0;
update public.comisiones
  set monto_pagado = coalesce(commission_amount,0)
  where estado = 'pagada' and coalesce(monto_pagado,0) = 0;

-- 2) comision_abonos
create table if not exists public.comision_abonos (
  id uuid primary key default gen_random_uuid(),
  comision_id uuid references public.comisiones(id) on delete cascade,
  empresa_emisora_id uuid references public.empresas(id),
  rol_actor text not null,
  monto numeric(10,2) not null check (monto > 0),
  referencia text,
  notas text,
  created_at timestamptz not null default now()
);
create index if not exists comision_abonos_comision_idx
  on public.comision_abonos (comision_id, created_at desc);
alter table public.comision_abonos enable row level security;
drop policy if exists comision_abonos_select on public.comision_abonos;
drop policy if exists comision_abonos_insert on public.comision_abonos;
create policy comision_abonos_select on public.comision_abonos for select to authenticated using (
  private.es_admin_plataforma()
  or exists (select 1 from public.comisiones c
    where c.id = comision_abonos.comision_id
      and (private.es_miembro(c.agency_id) or private.es_miembro(c.owner_id)))
);
create policy comision_abonos_insert on public.comision_abonos for insert to authenticated with check (
  private.es_admin_plataforma()
  or exists (select 1 from public.comisiones c
    where c.id = comision_abonos.comision_id
      and (private.es_miembro(c.agency_id) or private.es_miembro(c.owner_id)))
);


-- 3) movimientos_historial
create table if not exists public.movimientos_historial (
  id uuid primary key default gen_random_uuid(),
  reserva_id uuid references public.reservas(id) on delete set null,
  propuesta_id uuid references public.propuestas(id) on delete set null,
  agencia_id uuid,
  armador_id uuid,
  capitan_id uuid,
  categoria text not null check (categoria in ('reserva','pago','comision','cancelacion','incidencia')),
  titulo text not null,
  detalle text,
  importe numeric(10,2),
  actor_nombre text,
  created_at timestamptz not null default now()
);
create index if not exists movimientos_historial_participante_idx
  on public.movimientos_historial (agencia_id, created_at desc);
create index if not exists movimientos_historial_armador_idx
  on public.movimientos_historial (armador_id, created_at desc);
create index if not exists movimientos_historial_reserva_idx
  on public.movimientos_historial (reserva_id, created_at desc);
alter table public.movimientos_historial enable row level security;
drop policy if exists movimientos_select on public.movimientos_historial;
create policy movimientos_select on public.movimientos_historial for select to authenticated using (
  private.es_admin_plataforma()
  or private.es_miembro(agencia_id)
  or private.es_miembro(armador_id)
  or capitan_id = private.mi_usuario_id()
);
grant select on public.movimientos_historial to authenticated;

-- 4) Trigger: registra movimiento + notifica (sin importes al capitán).
create or replace function private.fn_movimiento_historial()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_agencia uuid; v_armador uuid; v_capitan uuid;
  v_reserva uuid; v_propuesta uuid; v_cat text; v_tit text; v_det text; v_imp numeric;
  v_actor text; v_nuevo record; v_ant record;
begin
  if tg_op = 'DELETE' then v_ant := old; else v_ant := null; end if;
  if tg_op in ('INSERT','UPDATE') then v_nuevo := new; end if;
  v_actor := (select nullif(btrim(concat_ws(' ', u.first_name, u.last_name)), '')
                from public.usuarios u where u.id = private.mi_usuario_id());
  if tg_table_name = 'reservas' then
    v_reserva := coalesce(v_nuevo.id, v_ant.id);
    v_propuesta := coalesce(v_nuevo.proposal_id, v_ant.proposal_id);
    v_capitan := coalesce(v_nuevo.assigned_captain_id, v_ant.assigned_captain_id);
    select b.empresa_id into v_armador from public.barcos b
      where b.id = coalesce(v_nuevo.barco_id, v_ant.barco_id);
    select p.agencia_id into v_agencia from public.propuestas p where p.id = v_propuesta;
    if tg_op = 'INSERT' then
      v_cat := 'reserva'; v_tit := 'Reserva creada';
      v_det := 'Reserva para el ' || coalesce((coalesce(v_nuevo.fecha, v_ant.fecha))::text,'');
      v_imp := coalesce(v_nuevo.total_price, v_ant.total_price);
    elsif tg_op = 'UPDATE' and coalesce(v_nuevo.status::text,'') = 'cancelada'
          and coalesce(v_ant.status::text,'') <> 'cancelada' then
      v_cat := 'cancelacion'; v_tit := 'Reserva cancelada';
      v_det := coalesce(v_nuevo.motivo_cancelacion, 'Sin motivo registrado');
      v_imp := coalesce(v_nuevo.total_price, v_ant.total_price);
    elsif tg_op = 'UPDATE' and coalesce(v_nuevo.status::text,'') in ('en_curso','completada','pagada') then
      v_cat := 'reserva'; v_tit := 'Reserva ' || coalesce(v_nuevo.status::text,'actualizada');
      v_det := coalesce(v_nuevo.clave_franja, '');
      v_imp := coalesce(v_nuevo.total_price, v_ant.total_price);
    else return coalesce(v_nuevo.id, old.id); end if;
  elsif tg_table_name = 'pagos' then
    if tg_op <> 'INSERT' then return coalesce(v_nuevo.id, old.id); end if;
    v_reserva := v_nuevo.reserva_id; v_imp := v_nuevo.amount;
    select r.proposal_id, r.assigned_captain_id into v_propuesta, v_capitan
      from public.reservas r where r.id = v_nuevo.reserva_id;
    select b.empresa_id into v_armador from public.barcos b
      where b.id = (select barco_id from public.reservas r where r.id = v_nuevo.reserva_id);
    select p.agencia_id into v_agencia from public.propuestas p where p.id = v_propuesta;
    v_cat := 'pago';
    v_tit := 'Pago registrado · ' || coalesce(v_nuevo.type::text, 'pago');
    v_det := 'Método: ' || coalesce(v_nuevo.method::text,'')
      || ' · Estado: ' || coalesce(v_nuevo.status::text,'');
  elsif tg_table_name = 'comisiones' then
    v_reserva := coalesce(v_nuevo.reserva_id, v_ant.reserva_id);
    v_agencia := coalesce(v_nuevo.agency_id, v_ant.agency_id);
    v_armador := coalesce(v_nuevo.owner_id, v_ant.owner_id);
    v_imp := coalesce(v_nuevo.commission_amount, v_ant.commission_amount);
    select r.proposal_id, r.assigned_captain_id into v_propuesta, v_capitan
      from public.reservas r where r.id = v_reserva;
    v_cat := 'comision';
    if tg_op = 'INSERT' then
      v_tit := 'Comisión generada'; v_det := 'Comisión pendiente de liquidar.';
    elsif tg_op = 'UPDATE' and coalesce(v_nuevo.estado,'') = 'pagada'
          and coalesce(v_ant.estado,'') <> 'pagada' then
      v_tit := 'Comisión liquidada'; v_det := 'Recibida por la agencia.';
    elsif tg_op = 'UPDATE' and coalesce(v_nuevo.estado,'') = 'anulada' then
      v_cat := 'cancelacion'; v_tit := 'Comisión anulada'; v_det := 'Comisión anulada.';
    elsif tg_op = 'UPDATE' and coalesce(v_nuevo.monto_pagado,0)
          > coalesce(v_ant.monto_pagado,0) then
      v_tit := 'Abono de comisión';
      v_det := 'Pagado acumulado: ' || coalesce(v_nuevo.monto_pagado,0)::text || ' €';
    else return coalesce(v_nuevo.id, old.id); end if;
  elsif tg_table_name = 'comision_abonos' then
    if tg_op <> 'INSERT' then return coalesce(v_nuevo.id, old.id); end if;
    select c.reserva_id, c.agency_id, c.owner_id into v_reserva, v_agencia, v_armador
      from public.comisiones c where c.id = v_nuevo.comision_id;
    select r.proposal_id, r.assigned_captain_id into v_propuesta, v_capitan
      from public.reservas r where r.id = v_reserva;
    v_cat := 'comision';
    v_tit := 'Abono de comisión ' || coalesce(v_nuevo.rol_actor,'');
    v_det := coalesce(v_nuevo.referencia, v_nuevo.notas, 'Abono registrado.');
    v_imp := v_nuevo.monto;
  else return coalesce(v_nuevo.id, old.id); end if;

  insert into public.movimientos_historial
    (reserva_id, propuesta_id, agencia_id, armador_id, capitan_id,
     categoria, titulo, detalle, importe, actor_nombre)
  values (v_reserva, v_propuesta, v_agencia, v_armador, v_capitan,
          v_cat, v_tit, v_det, v_imp, v_actor);
  perform private.arm_notificar_empresa(v_agencia, 'movimiento_historial',
    v_tit || coalesce(' · ' || v_det,''), true);
  perform private.arm_notificar_empresa(v_armador, 'movimiento_historial',
    v_tit || coalesce(' · ' || v_det,''), true);
  if v_capitan is not null and v_cat in ('reserva','pago','incidencia') then
    insert into public.notificaciones (usuario_id, type, content, is_read)
    values (v_capitan, 'movimiento_historial', v_tit, false);
  end if;
  return coalesce(v_nuevo.id, old.id);
end;
$$;
revoke all on function private.fn_movimiento_historial() from public;
revoke all on function private.fn_movimiento_historial() from anon;
grant execute on function private.fn_movimiento_historial() to authenticated;
grant select, insert on public.comision_abonos to authenticated;
drop trigger if exists trg_mov_reservas on public.reservas;
create trigger trg_mov_reservas after insert or update on public.reservas
  for each row execute function private.fn_movimiento_historial();
drop trigger if exists trg_mov_pagos on public.pagos;
create trigger trg_mov_pagos after insert on public.pagos
  for each row execute function private.fn_movimiento_historial();
drop trigger if exists trg_mov_comisiones on public.comisiones;
create trigger trg_mov_comisiones after insert or update on public.comisiones
  for each row execute function private.fn_movimiento_historial();
drop trigger if exists trg_mov_abonos on public.comision_abonos;
create trigger trg_mov_abonos after insert on public.comision_abonos
  for each row execute function private.fn_movimiento_historial();
-- 5) comisiones_ledger() con monto_pagado (DROP previo porque cambia RETURNS TABLE)
drop function if exists public.comisiones_ledger();
create function public.comisiones_ledger()
returns table (
    comision_id uuid,
    reserva_id uuid,
    estado text,
    porcentaje numeric,
    base_amount numeric,
    commission_amount numeric,
    monto_pagado numeric,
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
language sql
stable
security definer
set search_path = ''
as $$
    select
        c.id,
        c.reserva_id,
        c.estado,
        c.porcentaje,
        c.base_amount,
        c.commission_amount,
        coalesce(c.monto_pagado, 0),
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
        case
            when private.es_miembro(c.agency_id) or private.es_admin_plataforma()
                then nullif(btrim(concat_ws(' ', cl.nombre, cl.apellidos)), '')
            else null
        end
    from public.comisiones c
    left join public.reservas r on r.id = c.reserva_id
    left join public.empresas own on own.id = c.owner_id
    left join public.empresas ag on ag.id = c.agency_id
    left join public.barcos b on b.id = r.barco_id
    left join public.clientes cl on cl.id = r.cliente_id
    where private.reserva_visible_empresa(c.reserva_id)
    order by r.fecha desc nulls last, c.created_at desc;
$$;

revoke all on function public.comisiones_ledger() from public;
revoke all on function public.comisiones_ledger() from anon;
grant execute on function public.comisiones_ledger() to authenticated;

comment on function public.comisiones_ledger() is
    'Libro de comisiones visible para el armador y la agencia de cada reserva (v3 §7). Devuelve nombres resueltos para poder agrupar por armador y mes sin mezclar cuentas; el nombre del cliente solo se expone a la agencia dueña. Incluye monto_pagado (abonos parciales, Fase 11).';


notify pgrst, 'reload schema';

