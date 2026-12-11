-- 0031: modalidad de tarifa en barcos + verificación real de abonos de comisiones.
-- 1) barcos.modalidad_tarifa: 'todo_incluido' | 'solo_barco' | 'pendiente_confirmar'
alter table public.barcos
  add column if not exists modalidad_tarifa text not null default 'pendiente_confirmar'
    check (modalidad_tarifa in ('todo_incluido', 'solo_barco', 'pendiente_confirmar'));
comment on column public.barcos.modalidad_tarifa is
  'Modalidad de tarifa visible al cliente: todo_incluido (barco, capitán, combustible e IVA) o solo_barco (combustible, capitán si aplica e IVA al 21% se pagan aparte). pendiente_confirmar = sin clasificar (sin aviso).';

-- 2) comision_abonos: comprobante y verificación
alter table public.comision_abonos
  add column if not exists comprobante_url text,
  add column if not exists metodo_pago text,
  add column if not exists estado_verificacion text not null default 'pendiente_confirmacion'
    check (estado_verificacion in ('pendiente_confirmacion', 'confirmado', 'rechazado')),
  add column if not exists motivo_rechazo text,
  add column if not exists verificado_el timestamptz;
comment on column public.comision_abonos.comprobante_url is
  'URL pública del comprobante (bucket barcos-docs): PDF o imagen del justificante del pago.';
comment on column public.comision_abonos.metodo_pago is
  'Método declarado: transferencia, bizum, efectivo, tarjeta, etc.';
comment on column public.comision_abonos.estado_verificacion is
  'pendiente_confirmacion | confirmado (suma a comisiones.monto_pagado) | rechazado (con motivo_rechazo).';
-- Backfill: los abonos históricos ya sumaban a monto_pagado -> se consideran confirmados.
update public.comision_abonos
  set estado_verificacion = 'confirmado', verificado_el = coalesce(created_at, now())
  where estado_verificacion = 'pendiente_confirmacion'
    and created_at < now() - interval '1 day';

-- 3) RLS UPDATE en comision_abonos (la agencia confirma/rechaza; la inserción ya existía)
alter table public.comision_abonos enable row level security;
drop policy if exists comision_abonos_update on public.comision_abonos;
create policy comision_abonos_update on public.comision_abonos
  for update to authenticated
  using (
    private.es_admin_plataforma()
    or exists (select 1 from public.comisiones c
      where c.id = comision_abonos.comision_id
        and (private.es_miembro(c.agency_id) or private.es_miembro(c.owner_id)))
  )
  with check (
    private.es_admin_plataforma()
    or exists (select 1 from public.comisiones c
      where c.id = comision_abonos.comision_id
        and (private.es_miembro(c.agency_id) or private.es_miembro(c.owner_id)))
  );
grant update on public.comision_abonos to authenticated;

-- 4) Bucket barcos-docs: admitir también imágenes de comprobantes (además de PDF)
update storage.buckets
  set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  where id = 'barcos-docs';

-- 5) Trigger: al registrar un rechazo, aviso al armador emisor con el motivo
create or replace function private.fn_abono_rechazado_aviso()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_armador uuid; v_agencia uuid; v_contenido text;
begin
  if tg_op <> 'UPDATE'
     or coalesce(new.estado_verificacion, '') <> 'rechazado'
     or coalesce(old.estado_verificacion, '') = 'rechazado' then
    return new;
  end if;
  select c.owner_id, c.agency_id into v_armador, v_agencia
    from public.comisiones c where c.id = new.comision_id;
  if v_armador is null then return new; end if;
  v_contenido := 'Tu pago de comisión (' || coalesce(new.monto, 0)::text || ' €) ha sido rechazado'
    || coalesce(' · Motivo: ' || new.motivo_rechazo, '')
    || '. Revisa el comprobante y vuelve a registrar el pago.';
  perform private.arm_notificar_empresa(v_armador, 'comision_abono_rechazado', v_contenido, true);
  return new;
end;
$$;
revoke all on function private.fn_abono_rechazado_aviso() from public;
revoke all on function private.fn_abono_rechazado_aviso() from anon;
grant execute on function private.fn_abono_rechazado_aviso() to authenticated;
drop trigger if exists trg_abono_rechazado on public.comision_abonos;
create trigger trg_abono_rechazado after update on public.comision_abonos
  for each row execute function private.fn_abono_rechazado_aviso();

notify pgrst, 'reload schema';
