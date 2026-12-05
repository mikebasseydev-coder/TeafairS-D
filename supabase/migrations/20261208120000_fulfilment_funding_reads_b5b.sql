-- Spec B slice B5b (user go-ahead 2026-12-04): the two reads behind the
-- app's minimal fulfilment and funding screens. Both are STABLE SECURITY
-- DEFINER reads that keep to the caller's own scope and return no contact:
-- no buyer name or phone, no shop name or phone, no address, no PIN state
-- beyond what the person acting needs.
--
-- get_fulfilment_queue(): the active tenant's paid web orders the caller may
--   dispatch (A5 fulfilment_can_dispatch: the ZSM, or the manager of the
--   order's fulfilment warehouse) and those in transit the caller may deliver
--   (fulfilment_delivery_path: FIELD_STAFF or COURIER). The tenant is the
--   JWT's (assert_tenant_role re-checks the live membership); roles LM, ZSM,
--   TM and DSM (Spec B §10, the Deliveries tab).
-- get_monvelo_agent_claims(): the financings an agent the caller is an
--   ACTIVE member of holds a live claim on, for the Fundings tab. Agent
--   members have no tenant; the scope is the membership. The tenant (brand)
--   name is shown so the agent knows whose order it funds; never the shop.

create or replace function public.get_fulfilment_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(
    array['LOGISTICS_MANAGER', 'ZSM', 'TM', 'DSM']::public.tenant_role_enum[]);
  v_today date := public.fulfilment_today();
begin
  return jsonb_build_object(
    'to_dispatch', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', o.id,
               'public_reference', o.public_reference,
               'total_amount', o.total_amount,
               'line_count', (select count(*) from public.order_items i where i.tenant_id = o.tenant_id and i.order_id = o.id),
               'placed_at', o.created_at)
             order by o.created_at, o.id)
        from (select o.* from public.orders o
               where o.tenant_id = v_me.tenant_id and o.channel = 'ONLINE' and o.status = 'PAID'
                 and public.fulfilment_can_dispatch(v_me, o)
               order by o.created_at, o.id
               limit 50) o), '[]'::jsonb),
    'out_for_delivery', coalesce((
      select jsonb_agg(jsonb_build_object(
               'order_id', x.id,
               'public_reference', x.public_reference,
               'total_amount', x.total_amount,
               'dispatched_at', x.dispatched_at,
               'has_tracking', x.tracking_reference is not null,
               -- the buyer has a working code: sent, and no resend waiting for its send
               'code_sent', x.pin_sent_at is not null and not x.pin_resend_pending,
               'resends_today', case when x.pin_resend_day = v_today then x.pin_resends_today else 0 end,
               'locked_until', case when x.pin_locked_until > now() then x.pin_locked_until end,
               'needs_zsm', x.pin_zsm_lock,
               'delivered_via', x.via)
             order by x.dispatched_at, x.id)
        from (select o.id, o.public_reference, o.total_amount, f.dispatched_at, f.tracking_reference,
                     f.pin_sent_at, f.pin_resend_pending, f.pin_resend_day, f.pin_resends_today,
                     f.pin_locked_until, f.pin_zsm_lock, public.fulfilment_delivery_path(v_me, o) as via
                from public.orders o
                join public.order_fulfilments f on f.tenant_id = o.tenant_id and f.order_id = o.id
               where o.tenant_id = v_me.tenant_id and o.channel = 'ONLINE' and o.status = 'IN_TRANSIT'
                 and public.fulfilment_delivery_path(v_me, o) is not null
               order by f.dispatched_at, o.id
               limit 50) x), '[]'::jsonb),
    'can_dispatch', v_me.role in ('ZSM', 'LOGISTICS_MANAGER')
                    or exists (select 1 from public.warehouses w
                                where w.tenant_id = v_me.tenant_id and w.manager_id = v_me.profile_id));
end;
$$;
revoke all on function public.get_fulfilment_queue() from public, anon, authenticated, service_role;
grant execute on function public.get_fulfilment_queue() to authenticated;

create or replace function public.get_monvelo_agent_claims()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if not exists (select 1 from public.monvelo_agent_members m where m.profile_id = v_uid and m.status = 'ACTIVE') then
    raise exception 'not an active member of a Monvelo agent' using errcode = '42501';
  end if;
  return jsonb_build_object('claims', coalesce((
    select jsonb_agg(jsonb_build_object(
             'financing_id', f.id,
             'agent_id', f.claimed_by_agent_id,
             'agent_name', a.business_name,
             'reference', f.reference,
             'brand', t.name,
             'principal', f.principal,
             'supply_date', f.supply_date,
             'claim_expires_at', f.claim_expires_at,
             -- start_monvelo_funding refuses a claim ending in under a minute, or an order no longer open
             'fundable', f.claim_expires_at > now() + interval '60 seconds'
                         and exists (select 1 from public.orders o
                                      where o.tenant_id = f.tenant_id and o.id = f.order_id and o.status = 'PENDING'))
           order by f.claim_expires_at, f.id)
      from public.monvelo_financings f
      join public.monvelo_agents a on a.id = f.claimed_by_agent_id and a.status = 'ACTIVE'
      join public.monvelo_agent_members m on m.agent_id = a.id and m.profile_id = v_uid and m.status = 'ACTIVE'
      join public.tenants t on t.id = f.tenant_id
     where f.status = 'CLAIMED' and f.claim_expires_at > now()), '[]'::jsonb));
end;
$$;
revoke all on function public.get_monvelo_agent_claims() from public, anon, authenticated, service_role;
grant execute on function public.get_monvelo_agent_claims() to authenticated;
