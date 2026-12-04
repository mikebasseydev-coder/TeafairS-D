-- Slice B4c (user go-ahead 2026-12-04): the ZSA and ASA "Today" home.
--
-- Locked answers (user, 2026-12-04):
--   - tiles: today's route (status, stops checked in), trade orders placed
--     today (count and naira), shops covered, holds to decide (Monvelo's own
--     read, not this one) and "Waiting to send" (the device's queue counts);
--   - read live and uncached: no gateway, no Redis entry;
--   - the INFORMAL_STOCKIST home is deferred: there is no such Teafair role
--     (tenant_role_enum), and it waits for its own ruling;
--   - sign-in is unchanged (staff passwords are their own decision).
--
-- Domain: nothing here names a Monvelo table (A6 §15; pgTAP 045 holds it).
-- Trade orders are ordinary orders (channel FIELD_SALES, place_trade_order).
--
-- Scope (the RPC decides it; the client names no tenant, zone or area):
--   ZSA  route and orders: their own; shops: every territory of their zone
--        (tenant_users.zone_id);
--   ASA  route and orders: their own; shops: their area's territory. Shops
--        carry no area (tenant_shop_coverage is per territory), so the count
--        is the territory's and the reply says so.
--
-- NDPA (data minimisation): counts and totals only. No shop name, phone,
-- address or location, and no buyer contact (A2).

create function public.get_field_agent_today()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(array['ZSA', 'ASA']::public.tenant_role_enum[]);
  v_today   date := (now() at time zone 'Africa/Lagos')::date;
  v_start   timestamptz := (v_today::timestamp at time zone 'Africa/Lagos');
  v_terr    uuid[] := '{}';
  v_label   text;
  v_shops_in text;
  v_route   public.routes;
  v_route_j jsonb;
  v_orders  jsonb;
  v_shops   integer;
begin
  if v_me.role = 'ZSA' then
    select z.zone_name into v_label
      from public.zones z where z.tenant_id = v_me.tenant_id and z.id = v_me.zone_id;
    select coalesce(array_agg(t.id order by t.id), '{}') into v_terr
      from public.territories t where t.tenant_id = v_me.tenant_id and t.zone_id = v_me.zone_id;
    v_shops_in := 'zone';
  else
    select a.area_name, array[a.territory_id] into v_label, v_terr
      from public.areas a where a.tenant_id = v_me.tenant_id and a.id = v_me.area_id;
    if coalesce(cardinality(v_terr), 0) = 0 and v_me.territory_id is not null then
      v_terr := array[v_me.territory_id];
    end if;
    v_terr := coalesce(v_terr, '{}');
    v_shops_in := 'territory';
  end if;

  -- today's route: the latest one not cancelled
  select r.* into v_route
    from public.routes r
   where r.tenant_id = v_me.tenant_id and r.assigned_staff_id = v_me.profile_id
     and r.route_date = v_today and r.status <> 'CANCELLED'
   order by r.created_at desc, r.id
   limit 1;
  if v_route.id is null then
    v_route_j := jsonb_build_object('assigned', false);
  else
    v_route_j := jsonb_build_object(
      'assigned', true,
      'status', v_route.status,
      'stops', (select count(*)::int from public.route_waypoints w
                 where w.tenant_id = v_me.tenant_id and w.route_id = v_route.id),
      -- a stop counts once, and only for a check-in inside its geofence
      'visited', (select count(distinct c.waypoint_id)::int from public.field_check_ins c
                   where c.tenant_id = v_me.tenant_id and c.route_id = v_route.id
                     and c.user_id = v_me.profile_id and c.within_geofence and c.waypoint_id is not null));
  end if;

  -- trade orders placed today (Lagos day), cancelled and refunded left out
  select jsonb_build_object('count', count(*)::int,
                            'total', coalesce(sum(o.total_amount), 0)::numeric(15,2)::text)
    into v_orders
    from public.orders o
   where o.tenant_id = v_me.tenant_id and o.teafair_agent_id = v_me.profile_id
     and o.channel = 'FIELD_SALES' and o.created_at >= v_start
     and o.status not in ('CANCELLED', 'REFUNDED');

  select count(*)::int into v_shops
    from public.tenant_shop_coverage c
   where c.tenant_id = v_me.tenant_id and c.territory_id = any (v_terr);

  return jsonb_build_object(
    'role', v_me.role,
    'date', v_today,
    'scope', jsonb_build_object('kind', case v_me.role when 'ZSA' then 'zone' else 'area' end, 'label', v_label),
    'route', v_route_j,
    'orders_today', v_orders,
    'shops_covered', jsonb_build_object('count', v_shops, 'in', v_shops_in));
end;
$$;
revoke all on function public.get_field_agent_today() from public, anon, authenticated, service_role;
grant execute on function public.get_field_agent_today() to authenticated;
comment on function public.get_field_agent_today() is
  'B4c: the ZSA/ASA Today home: own route and trade orders today, shops covered in scope. Counts only (NDPA); read live, uncached.';
