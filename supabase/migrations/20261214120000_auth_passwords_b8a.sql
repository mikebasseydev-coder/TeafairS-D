-- Slice B8a (plan docs/superpowers/plans/2026-12-11-b8-passwords-and-stockist.md,
-- approved 2026-12-11): passwords first.
--
-- User rulings 2026-12-11:
--   - passwordless sign-in (the emailed code) is only for third-party retail
--     personas: RETAIL_SHOP_OWNER, POS_AGENT (the POS owners, with Monvelo
--     partner members) and, from B9, premise-based retailers. Everyone else
--     (STOCKIST, DSA, DSM, TM, ZSM, ZSA, ASA, ASM, LOGISTICS_MANAGER,
--     CLIENT_SERVICE_MANAGER, TENANT_ADMIN, every platform role) signs in with
--     a password. A person holding both kinds of role uses a password;
--   - DSM is the Direct Sales Manager and DSA the Direct Sales Agent (the
--     direct and affinity channel), within territories and zones; there is no
--     district. B4a's manager scope moves from DSA to DSM.
--
--   1. auth_sign_in_method(user): PASSWORD or CODE (internal).
--   2. auth_email_context gains `method`: the Send Email hook refuses a
--      sign-in code to a PASSWORD person (a reset code still goes out).
--   3. access_token_claims(user, methods): the access-token hook passes the
--      session's sign-in methods (the amr claim, on every mint, refreshes
--      included). A PASSWORD person whose session did not start with a
--      password gets no tenant or platform claims, only
--      password_setup_required, so a code or reset session of staff cannot
--      act; it sets a password and signs in again. Called without methods
--      (pgTAP, older callers) it checks nothing.
--   4. assert_sign_in_ok(): assert_authenticated, assert_tenant_role and
--      assert_platform_role refuse a token carrying password_setup_required
--      (42501), so tenant-less calls (invitations, platform work) are closed
--      to it too. The database still decides: membership and platform role
--      stay live reads.
--   5. get_field_manager_dashboard: the DSM (self and the DSAs reporting to
--      them) in place of the DSA; the DSA is refused.

