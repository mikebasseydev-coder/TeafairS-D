-- Slice B4a (approved 2026-12-03): get_field_manager_dashboard, its scope per
-- role, tenant isolation, the read-only summary, the bucket check, money as
-- strings, no buyer contact in the reply, assert_live_membership, and the
-- service-role-only dashboard_cache_tenants.
begin;
create extension if not exists pgtap with schema extensions;

select plan(50);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: 01 ZSM (Ekiti) · 02 ZSA (Ekiti) · 03 TM (Ikeja) · 04 ASA (Ikeja/Allen) · 05 ASA (Ikeja/Opebi)
--     06 TM (Ikorodu) · 07 TENANT_ADMIN · 09 DSM (Ikeja, under 03) · 10 DSA (under 09)
--     11 DSA (Ikeja, under 03) · 12 DISABLED TM · 18 CSM · 19 ASM (Ikeja, under 03)
-- T2: 15 ZSM · 16 TM
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('50000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (id, phone, phone_confirmed_at)
select pg_temp.p(n), '234800000' || lpad(n::text, 4, '0'), now() from generate_series(1, 19) n;
update public.profiles set full_name = 'Agent ' || right(id::text, 2) where id in (select pg_temp.p(n) from generate_series(1, 19) n);

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('30000000-0000-0000-0000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('30000000-0000-0000-0000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('40000000-0000-0000-0000-000000000001', pg_temp.t1(), '30000000-0000-0000-0000-000000000001', 'Ikeja'),
  ('40000000-0000-0000-0000-000000000002', pg_temp.t1(), '30000000-0000-0000-0000-000000000001', 'Ikorodu'),
  ('40000000-0000-0000-0000-000000000011', pg_temp.t2(), '30000000-0000-0000-0000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('60000000-0000-0000-0000-000000000001', pg_temp.t1(), '40000000-0000-0000-0000-000000000001', 'Allen'),
  ('60000000-0000-0000-0000-000000000002', pg_temp.t1(), '40000000-0000-0000-0000-000000000001', 'Opebi');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1),  pg_temp.t1(), pg_temp.p(1),  'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(3),  pg_temp.t1(), pg_temp.p(3),  'TM',  null, '40000000-0000-0000-0000-000000000001', null, null, 'ACTIVE', true),
  (pg_temp.tu(6),  pg_temp.t1(), pg_temp.p(6),  'TM',  null, '40000000-0000-0000-0000-000000000002', null, null, 'ACTIVE', true),
  (pg_temp.tu(7),  pg_temp.t1(), pg_temp.p(7),  'TENANT_ADMIN', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(12), pg_temp.t1(), pg_temp.p(12), 'TM',  null, '40000000-0000-0000-0000-000000000001', null, null, 'DISABLED', true),
  (pg_temp.tu(18), pg_temp.t1(), pg_temp.p(18), 'CLIENT_SERVICE_MANAGER', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(15), pg_temp.t2(), pg_temp.p(15), 'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(16), pg_temp.t2(), pg_temp.p(16), 'TM',  null, '40000000-0000-0000-0000-000000000011', null, null, 'ACTIVE', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(2),  pg_temp.t1(), pg_temp.p(2),  'ZSA', '30000000-0000-0000-0000-000000000001', null, null, pg_temp.tu(1), 'ACTIVE', true),
  (pg_temp.tu(4),  pg_temp.t1(), pg_temp.p(4),  'ASA', null, '40000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(5),  pg_temp.t1(), pg_temp.p(5),  'ASA', null, '40000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000002', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(9),  pg_temp.t1(), pg_temp.p(9),  'DSM', null, '40000000-0000-0000-0000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(11), pg_temp.t1(), pg_temp.p(11), 'DSA', null, '40000000-0000-0000-0000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(19), pg_temp.t1(), pg_temp.p(19), 'ASM', null, '40000000-0000-0000-0000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(10), pg_temp.t1(), pg_temp.p(10), 'DSA', null, '40000000-0000-0000-0000-000000000001', null, pg_temp.tu(9), 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1)  where id = '30000000-0000-0000-0000-000000000001';
update public.zones set zsm_id = pg_temp.p(15) where id = '30000000-0000-0000-0000-000000000011';

insert into public.warehouses (id, tenant_id, name, kind, territory_id) values
  ('70000000-0000-0000-0000-000000000001', pg_temp.t1(), 'IKEJA', 'REGIONAL', '40000000-0000-0000-0000-000000000001'),
  ('70000000-0000-0000-0000-000000000002', pg_temp.t1(), 'IKORODU', 'REGIONAL', '40000000-0000-0000-0000-000000000002');
insert into public.central_products (tenant_id, sku_code, product_name, brand, category, nafdac_number, unit_price, wholesale_price, carton_units) values
  (pg_temp.t1(), 'DASH-TIGER', 'Tiger tea', 'Tiger', 'Beverages', 'A7-9001', 1200, 1000, 12),
  (pg_temp.t1(), 'DASH-PURE',  'Pure tea',  'Pure',  'Beverages', 'A7-9002', 1200, 1000, 6);
-- Ikeja: Tiger 20 less 10 reserved = 10 < 12 (low); Pure 100 (healthy)
-- Ikorodu: Tiger 15 (healthy on its own); summed with Ikeja it would hide nothing either way
insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, quantity_reserved) values
  (pg_temp.t1(), '70000000-0000-0000-0000-000000000001', 'DASH-TIGER', 'B1', 20, 10),
  (pg_temp.t1(), '70000000-0000-0000-0000-000000000001', 'DASH-PURE',  'B1', 100, 0),
  (pg_temp.t1(), '70000000-0000-0000-0000-000000000002', 'DASH-TIGER', 'B1', 15, 0);

-- orders: written directly (triggers off) at fixed points of the windows
create function pg_temp.today_at() returns timestamptz language sql as $$
  select w.cur_start + (w.cur_end - w.cur_start) / 2 from public.dashboard_window('today') w $$;
create function pg_temp.yesterday_at() returns timestamptz language sql as $$
  select w.prev_start + (w.prev_end - w.prev_start) / 2 from public.dashboard_window('today') w $$;
set local session_replication_role = replica;
insert into public.orders (id, tenant_id, channel, teafair_agent_id, territory_id, total_amount, status, created_at) values
  ('80000000-0000-0000-0000-000000000001', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4),  '40000000-0000-0000-0000-000000000001', 1000, 'PAID',      pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000002', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(2),  '40000000-0000-0000-0000-000000000001', 2500, 'DELIVERED', pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000003', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(2),  '40000000-0000-0000-0000-000000000002', 4000, 'PAID',      now() - interval '30 hours'),
  ('80000000-0000-0000-0000-000000000004', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4),  '40000000-0000-0000-0000-000000000001', 700,  'PENDING',   pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000005', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(10), null,                                   300,  'DELIVERED', pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000006', pg_temp.t2(), 'FIELD_SALES', pg_temp.p(16), '40000000-0000-0000-0000-000000000011', 9999, 'PAID',      pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000007', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4),  '40000000-0000-0000-0000-000000000001', 500,  'CANCELLED', pg_temp.today_at()),
  ('80000000-0000-0000-0000-000000000008', pg_temp.t1(), 'FIELD_SALES', pg_temp.p(4),  '40000000-0000-0000-0000-000000000001', 500,  'DELIVERED', pg_temp.yesterday_at());
-- the buyer's contact lives only in order_contacts (A2); it must never reach the reply
insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone) values
  ('80000000-0000-0000-0000-000000000001', pg_temp.t1(), '40000000-0000-0000-0000-000000000001', 'Buyer Secret', '+2348011112222');
