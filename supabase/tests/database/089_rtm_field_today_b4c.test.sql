-- Slice B4c (user go-ahead 2026-12-04): get_field_agent_today, the ZSA and
-- ASA "Today" home. Scope per role, today's route and check-ins, trade
-- orders placed today, shops covered, tenant isolation, live membership, no
-- shop or buyer contact in the reply, grants, and no Monvelo table read.
begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: 01 ZSM · 02 ZSA (Ekiti zone) · 03 TM (Ikeja) · 04 ASA (Ikeja/Allen)
--     05 ASA (Ikeja/Opebi, no route) · 06 DISABLED ASA · 07 DSA
-- T2: 15 ZSA
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('21000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('51000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.pt(lng float8, lat float8) returns extensions.geometry language sql as $$
  select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) $$;

insert into auth.users (id, phone, phone_confirmed_at)
select pg_temp.p(n), '234810000' || lpad(n::text, 4, '0'), now() from generate_series(1, 15) n;

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('31000000-0000-0000-0000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('31000000-0000-0000-0000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('41000000-0000-0000-0000-000000000001', pg_temp.t1(), '31000000-0000-0000-0000-000000000001', 'Ikeja'),
  ('41000000-0000-0000-0000-000000000002', pg_temp.t1(), '31000000-0000-0000-0000-000000000001', 'Ikorodu'),
  ('41000000-0000-0000-0000-000000000011', pg_temp.t2(), '31000000-0000-0000-0000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('61000000-0000-0000-0000-000000000001', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', 'Allen'),
  ('61000000-0000-0000-0000-000000000002', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', 'Opebi');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1),  pg_temp.t1(), pg_temp.p(1),  'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(3),  pg_temp.t1(), pg_temp.p(3),  'TM',  null, '41000000-0000-0000-0000-000000000001', null, null, 'ACTIVE', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(2),  pg_temp.t1(), pg_temp.p(2),  'ZSA', '31000000-0000-0000-0000-000000000001', null, null, pg_temp.tu(1), 'ACTIVE', true),
  (pg_temp.tu(4),  pg_temp.t1(), pg_temp.p(4),  'ASA', null, '41000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000001', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(5),  pg_temp.t1(), pg_temp.p(5),  'ASA', null, '41000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000002', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(6),  pg_temp.t1(), pg_temp.p(6),  'ASA', null, '41000000-0000-0000-0000-000000000001', '61000000-0000-0000-0000-000000000001', pg_temp.tu(3), 'DISABLED', true),
  (pg_temp.tu(7),  pg_temp.t1(), pg_temp.p(7),  'DSA', null, '41000000-0000-0000-0000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1) where id = '31000000-0000-0000-0000-000000000001';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(14), pg_temp.t2(), pg_temp.p(14), 'ZSM', null, null, null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(14) where id = '31000000-0000-0000-0000-000000000011';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(15), pg_temp.t2(), pg_temp.p(15), 'ZSA', '31000000-0000-0000-0000-000000000011', null, null, pg_temp.tu(14), 'ACTIVE', true);

-- shops: Ikeja 2, Ikorodu 1 (TEAFAIR); one in SUREACH's Ikeja B
insert into public.retail_shops (id, shop_name, contact_phone, density_category, location) values
  ('91000000-0000-0000-0000-000000000001', 'Secret Shop One', '+2348077700001', 'MARKET_SQUARE', pg_temp.pt(3.35, 6.60)),
  ('91000000-0000-0000-0000-000000000002', 'Secret Shop Two', '+2348077700002', 'MARKET_SQUARE', pg_temp.pt(3.36, 6.61)),
  ('91000000-0000-0000-0000-000000000003', 'Secret Shop Three', '+2348077700003', 'SUBURBAN', pg_temp.pt(3.50, 6.62)),
  ('91000000-0000-0000-0000-000000000004', 'Secret Shop Four', '+2348077700004', 'SUBURBAN', pg_temp.pt(3.37, 6.63));
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by) values
  (pg_temp.t1(), '91000000-0000-0000-0000-000000000001', '41000000-0000-0000-0000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), '91000000-0000-0000-0000-000000000002', '41000000-0000-0000-0000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), '91000000-0000-0000-0000-000000000003', '41000000-0000-0000-0000-000000000002', pg_temp.p(1)),
  (pg_temp.t2(), '91000000-0000-0000-0000-000000000004', '41000000-0000-0000-0000-000000000011', pg_temp.p(14));

