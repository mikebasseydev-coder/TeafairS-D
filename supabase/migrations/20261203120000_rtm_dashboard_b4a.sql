-- Slice B4a (plan docs/superpowers/plans/2026-12-02-b4-dashboard-design.md,
-- approved 2026-12-03): the field-manager dashboard read and the live
-- membership check its gateway runs before every cache read.
--
-- Locked answers (user, 2026-12-03):
--   - roles: ZSM, TM, ASM and DSA operate; CLIENT_SERVICE_MANAGER and
--     TENANT_ADMIN read the tenant's totals with no actions. DSM gets no
--     dashboard (42501);
--   - Q1: low stock is "under one carton available" (quantity minus reserved),
--     counted per warehouse in scope; no per-tenant threshold;
--   - Q2: one aggregate reply, one named key per tile;
--   - the reply holds no buyer contact (A2) and no Monvelo lender identity
--     (A6 §16.2.2): it is cached for 60 s in Redis.
--   - nothing from the Monvelo domain (A6 §15; pgTAP 045 holds it): a TM's
--     credit approvals are B4b's uncached Monvelo view, not this cache.
--
-- Scope (the RPC decides it; the client never names a tenant or an area):
--   ZSM      the territories of the zones they cover (zsm_zone_ids), plus
--            objects with no territory (A6 §18.3: tenant-wide matters stay
--            with any ACTIVE ZSM);
--   TM, ASM  their own territory (Spec A §5.2: ASM is a team tier within it);
--   DSA      their own team: orders booked by or attributed to them or to a
--            member who reports to them (web sales and direct teams; ruling
--            2026-12-03). Stock: their territory's warehouses;
--   CSM, TENANT_ADMIN  the whole tenant, read-only.
--
-- Money is a decimal string; a tile a role does not get is absent, not zero.

-- ── assert_live_membership ──────────────────────────────────────────────
-- The gateway's pre-check (D4): the caller's ACTIVE membership in the JWT's
-- tenant, read live. Claims propose; this decides which cache key may be read.
create function public.assert_live_membership()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(null);
begin
  return jsonb_build_object(
    'tenant_id', v_me.tenant_id,
    'profile_id', v_me.profile_id,
    'tenant_user_id', v_me.id,
    'role', v_me.role);
end;
$$;
revoke all on function public.assert_live_membership() from public, anon, authenticated, service_role;
grant execute on function public.assert_live_membership() to authenticated;

-- ── the window of a bucket (Lagos calendar days) ────────────────────────
-- today: Lagos midnight to now, against yesterday's same span; 7d and 30d:
-- that many Lagos days ending today, against the span just before. The
-- series splits the current span into equal slots (6 × 4 h, 7 × 1 day,
-- 5 × 6 days); the previous series uses the same offsets.
create function public.dashboard_window(p_bucket text)
returns table (cur_start timestamptz, cur_end timestamptz, prev_start timestamptz, prev_end timestamptz,
               slots integer, slot interval)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_days  integer;
begin
  if p_bucket is null or p_bucket not in ('today', '7d', '30d') then
    raise exception 'bucket must be today, 7d or 30d' using errcode = '22023';
  end if;
  v_days := case p_bucket when 'today' then 1 when '7d' then 7 else 30 end;
  cur_start := ((v_today - (v_days - 1))::timestamp at time zone 'Africa/Lagos');
  cur_end := now();
  prev_start := cur_start - make_interval(days => v_days);
  prev_end := cur_end - make_interval(days => v_days);
  slots := case p_bucket when 'today' then 6 when '7d' then 7 else 5 end;
  slot := case p_bucket when 'today' then interval '4 hours' when '7d' then interval '1 day' else interval '6 days' end;
  return next;
end;
$$;
revoke all on function public.dashboard_window(text) from public, anon, authenticated, service_role;

-- ── the orders in a scope ───────────────────────────────────────────────
-- Internal: one predicate for every tile. p_all = the whole tenant;
-- otherwise territories (with or without territory-less orders) or a team.
create function public.dashboard_scoped_orders(
  p_tenant_id uuid, p_all boolean, p_territory_ids uuid[], p_null_territory boolean, p_team_ids uuid[])