insert into public.support_tickets (tenant_id, public_reference, kind, category, territory_id, assigned_to, status, system_key) values
  (pg_temp.t1(), 'TK-DASH01', 'SYSTEM', 'SYSTEM', '40000000-0000-0000-0000-000000000001', null,         'OPEN',        'dash-1'),
  (pg_temp.t1(), 'TK-DASH02', 'SYSTEM', 'SYSTEM', '40000000-0000-0000-0000-000000000002', pg_temp.p(6), 'IN_PROGRESS', 'dash-2'),
  (pg_temp.t2(), 'TK-DASH03', 'SYSTEM', 'SYSTEM', '40000000-0000-0000-0000-000000000011', null,         'OPEN',        'dash-3');
insert into public.payments (tenant_id, order_id, teafair_agent_id, amount, paystack_reference) values
  (pg_temp.t1(), '80000000-0000-0000-0000-000000000001', pg_temp.p(4), 1000, 'DASH-REF-1');
set local session_replication_role = origin;

create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
grant execute on function pg_temp.p(int), pg_temp.tu(int), pg_temp.t1(), pg_temp.t2() to authenticated;
-- one reply per persona, read as that persona and kept as postgres
create table pg_temp.r (who text primary key, body jsonb);
grant all on pg_temp.r to authenticated;
create function pg_temp.read_as(p_who text, n int, p_tenant uuid, p_bucket text) returns void language plpgsql as $f$
begin
  perform pg_temp.act_as(pg_temp.p(n), p_tenant);
  insert into pg_temp.r values (p_who, public.get_field_manager_dashboard(p_bucket));
  perform set_config('role', 'postgres', true);