-- routes: the ASA 04 has today's IN_PROGRESS route (3 stops), a cancelled
-- one made later today and yesterday's; the SUREACH ZSA has one too
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Lagos')::date $$;
insert into public.routes (id, tenant_id, territory_id, assigned_staff_id, route_date, status, created_at) values
  ('a1000000-0000-0000-0000-000000000001', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', pg_temp.p(4), pg_temp.today(), 'IN_PROGRESS', now() - interval '2 hours'),
  ('a1000000-0000-0000-0000-000000000002', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', pg_temp.p(4), pg_temp.today(), 'CANCELLED', now() - interval '1 hour'),
  ('a1000000-0000-0000-0000-000000000003', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', pg_temp.p(4), pg_temp.today() - 1, 'COMPLETED', now() - interval '1 day'),
  ('a1000000-0000-0000-0000-000000000011', pg_temp.t2(), '41000000-0000-0000-0000-000000000011', pg_temp.p(15), pg_temp.today(), 'PLANNED', now());
insert into public.route_waypoints (id, tenant_id, route_id, seq, landmark_name, location) values
  ('b1000000-0000-0000-0000-000000000001', pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 1, 'Allen roundabout', pg_temp.pt(3.35, 6.60)),
  ('b1000000-0000-0000-0000-000000000002', pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 2, 'Opebi junction', pg_temp.pt(3.36, 6.60)),
  ('b1000000-0000-0000-0000-000000000003', pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 3, 'Toyin street', pg_temp.pt(3.37, 6.60)),
  ('b1000000-0000-0000-0000-000000000004', pg_temp.t1(), 'a1000000-0000-0000-0000-000000000002', 1, 'Cancelled stop', pg_temp.pt(3.38, 6.60));
-- stop 1 twice inside its geofence, stop 2 once inside, stop 3 only outside,
-- and a check-in by someone else on stop 3: 2 stops visited
insert into public.field_check_ins (tenant_id, route_id, waypoint_id, user_id, location, captured_at, within_geofence) values
  (pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', pg_temp.p(4), pg_temp.pt(3.35, 6.60), now(), true),
  (pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', pg_temp.p(4), pg_temp.pt(3.35, 6.60), now(), true),
  (pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', pg_temp.p(4), pg_temp.pt(3.36, 6.60), now(), true),
  (pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000003', pg_temp.p(4), pg_temp.pt(3.40, 6.60), now(), false),
  (pg_temp.t1(), 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000003', pg_temp.p(5), pg_temp.pt(3.37, 6.60), now(), true);

-- orders, written directly (triggers off) at fixed points of the Lagos day
create function pg_temp.today_at() returns timestamptz language sql as $$
  select (pg_temp.today()::timestamp at time zone 'Africa/Lagos') + (now() - (pg_temp.today()::timestamp at time zone 'Africa/Lagos')) / 2 $$;
set local session_replication_role = replica;
insert into public.orders (id, tenant_id, channel, agent_id, teafair_agent_id, territory_id, total_amount, status, created_at) values
  -- ASA 04 today: 1000 PAID + 700 PENDING count; CANCELLED, REFUNDED, RETAIL and yesterday do not
  ('81000000-0000-0000-0000-000000000001', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 1000, 'PAID',      pg_temp.today_at()),
  ('81000000-0000-0000-0000-000000000002', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 700,  'PENDING',   pg_temp.today_at()),
  ('81000000-0000-0000-0000-000000000003', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 500,  'CANCELLED', pg_temp.today_at()),
  ('81000000-0000-0000-0000-000000000004', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 400,  'REFUNDED',  pg_temp.today_at()),
  ('81000000-0000-0000-0000-000000000005', pg_temp.t1(), 'RETAIL',      pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 300,  'PAID',      pg_temp.today_at()),
  ('81000000-0000-0000-0000-000000000006', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4), pg_temp.p(4), '41000000-0000-0000-0000-000000000001', 900,  'DELIVERED', (pg_temp.today()::timestamp at time zone 'Africa/Lagos') - interval '1 minute'),
  -- another ASA's order in the same area is not 04's
  ('81000000-0000-0000-0000-000000000007', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(5), pg_temp.p(5), '41000000-0000-0000-0000-000000000001', 250,  'PAID',      pg_temp.today_at()),
  -- ZSA 02 today: 2500
  ('81000000-0000-0000-0000-000000000008', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(2), pg_temp.p(2), '41000000-0000-0000-0000-000000000002', 2500, 'PAID',      pg_temp.today_at()),
  -- SUREACH: the same person-shaped data in another tenant
  ('81000000-0000-0000-0000-000000000009', pg_temp.t2(), 'FIELD_SALES', pg_temp.p(15), pg_temp.p(15), '41000000-0000-0000-0000-000000000011', 9999, 'PAID',  pg_temp.today_at());
insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone) values
  ('81000000-0000-0000-0000-000000000001', pg_temp.t1(), '41000000-0000-0000-0000-000000000001', 'Buyer Secret', '+2348011112222');
set local session_replication_role = origin;

create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
grant execute on function pg_temp.p(int), pg_temp.tu(int), pg_temp.t1(), pg_temp.t2() to authenticated;
create table pg_temp.r (who text primary key, body jsonb);
grant all on pg_temp.r to authenticated;
create function pg_temp.read_as(p_who text, n int, p_tenant uuid) returns void language plpgsql as $f$
begin
  perform pg_temp.act_as(pg_temp.p(n), p_tenant);
  insert into pg_temp.r values (p_who, public.get_field_agent_today());
  perform set_config('role', 'postgres', true);
end;
$f$;
grant execute on function pg_temp.read_as(text, int, uuid) to authenticated;

select pg_temp.read_as('asa', 4, pg_temp.t1());
select pg_temp.read_as('asa5', 5, pg_temp.t1());
select pg_temp.read_as('zsa', 2, pg_temp.t1());
select pg_temp.read_as('t2zsa', 15, pg_temp.t2());
create function pg_temp.g(p_who text) returns jsonb language sql as $$ select body from pg_temp.r where who = p_who $$;

-- ── route ───────────────────────────────────────────────────────────────
select is(pg_temp.g('asa') #>> '{route,assigned}', 'true', 'ASA: today''s route is assigned');
select is(pg_temp.g('asa') #>> '{route,status}', 'IN_PROGRESS', 'the cancelled route made later does not replace it');
select is((pg_temp.g('asa') #>> '{route,stops}')::int, 3, 'three stops on today''s route');
select is((pg_temp.g('asa') #>> '{route,visited}')::int, 2, 'a stop counts once, only inside its geofence, only the agent''s own');
select is(pg_temp.g('zsa') -> 'route', '{"assigned": false}'::jsonb, 'ZSA with no route today: assigned false, not missing');
select is(pg_temp.g('t2zsa') #>> '{route,status}', 'PLANNED', 'SUREACH ZSA reads their own tenant''s route');

-- ── trade orders today ──────────────────────────────────────────────────
select is((pg_temp.g('asa') #>> '{orders_today,count}')::int, 2, 'ASA: PAID and PENDING trade orders placed today');
select is(pg_temp.g('asa') #>> '{orders_today,total}', '1700.00', 'cancelled, refunded, retail and yesterday''s left out');
select is(pg_temp.g('asa5') #>> '{orders_today,total}', '250.00', 'another ASA sees only their own orders');
select is(pg_temp.g('zsa') #>> '{orders_today,total}', '2500.00', 'ZSA: their own orders');
select is(pg_temp.g('t2zsa') #>> '{orders_today,total}', '9999.00', 'SUREACH: only SUREACH orders');
select is(jsonb_typeof(pg_temp.g('asa') #> '{orders_today,total}'), 'string', 'money is a decimal string');

-- ── shops covered and scope ─────────────────────────────────────────────
select is((pg_temp.g('asa') #>> '{shops_covered,count}')::int, 2, 'ASA: the shops of their area''s territory');
select is(pg_temp.g('asa') #>> '{shops_covered,in}', 'territory', 'ASA: the count is labelled as the territory''s');
select is((pg_temp.g('zsa') #>> '{shops_covered,count}')::int, 3, 'ZSA: every territory of their zone');
select is(pg_temp.g('zsa') #>> '{shops_covered,in}', 'zone', 'ZSA: the count is the zone''s');
select is((pg_temp.g('t2zsa') #>> '{shops_covered,count}')::int, 1, 'SUREACH ZSA: SUREACH coverage only');
select is(pg_temp.g('asa') -> 'scope', '{"kind": "area", "label": "Allen"}'::jsonb, 'ASA scope: their area');
select is(pg_temp.g('zsa') -> 'scope', '{"kind": "zone", "label": "Ekiti"}'::jsonb, 'ZSA scope: their zone');
select is(pg_temp.g('asa') ->> 'role', 'ASA', 'the reply names the live role');

-- ── NDPA: counts only ───────────────────────────────────────────────────
select ok(pg_temp.g('asa')::text !~ '(Secret|\+234|2348)', 'no shop name, shop phone or buyer contact in the reply');
select ok(not (pg_temp.g('asa') ? 'shops') and not (pg_temp.g('asa') #> '{route}' ? 'waypoints'),
          'no shop list and no waypoint list in the reply');

-- ── who may read ────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select throws_ok($$select public.get_field_agent_today()$$, '42501', null, 'a TM is refused');
select pg_temp.act_as(pg_temp.p(7), pg_temp.t1());
select throws_ok($$select public.get_field_agent_today()$$, '42501', null, 'a DSA is refused');
select pg_temp.act_as(pg_temp.p(6), pg_temp.t1());
select throws_ok($$select public.get_field_agent_today()$$, '42501', null, 'a DISABLED ASA is refused (live membership)');
select pg_temp.act_as(pg_temp.p(4), pg_temp.t2());
select throws_ok($$select public.get_field_agent_today()$$, '42501', null, 'a claim to a tenant one is not in is refused');

-- ── grants and shape ────────────────────────────────────────────────────
reset role;
select ok(has_function_privilege('authenticated', 'public.get_field_agent_today()', 'execute'), 'the app may call it');
select ok(not has_function_privilege('anon', 'public.get_field_agent_today()', 'execute'), 'anon may not');
select ok((select prosecdef and proconfig @> array['search_path=public, pg_temp'] from pg_proc
            where oid = 'public.get_field_agent_today()'::regprocedure),
          'SECURITY DEFINER with a pinned search_path');
select ok((select prosrc !~ '(^|[^a-z_])monvelo_[a-z]' from pg_proc where oid = 'public.get_field_agent_today()'::regprocedure),
          'it reads no Monvelo table (A6 §15)');

select * from finish();
rollback;