returns setof public.orders
language sql
stable
set search_path = public, pg_temp
as $$
  select o.*
    from public.orders o
   where o.tenant_id = p_tenant_id
     and (p_all
          or o.territory_id = any (p_territory_ids)
          or (p_null_territory and o.territory_id is null)
          or o.teafair_agent_id = any (p_team_ids)
          or o.attributed_agent_id = any (p_team_ids));
$$;
revoke all on function public.dashboard_scoped_orders(uuid, boolean, uuid[], boolean, uuid[]) from public, anon, authenticated, service_role;

-- ── get_field_manager_dashboard ─────────────────────────────────────────
create function public.get_field_manager_dashboard(p_bucket text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me        public.tenant_users := public.assert_tenant_role(
                array['ZSM', 'TM', 'ASM', 'DSA', 'CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  w           record;
  v_read_only boolean := v_me.role in ('CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN');
  v_all       boolean := v_me.role in ('CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN');
  v_zones     uuid[] := '{}';
  v_terr      uuid[] := '{}';
  v_null_terr boolean := false;
  v_team      uuid[] := '{}';   -- profile ids (DSA: self and reports)
  v_wh        uuid[];           -- warehouses in scope
  v_kind      text;
  v_labels    jsonb;
  v_sales     jsonb;
  v_waiting   jsonb;
begin
  select * into w from public.dashboard_window(p_bucket);

  if v_all then
    v_kind := 'tenant';
    v_labels := '[]'::jsonb;
  elsif v_me.role = 'ZSM' then
    v_kind := 'zones';
    select coalesce(array_agg(z order by z), '{}') into v_zones
      from public.zsm_zone_ids(v_me.tenant_id, v_me.profile_id) z;
    select coalesce(array_agg(t.id order by t.id), '{}') into v_terr
      from public.territories t where t.tenant_id = v_me.tenant_id and t.zone_id = any (v_zones);
    v_null_terr := true;
    select coalesce(jsonb_agg(z.zone_name order by z.zone_name), '[]'::jsonb) into v_labels
      from public.zones z where z.tenant_id = v_me.tenant_id and z.id = any (v_zones);
  elsif v_me.role in ('TM', 'ASM') then
    v_kind := 'territory';
    v_terr := array[v_me.territory_id];
    select coalesce(jsonb_agg(t.territory_name), '[]'::jsonb) into v_labels
      from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
  else -- DSA
    v_kind := 'team';
    select array[v_me.profile_id] || coalesce(array_agg(tu.profile_id order by tu.profile_id), '{}') into v_team
      from public.tenant_users tu
     where tu.tenant_id = v_me.tenant_id and tu.reports_to_id = v_me.id;
    select coalesce(jsonb_agg(t.territory_name), '[]'::jsonb) into v_labels
      from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
  end if;

  -- warehouses: the tenant; a ZSM's territories plus territory-less (central)
  -- warehouses; a TM, ASM or DSA's own territory
  select coalesce(array_agg(wh.id order by wh.id), '{}') into v_wh
    from public.warehouses wh
   where wh.tenant_id = v_me.tenant_id
     and (v_all
          or wh.territory_id = any (v_terr)
          or (v_null_terr and wh.territory_id is null)
          or (v_kind = 'team' and wh.territory_id = v_me.territory_id));

  -- ── sales: paid, in transit or delivered, created in the window ────────
  with o as (
    select s.created_at, s.total_amount
      from public.dashboard_scoped_orders(v_me.tenant_id, v_all, v_terr, v_null_terr, v_team) s
     where s.status in ('PAID', 'IN_TRANSIT', 'DELIVERED')
       and s.created_at >= w.prev_start and s.created_at < w.cur_end
  ), cur as (
    select coalesce(sum(total_amount), 0) as total, count(*) as n from o where created_at >= w.cur_start
  ), prev as (
    select coalesce(sum(total_amount), 0) as total, count(*) as n from o
     where created_at >= w.prev_start and created_at < w.prev_end
  ), series as (
    select i,
           coalesce((select sum(total_amount) from o
                      where created_at >= w.cur_start + w.slot * i and created_at < w.cur_start + w.slot * (i + 1)
                        and created_at >= w.cur_start), 0) as cur_total,
           coalesce((select sum(total_amount) from o
                      where created_at >= w.prev_start + w.slot * i and created_at < w.prev_start + w.slot * (i + 1)
                        and created_at < w.prev_end), 0) as prev_total
      from generate_series(0, w.slots - 1) i
  )
  select jsonb_build_object(
           'total', cur.total::numeric(15,2)::text,
           'orders', cur.n,
           'previous_total', prev.total::numeric(15,2)::text,
           'previous_orders', prev.n,
           'delta_pct', case when prev.total = 0 then null
                             else round((cur.total - prev.total) / prev.total * 100)::integer end,
           'series', (select jsonb_agg(jsonb_build_object(
                               'starts_at', w.cur_start + w.slot * s.i,
                               'total', s.cur_total::numeric(15,2)::text,
                               'previous_total', s.prev_total::numeric(15,2)::text) order by s.i) from series s))
    into v_sales
    from cur, prev;

  -- ── waiting on you (operational roles only) ──────────────────────────
  if not v_read_only then
    select jsonb_build_object(
             'total', sum(x.n),
             'items', jsonb_agg(jsonb_build_object('kind', x.kind, 'count', x.n) order by x.kind))
      into v_waiting
      from (
        select 'tickets_assigned' as kind, count(*) as n
          from public.support_tickets st
         where st.tenant_id = v_me.tenant_id and st.assigned_to = v_me.profile_id
           and st.status in ('OPEN', 'IN_PROGRESS')
        union all
        select 'tickets_unassigned', count(*)
          from public.support_tickets st
         where v_me.role = 'ZSM' and st.tenant_id = v_me.tenant_id and st.status = 'OPEN' and st.assigned_to is null
           and (st.territory_id = any (v_terr) or st.territory_id is null)
      ) x
     where x.kind = 'tickets_assigned'
        or (x.kind = 'tickets_unassigned' and v_me.role = 'ZSM');
  end if;

  return jsonb_strip_nulls(jsonb_build_object(
    'generated_at', now(),
    'bucket', p_bucket,
    'role', v_me.role,
    'read_only', v_read_only,
    'scope', jsonb_build_object('kind', v_kind, 'labels', v_labels),
    'window', jsonb_build_object('starts_at', w.cur_start, 'ends_at', w.cur_end,
                                 'previous_starts_at', w.prev_start, 'previous_ends_at', w.prev_end),
    'sales', v_sales,

    -- every status, for orders created in the window
    'pipeline', (select jsonb_build_object(
                   'pending',    count(*) filter (where s.status = 'PENDING'),
                   'paid',       count(*) filter (where s.status = 'PAID'),
                   'in_transit', count(*) filter (where s.status = 'IN_TRANSIT'),
                   'delivered',  count(*) filter (where s.status = 'DELIVERED'),
                   'cancelled',  count(*) filter (where s.status = 'CANCELLED'),
                   'refunded',   count(*) filter (where s.status = 'REFUNDED'))
                   from public.dashboard_scoped_orders(v_me.tenant_id, v_all, v_terr, v_null_terr, v_team) s
                  where s.created_at >= w.cur_start and s.created_at < w.cur_end),

    -- paid and not yet dispatched, whenever placed; "overdue" = placed 24 h ago or more
    'awaiting_dispatch', (select jsonb_build_object(
                            'count', count(*),
                            'overdue', count(*) filter (where s.created_at <= now() - interval '24 hours'))
                            from public.dashboard_scoped_orders(v_me.tenant_id, v_all, v_terr, v_null_terr, v_team) s
                           where s.status = 'PAID'),

    -- Q1: under one carton available (quantity minus reserved; a SKU with no
    -- carton size: under one unit), per warehouse in scope, so one warehouse's
    -- surplus never hides another's stock-out. Only SKUs that warehouse stocks.
    'low_stock', (select jsonb_build_object(
                    'count', count(*),
                    'items', coalesce(jsonb_agg(jsonb_build_object(
                               'warehouse', x.warehouse, 'sku_code', x.sku_code, 'product_name', x.product_name,
                               'available', x.available::text, 'carton_units', x.carton_units)
                             order by x.rn) filter (where x.rn <= 5), '[]'::jsonb))
                    from (select wh.name as warehouse, b.sku_code, p.product_name, p.carton_units,
                                 sum(b.quantity - b.quantity_reserved) as available,
                                 row_number() over (order by sum(b.quantity - b.quantity_reserved), wh.name, b.sku_code) as rn
                            from public.inventory_batches b
                            join public.warehouses wh on wh.tenant_id = b.tenant_id and wh.id = b.warehouse_id
                            join public.central_products p on p.tenant_id = b.tenant_id and p.sku_code = b.sku_code
                           where b.tenant_id = v_me.tenant_id and b.warehouse_id = any (v_wh) and p.is_active
                           group by wh.name, b.sku_code, p.product_name, p.carton_units
                          having sum(b.quantity - b.quantity_reserved) < coalesce(p.carton_units, 1)) x),

    'waiting_on_you', v_waiting,

    -- headers only, never a message or a buyer contact
    'tickets', (select jsonb_build_object(
                  'open', count(*) filter (where st.status = 'OPEN'),
                  'in_progress', count(*) filter (where st.status = 'IN_PROGRESS'))
                  from public.support_tickets st
                 where st.tenant_id = v_me.tenant_id and st.status in ('OPEN', 'IN_PROGRESS')
                   and (v_all
                        or st.territory_id = any (v_terr)
                        or (v_null_terr and st.territory_id is null)
                        or (v_kind = 'team' and (st.assigned_to = any (v_team)
                              or st.order_id in (select s.id from public.dashboard_scoped_orders(
                                                   v_me.tenant_id, false, '{}', false, v_team) s))))),

    -- members in scope by role, invitations pending, and sales booked per field
    -- rep (ZSA, ASA, and a DSA's own team) in the window: placed and not
    -- cancelled or refunded
    'team', (with m as (
               select tu.id, tu.profile_id, tu.role, tu.status
                 from public.tenant_users tu
                where tu.tenant_id = v_me.tenant_id and tu.id <> v_me.id
                  and (v_all
                       or (v_kind = 'zones' and (tu.zone_id = any (v_zones) or tu.territory_id = any (v_terr)))
                       or (v_kind = 'territory' and tu.territory_id = v_me.territory_id)
                       or (v_kind = 'team' and tu.reports_to_id = v_me.id))
             ), reps as (
               select m.profile_id, m.role, pr.full_name,
                      count(o.id) as orders, coalesce(sum(o.total_amount), 0) as booked
                 from m
                 join public.profiles pr on pr.id = m.profile_id
                 left join public.dashboard_scoped_orders(v_me.tenant_id, v_all, v_terr, v_null_terr, v_team) o
                        on o.teafair_agent_id = m.profile_id
                       and o.created_at >= w.cur_start and o.created_at < w.cur_end
                       and o.status not in ('CANCELLED', 'REFUNDED')
                where m.status = 'ACTIVE'
                  and (m.role in ('ZSA', 'ASA') or (v_kind = 'team'))
                group by m.profile_id, m.role, pr.full_name
             )
             select jsonb_build_object(
                      'active_by_role', (select coalesce(jsonb_object_agg(r.role, r.n), '{}'::jsonb)
                                           from (select m.role, count(*) as n from m where m.status = 'ACTIVE'
                                                  group by m.role) r),
                      'invited', (select count(*) from m where m.status = 'INVITED'),
                      'field_reps', (select jsonb_build_object(
                                              'total', count(*),
                                              'booking', count(*) filter (where reps.orders > 0)) from reps),
                      'reps', (select coalesce(jsonb_agg(jsonb_build_object(
                                         'profile_id', r.profile_id, 'full_name', r.full_name, 'role', r.role,
                                         'orders', r.orders, 'booked', r.booked::numeric(15,2)::text)
                                       order by r.booked desc, r.full_name, r.profile_id), '[]'::jsonb)
                                 from (select * from reps order by booked desc, full_name, profile_id limit 50) r)))
  ));
end;
$$;
revoke all on function public.get_field_manager_dashboard(text) from public, anon, authenticated, service_role;
grant execute on function public.get_field_manager_dashboard(text) to authenticated;

-- ── dashboard_cache_tenants ─────────────────────────────────────────────
-- For the two system callers that must clear a tenant's dashboard cache but
-- hold no user JWT: web-checkout (by the order it placed) and process-payment
-- (by the Paystack reference it settled). Returns tenant ids only.
create function public.dashboard_cache_tenants(p_order_id uuid default null, p_paystack_reference text default null)
returns uuid[]
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select coalesce(array_agg(distinct t), '{}')
    from (select o.tenant_id as t from public.orders o where o.id = p_order_id
          union all
          select p.tenant_id from public.payments p
           where p_paystack_reference is not null and p.paystack_reference = p_paystack_reference) x;
$$;
revoke all on function public.dashboard_cache_tenants(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.dashboard_cache_tenants(uuid, text) to service_role;