end;
$f$;
grant execute on function pg_temp.read_as(text, int, uuid, text) to authenticated;

select pg_temp.read_as('zsm', 1, pg_temp.t1(), 'today');
select pg_temp.read_as('tm', 3, pg_temp.t1(), 'today');
select pg_temp.read_as('tm6', 6, pg_temp.t1(), 'today');
select pg_temp.read_as('tm6_7d', 6, pg_temp.t1(), '7d');
select pg_temp.read_as('asm', 19, pg_temp.t1(), 'today');
select pg_temp.read_as('dsm', 9, pg_temp.t1(), 'today');
select pg_temp.read_as('csm', 18, pg_temp.t1(), 'today');
select pg_temp.read_as('admin', 7, pg_temp.t1(), 'today');
select pg_temp.read_as('t2tm', 16, pg_temp.t2(), 'today');
create function pg_temp.g(p_who text) returns jsonb language sql as $$ select body from pg_temp.r where who = p_who $$;

-- ── scope per role ──────────────────────────────────────────────────────
select is(pg_temp.g('zsm') #>> '{sales,total}', '3800.00', 'ZSM: Ikeja + Ikorodu + territory-less paid/delivered today');
select is((pg_temp.g('zsm') #>> '{sales,orders}')::int, 3, 'ZSM: three sales today');
select is(pg_temp.g('zsm') #>> '{scope,kind}', 'zones', 'ZSM scope is their zones');
select is(pg_temp.g('zsm') -> 'scope' -> 'labels', '["Ekiti"]'::jsonb, 'ZSM scope is labelled by zone');
select is(pg_temp.g('tm') #>> '{sales,total}', '3500.00', 'TM Ikeja: own territory only');
select is(pg_temp.g('tm') -> 'scope' -> 'labels', '["Ikeja"]'::jsonb, 'TM scope is labelled by territory');
select is(pg_temp.g('tm6') #>> '{sales,total}', '0.00', 'TM Ikorodu: nothing paid today');
select is(pg_temp.g('tm6_7d') #>> '{sales,total}', '4000.00', 'TM Ikorodu, 7 days: the order 30 hours ago');
select is(pg_temp.g('asm') #>> '{sales,total}', '3500.00', 'ASM: their territory, as the TM');
select is(pg_temp.g('dsm') #>> '{sales,total}', '300.00', 'DSM: their team''s orders only');
select is(pg_temp.g('dsm') #>> '{scope,kind}', 'team', 'DSM scope is their team');
select is(pg_temp.g('csm') #>> '{sales,total}', '3800.00', 'CSM: the tenant''s total');
select is(pg_temp.g('admin') #>> '{sales,total}', '3800.00', 'TENANT_ADMIN: the tenant''s total');

-- ── tenant isolation ────────────────────────────────────────────────────
select is(pg_temp.g('t2tm') #>> '{sales,total}', '9999.00', 'SUREACH TM sees SUREACH only');
select ok(pg_temp.g('csm')::text not like '%9999%', 'no SUREACH figure in a TEAFAIR reply');
select is((pg_temp.g('t2tm') #>> '{tickets,open}')::int, 1, 'SUREACH tickets stay in SUREACH');

-- ── comparison and series ───────────────────────────────────────────────
select is(pg_temp.g('tm') #>> '{sales,previous_total}', '500.00', 'yesterday''s same span');
select is((pg_temp.g('tm') #>> '{sales,delta_pct}')::int, 600, 'delta against the previous span');
select is(jsonb_array_length(pg_temp.g('tm') -> 'sales' -> 'series'), 6, 'today has six 4-hour slots');
select is(jsonb_array_length(pg_temp.g('tm6_7d') -> 'sales' -> 'series'), 7, '7 days has seven daily slots');
select is((select sum((s ->> 'total')::numeric) from jsonb_array_elements(pg_temp.g('tm') -> 'sales' -> 'series') s),
          3500.00::numeric, 'the series adds up to the total');

-- ── tiles ───────────────────────────────────────────────────────────────
select is(pg_temp.g('tm') -> 'pipeline',
          '{"pending":1,"paid":1,"in_transit":0,"delivered":1,"cancelled":1,"refunded":0}'::jsonb,
          'pipeline: every status of today''s orders');
select is(pg_temp.g('zsm') -> 'awaiting_dispatch', '{"count":2,"overdue":1}'::jsonb,
          'awaiting dispatch: paid orders, overdue past 24 h');
select is(pg_temp.g('tm') -> 'awaiting_dispatch', '{"count":1,"overdue":0}'::jsonb, 'TM: Ikeja''s paid order');
select is((pg_temp.g('tm') #>> '{low_stock,count}')::int, 1, 'Q1: Tiger at Ikeja is under one carton (10 < 12)');
select is(pg_temp.g('tm') #>> '{low_stock,items,0,available}', '10.000', 'available is quantity less reserved');
select is(pg_temp.g('tm') #>> '{low_stock,items,0,warehouse}', 'IKEJA', 'low stock names the warehouse');
select is((pg_temp.g('tm6') #>> '{low_stock,count}')::int, 0, 'Ikorodu''s Tiger (15) is healthy');
select is((pg_temp.g('zsm') #>> '{low_stock,count}')::int, 1, 'per warehouse: Ikorodu''s surplus does not hide Ikeja');
select is(pg_temp.g('tm') -> 'tickets', '{"open":1,"in_progress":0}'::jsonb, 'TM tickets: Ikeja''s');
select is(pg_temp.g('zsm') -> 'tickets', '{"open":1,"in_progress":1}'::jsonb, 'ZSM tickets: both territories');

-- waiting on you
select is((pg_temp.g('zsm') -> 'waiting_on_you' -> 'items') @> '[{"kind":"tickets_unassigned","count":1}]', true,
          'ZSM: the unassigned Ikeja ticket waits on them');
select is((pg_temp.g('tm6') -> 'waiting_on_you' -> 'items') @> '[{"kind":"tickets_assigned","count":1}]', true,
          'TM Ikorodu: the ticket assigned to them');
select ok(pg_temp.g('tm')::text !~* 'monvelo|lender|financing',
          'nothing from the Monvelo domain in the cached reply (A6 §15; B4b reads it live)');

-- team: sales booked per field rep (placed, not cancelled or refunded)
select is(pg_temp.g('tm') -> 'team' -> 'field_reps', '{"total":2,"booking":1}'::jsonb, 'TM: two ASAs, one booked today');
select is((select r from jsonb_array_elements(pg_temp.g('tm') -> 'team' -> 'reps') r where r ->> 'role' = 'ASA' and (r ->> 'orders')::int > 0),
          jsonb_build_object('profile_id', pg_temp.p(4), 'full_name', 'Agent 04', 'role', 'ASA', 'orders', 2, 'booked', '1700.00'),
          'ASA 04 booked two orders (the pending one counts, the cancelled one does not)');
select is((pg_temp.g('tm') #>> '{team,active_by_role,ASA}')::int, 2, 'TM team counts ASAs in the territory');
select is(jsonb_array_length(pg_temp.g('zsm') -> 'team' -> 'reps'), 3, 'ZSM reps: the zone''s ZSA and both ASAs');
select is(pg_temp.g('dsm') #>> '{team,reps,0,booked}', '300.00', 'DSM reps: their own team');

-- ── read-only summary ───────────────────────────────────────────────────
select is((pg_temp.g('csm') ->> 'read_only')::boolean, true, 'CSM reads with no actions');
select ok(not (pg_temp.g('csm') ? 'waiting_on_you'), 'read-only: nothing waits on them (absent, not zero)');

-- ── contract ────────────────────────────────────────────────────────────
select is(jsonb_typeof(pg_temp.g('tm') -> 'sales' -> 'total'), 'string', 'money is a decimal string');
select ok(pg_temp.g('zsm')::text not like '%2348011112222%' and pg_temp.g('zsm')::text not like '%Buyer Secret%',
          'no buyer contact anywhere in the reply (A2)');

select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select throws_ok($$select public.get_field_manager_dashboard('week')$$, '22023', null, 'a bad bucket is 22023');
select pg_temp.act_as(pg_temp.p(11), pg_temp.t1());
select throws_ok($$select public.get_field_manager_dashboard('today')$$, '42501', null, 'the DSA (Direct Sales Agent) gets no dashboard (B8a: the DSM manages)');

-- ── assert_live_membership ──────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(12), pg_temp.t1());
select throws_ok($$select public.assert_live_membership()$$, '42501', null, 'a DISABLED member is refused');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t2());
select throws_ok($$select public.assert_live_membership()$$, '42501', null, 'a claim to a tenant one is not in is refused');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select is(public.assert_live_membership() -> 'role', '"TM"'::jsonb, 'an ACTIVE member gets their live role');

-- ── dashboard_cache_tenants: service role only ──────────────────────────
reset role;
select ok(not has_function_privilege('authenticated', 'public.dashboard_cache_tenants(uuid, text)', 'execute'),
          'the app cannot call the cache-tenant lookup');
select is(public.dashboard_cache_tenants(null, 'DASH-REF-1'), array[pg_temp.t1()], 'a Paystack reference gives its tenant');

select * from finish();
rollback;
