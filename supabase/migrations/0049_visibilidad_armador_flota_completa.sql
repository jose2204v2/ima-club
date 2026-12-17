-- 0049 · Visibilidad global del armador sobre su flota: clientes, propuestas y
-- reservas generadas también por las agencias colaboradoras (vip/simple).
--
-- El armador (THE TRIBE / Marc) ya veía las propuestas de sus barcos
-- (`propuestas_armador_select`) y las reservas (`private.reserva_visible_empresa`),
-- pero quedaban dos huecos:
--   1) `clientes` seguía siendo solo de la agencia propietaria
--      (`clientes_tenant_select`), así que los clientes creados por agencias
--      colaboradoras quedaban ocultos y aparecían vacíos en Propuestas/Reservas
--      (PostgREST aplica su SELECT al recurso embebido `clientes`).
--   2) `empresas` solo devuelve las empresas propias (`empresas_select`), por lo
--      que no se podía etiquetar el origen de una propuesta/reserva/cliente
--      («Directa» vs. nombre de la agencia colaboradora).
--
-- Todo se resuelve con políticas SELECT **aditivas** (las de tenant no se tocan)
-- apoyadas en helpers SECURITY DEFINER de `private`, que evitan la recursión de
-- RLS (leen propuestas/reservas/acuerdos con los privilegios del owner).

/* -----------------------------------------------------------------------------
 * Helpers de visibilidad de flota
 * -------------------------------------------------------------------------- */

-- ¿El cliente pertenece a la esfera comercial del armador? Sí cuando:
--   · ya es de una empresa mía (o soy admin de plataforma),
--   · tiene alguna propuesta en un barco de mi flota,
--   · tiene alguna reserva en un barco de mi flota, o
--   · es de una agencia con la que mi empresa armadora tiene acuerdo vigente.
create or replace function private.cliente_visible_flota(p_cliente_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    SELECT private.es_admin_plataforma()
        OR EXISTS (
            SELECT 1
            FROM public.clientes c
            WHERE c.id = p_cliente_id
              AND private.es_miembro(c.agencia_propietaria_id)
        )
        OR EXISTS (
            SELECT 1
            FROM public.propuestas p
            JOIN public.barcos b ON b.id = p.barco_id
            WHERE p.cliente_id = p_cliente_id
              AND private.es_miembro(b.empresa_id)
        )
        OR EXISTS (
            SELECT 1
            FROM public.reservas r
            JOIN public.barcos b ON b.id = r.barco_id
            WHERE r.cliente_id = p_cliente_id
              AND private.es_miembro(b.empresa_id)
        )
        OR EXISTS (
            SELECT 1
            FROM public.clientes c
            JOIN public.acuerdos_agencia a ON a.agencia_id = c.agencia_propietaria_id
            WHERE c.id = p_cliente_id
              AND private.es_miembro(a.armador_id)
        );
$$;

-- ¿La empresa es una agencia (o empresa del acuerdo) colaboradora de mi flota?
-- Solo expone el nombre de empresas con las que el usuario ya opera como
-- armador: acuerdos vigentes, propuestas o reservas en sus barcos.
create or replace function private.empresa_colaboradora_flota(p_empresa_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    SELECT EXISTS (
        SELECT 1
        FROM public.acuerdos_agencia a
        WHERE private.es_miembro(a.armador_id)
          AND (a.agencia_id = p_empresa_id OR a.armador_id = p_empresa_id)
    )
    OR EXISTS (
        SELECT 1
        FROM public.propuestas p
        JOIN public.barcos b ON b.id = p.barco_id
        WHERE p.agencia_id = p_empresa_id
          AND private.es_miembro(b.empresa_id)
    )
    OR EXISTS (
        SELECT 1
        FROM public.reservas r
        JOIN public.propuestas p ON p.id = r.proposal_id
        JOIN public.barcos b ON b.id = r.barco_id
        WHERE p.agencia_id = p_empresa_id
          AND private.es_miembro(b.empresa_id)
    );
$$;

comment on function private.cliente_visible_flota(uuid) is
  'Cliente visible para el armador: propuesta/reserva en barco de su flota, o cliente de agencia con acuerdo con su empresa armadora (0049).';

comment on function private.empresa_colaboradora_flota(uuid) is
  'Empresa (agencia) cuyo nombre puede leer el armador para etiquetar el origen de propuestas/reservas/clientes de su flota (0049).';

/* -----------------------------------------------------------------------------
 * Políticas SELECT aditivas
 * -------------------------------------------------------------------------- */

drop policy if exists clientes_armador_flota_select on public.clientes;
create policy clientes_armador_flota_select
  on public.clientes
  for select
  to authenticated
  using (private.cliente_visible_flota(id));

drop policy if exists empresas_colaboradora_flota_select on public.empresas;
create policy empresas_colaboradora_flota_select
  on public.empresas
  for select
  to authenticated
  using (private.empresa_colaboradora_flota(id));

/* -----------------------------------------------------------------------------
 * Permisos de ejecución (mismo patrón que el resto de helpers de `private`)
 * -------------------------------------------------------------------------- */

revoke all on function private.cliente_visible_flota(uuid) from public;
revoke all on function private.empresa_colaboradora_flota(uuid) from public;
grant execute on function private.cliente_visible_flota(uuid) to authenticated;
grant execute on function private.empresa_colaboradora_flota(uuid) to authenticated;