-- ── 1. the sign-in method ───────────────────────────────────────────────
create function public.auth_sign_in_method(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case
           when exists (select 1 from public.profiles p
                         where p.id = p_user_id and p.platform_role is not null) then 'PASSWORD'
           when exists (select 1 from public.tenant_users tu
                         where tu.profile_id = p_user_id and tu.status in ('ACTIVE', 'INVITED')
                           and tu.role not in ('RETAIL_SHOP_OWNER', 'POS_AGENT')) then 'PASSWORD'
           else 'CODE'
         end;
$$;
revoke all on function public.auth_sign_in_method(uuid) from public, anon, authenticated, service_role;

-- ── 2. the Send Email hook's context ────────────────────────────────────
create or replace function public.auth_email_context(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with me as (
    select p.platform_role from public.profiles p where p.id = p_user_id
  ), roles as (
    select tu.role from public.tenant_users tu
    where tu.profile_id = p_user_id and tu.status in ('ACTIVE', 'INVITED')
  ), agent as (
    select 1 where public.is_monvelo_agent_member(p_user_id)
  ), shop as (
    select 1 from public.retail_shops s where s.owner_id = p_user_id
  )
  select jsonb_build_object(
    'allowed', exists (select 1 from me where platform_role is not null)
               or exists (select 1 from roles)
               or exists (select 1 from agent)
               or exists (select 1 from shop),
    'audience', case
      when exists (select 1 from me where platform_role = 'PLATFORM_SUPER_ADMIN') then 'TEAM'
      when exists (select 1 from me where platform_role in ('MONVELO_OPERATOR', 'MONVELO_FINANCE')) then 'MONVELO'
      when exists (select 1 from roles where role not in ('RETAIL_SHOP_OWNER', 'POS_AGENT')) then 'TEAM'
      when exists (select 1 from agent) then 'MONVELO'
      when exists (select 1 from roles) or exists (select 1 from shop) then 'TRADE'
      else 'TEAM'
    end,
    'method', public.auth_sign_in_method(p_user_id)
  );
$$;
revoke all on function public.auth_email_context(uuid) from public, anon, authenticated, service_role;
grant execute on function public.auth_email_context(uuid) to service_role;

-- ── 3. the access-token claims ──────────────────────────────────────────
drop function public.access_token_claims(uuid);

create function public.access_token_claims(p_user_id uuid, p_methods text[] default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_claims jsonb;
begin
  if p_methods is not null
     and public.auth_sign_in_method(p_user_id) = 'PASSWORD'
     and not ('password' = any (p_methods)) then
    return jsonb_build_object(
      'tenant_ids', '[]'::jsonb,
      'active_tenant_id', null,
      'tenant_role', null,
      'platform_role', null,
      'password_setup_required', true);
  end if;

  with active as (
    select tu.tenant_id, tu.role, tu.is_primary
    from public.tenant_users tu
    where tu.profile_id = p_user_id
      and tu.status = 'ACTIVE'
  ),
  chosen as (
    select a.tenant_id, a.role
    from active a
    where a.is_primary or (select count(*) from active) = 1
    order by a.is_primary desc
    limit 1
  )
  select jsonb_build_object(
    'tenant_ids',       coalesce((select jsonb_agg(a.tenant_id order by a.tenant_id) from active a), '[]'::jsonb),
    'active_tenant_id', (select c.tenant_id from chosen c),
    'tenant_role',      (select c.role from chosen c),
    'platform_role',    (select p.platform_role from public.profiles p where p.id = p_user_id)
  ) into v_claims;
  return v_claims;
end;
$$;
revoke all on function public.access_token_claims(uuid, text[]) from public, anon, authenticated;
grant execute on function public.access_token_claims(uuid, text[]) to service_role;

-- ── 4. a session still owed a password acts on nothing ──────────────────
create function public.assert_sign_in_ok()
returns void
language plpgsql
stable
set search_path = public, pg_temp
as $$
begin
  if coalesce((select auth.jwt()) -> 'app_metadata' ->> 'password_setup_required', 'false') = 'true' then
    raise exception 'sign in with your password first' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.assert_sign_in_ok() from public, anon;
grant execute on function public.assert_sign_in_ok() to authenticated, service_role;

create or replace function public.assert_authenticated()
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.assert_sign_in_ok();
  return v_uid;
end;
$$;

create or replace function public.assert_tenant_role(p_roles public.tenant_role_enum[])
returns public.tenant_users
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_uid    uuid := (select auth.uid());
  v_tenant uuid := public.jwt_tenant_id();
  v_me     public.tenant_users;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.assert_sign_in_ok();
  if v_tenant is null then
    raise exception 'no active tenant selected' using errcode = '42501';
  end if;

  select * into v_me
  from public.tenant_users tu
  where tu.tenant_id = v_tenant
    and tu.profile_id = v_uid
    and tu.status = 'ACTIVE';

  if not found then
    raise exception 'not an active member of the selected tenant' using errcode = '42501';
  end if;
  if p_roles is not null and not (v_me.role = any (p_roles)) then
    raise exception 'role % may not perform this operation', v_me.role using errcode = '42501';
  end if;
  return v_me;
end;
$$;

create or replace function public.assert_platform_role(p_roles public.platform_role_enum[])
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.platform_role_enum;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.assert_sign_in_ok();
  select p.platform_role into v_role from public.profiles p where p.id = v_uid;
  if v_role is null or p_roles is null or not (v_role = any (p_roles)) then
    raise exception 'not permitted for this platform role' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- ── 5. the field-manager dashboard: DSM in place of DSA ─────────────────
-- Recreated from 20261203120000 with one change of meaning: the DSM (the
-- Direct Sales Manager) reads their own team, themselves and the DSAs who
-- report to them; the DSA (the Direct Sales Agent) is refused (42501).
create or replace function public.get_field_manager_dashboard(p_bucket text default 'today')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me        public.tenant_users := public.assert_tenant_role(
                array['ZSM', 'TM', 'ASM', 'DSM', 'CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN']::public.tenant_role_enum[]);
  w           record;
  v_read_only boolean := v_me.role in ('CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN');
  v_all       boolean := v_me.role in ('CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN');
  v_zones     uuid[] := '{}';
  v_terr      uuid[] := '{}';
  v_null_terr boolean := false;
  v_team      uuid[] := '{}';   -- profile ids (DSM: self and reports)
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
  else -- DSM
    v_kind := 'team';
    select array[v_me.profile_id] || coalesce(array_agg(tu.profile_id order by tu.profile_id), '{}') into v_team
      from public.tenant_users tu
     where tu.tenant_id = v_me.tenant_id and tu.reports_to_id = v_me.id;
    select coalesce(jsonb_agg(t.territory_name), '[]'::jsonb) into v_labels
      from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
  end if;

  -- warehouses: the tenant; a ZSM's territories plus territory-less (central)
  -- warehouses; a TM, ASM or DSM's own territory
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
    -- rep (ZSA, ASA, and a DSM's own team) in the window: placed and not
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
