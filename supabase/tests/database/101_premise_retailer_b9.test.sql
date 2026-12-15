-- B9 (user 2026-12-14): the zero-inventory premise-based retailer. A DSA (or
-- its DSM) registers a PREMISE_RETAILER and pairs it with nearby verified shop
-- owners; the retailer books paid-first orders fulfilled by SHOP_PICKUP,
-- STOCKIST_PICKUP or DIRECT_DISPATCH. Nothing is earned or credited until the
-- 6-digit code is verified; then the shop owner gets 100% of the wholesale
-- value as stock credit plus the handling fee, and the retailer, the DSA and
-- the DSM their attribution. The shop owner redeems the credit on their own
-- bank transfer restock order.
begin;
create extension if not exists pgtap with schema extensions;

select plan(96);

create function pg_temp.act(p_uid uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated', 'amr', jsonb_build_array(jsonb_build_object('method', 'password')),
                              'app_metadata', jsonb_build_object('active_tenant_id', p_tenant))::text, true);
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('b9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n integer) returns uuid language sql immutable as
  $$ select ('b9080000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.s(n integer) returns uuid language sql immutable as
  $$ select ('b9050000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('b9090000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p() returns uuid language sql immutable as $$ select 'b9020000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.d() returns uuid language sql immutable as $$ select 'b9030000-0000-4000-8000-000000000001'::uuid $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.m(integer),
  pg_temp.s(integer), pg_temp.k(integer), pg_temp.t(), pg_temp.p(), pg_temp.d() to authenticated;

-- TEAFAIR, zone Kwara, territories P and Q: ZSM 1, TM 2 (P), LM 3 (reports to
-- CSM 4), CSM 4, FINANCE 5, TENANT_ADMIN 6, shop owners 7 and 8 (P), STOCKIST
-- 9 (runs depot D in P), DSM 10 (P, reports to TM 2) with DSAs 11 and 12, DSM
-- 13 with DSA 14; 15 and 16 are not yet members (the retailers); 17 owns shop E
-- with no membership.
set local session_replication_role = replica;
delete from vault.secrets where name = 'gateway_secret';
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'b9-' || n || '@rtm.local', now() from generate_series(1, 17) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Person ' || n, 'b9-' || n || '@rtm.local' from generate_series(1, 17) n
on conflict (id) do nothing;
update public.profiles set phone_number = '+2348011110015' where id = pg_temp.u(15);
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('b9010000-0000-4000-8000-000000000001', pg_temp.t(), 'Kwara', 'KW', pg_temp.u(1));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  (pg_temp.p(), pg_temp.t(), 'b9010000-0000-4000-8000-000000000001', 'Ilorin P'),
  ('b9020000-0000-4000-8000-000000000002', pg_temp.t(), 'b9010000-0000-4000-8000-000000000001', 'Offa Q');
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  (pg_temp.m(1), pg_temp.t(), pg_temp.u(1), 'ZSM', null, 'ACTIVE', true, null),
  (pg_temp.m(2), pg_temp.t(), pg_temp.u(2), 'TM', pg_temp.p(), 'ACTIVE', true, null),
  (pg_temp.m(4), pg_temp.t(), pg_temp.u(4), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  (pg_temp.m(3), pg_temp.t(), pg_temp.u(3), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, pg_temp.m(4)),
  (pg_temp.m(5), pg_temp.t(), pg_temp.u(5), 'FINANCE_OFFICER', null, 'ACTIVE', true, null),
  (pg_temp.m(6), pg_temp.t(), pg_temp.u(6), 'TENANT_ADMIN', null, 'ACTIVE', true, null),
  (pg_temp.m(7), pg_temp.t(), pg_temp.u(7), 'RETAIL_SHOP_OWNER', null, 'ACTIVE', true, null),
  (pg_temp.m(8), pg_temp.t(), pg_temp.u(8), 'RETAIL_SHOP_OWNER', null, 'ACTIVE', true, null),
  (pg_temp.m(9), pg_temp.t(), pg_temp.u(9), 'STOCKIST', pg_temp.p(), 'ACTIVE', true, null),
  (pg_temp.m(10), pg_temp.t(), pg_temp.u(10), 'DSM', pg_temp.p(), 'ACTIVE', true, pg_temp.m(2)),
  (pg_temp.m(11), pg_temp.t(), pg_temp.u(11), 'DSA', pg_temp.p(), 'ACTIVE', true, pg_temp.m(10)),
  (pg_temp.m(12), pg_temp.t(), pg_temp.u(12), 'DSA', pg_temp.p(), 'ACTIVE', true, pg_temp.m(10)),
  (pg_temp.m(13), pg_temp.t(), pg_temp.u(13), 'DSM', pg_temp.p(), 'ACTIVE', true, pg_temp.m(2)),
  (pg_temp.m(14), pg_temp.t(), pg_temp.u(14), 'DSA', pg_temp.p(), 'ACTIVE', true, pg_temp.m(13));
insert into public.warehouses (id, tenant_id, name, kind, territory_id, manager_id) values
  (pg_temp.d(), pg_temp.t(), 'B9-Depot', 'STOCKIST', pg_temp.p(), pg_temp.u(9)),
  ('b9030000-0000-4000-8000-000000000002', pg_temp.t(), 'B9-Regional', 'REGIONAL', pg_temp.p(), null);
update public.territories set trade_warehouse_id = pg_temp.d() where id = pg_temp.p();
insert into public.stockist_slas (tenant_id, warehouse_id, stockist_id, starts_on, custody_terms, shrinkage_tolerance_bps,
                                  handling_fee_kind, handling_fee_per_unit, decision_id, recorded_by)
values (pg_temp.t(), pg_temp.d(), pg_temp.u(9), current_date, 'Custody of consignment stock at the B9 depot.', 50,
        'PER_UNIT', 50, gen_random_uuid(), pg_temp.u(4));
insert into public.operational_states (state_code, app_enabled) values ('KW', true)
  on conflict (state_code) do update set app_enabled = true;
insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
values (pg_temp.t(), 'KW', true, false, gen_random_uuid())
  on conflict (tenant_id, state_code) do update set app_enabled = true;
insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, address_text, location)
select pg_temp.s(n), 'Shop ' || chr(64 + n) || ' B9', '+23480999900' || lpad(n::text, 2, '0'),
       case n when 1 then pg_temp.u(7) when 2 then pg_temp.u(8) when 3 then pg_temp.u(7) else pg_temp.u(17) end,
       'HIGH_DENSITY', n || ' Ilorin Road', extensions.st_setsrid(extensions.st_makepoint(4.55, 8.49), 4326)
  from generate_series(1, 5) n;
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
select pg_temp.t(), pg_temp.s(n), case when n = 3 then 'b9020000-0000-4000-8000-000000000002'::uuid else pg_temp.p() end,
       pg_temp.u(1)
  from generate_series(1, 5) n;
insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  ('b9060000-0000-4000-8000-000000000001', pg_temp.t(), pg_temp.d(), 'PURERIGIN-COCONUT-OIL-200ML', 'B9-1', 60,
   now() + interval '200 days');
-- the tenant's rates for this test: retailer 5%, DSA 2%, DSM 1%
update public.tenant_settings set premise_retailer_commission_bps = 500, dsa_commission_bps = 200,
                                  dsm_commission_bps = 100, shop_pickup_handling_fee_per_unit = 100
 where tenant_id = pg_temp.t();
set local session_replication_role = origin;
do $$ begin perform vault.create_secret('test-gw-secret', 'gateway_secret'); end $$;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;
create function pg_temp.g(p_k text) returns jsonb language sql as $$ select v from got where k = p_k $$;
create function pg_temp.oid(p_k text) returns uuid language sql as $$ select (v ->> 'order_id')::uuid from got where k = p_k $$;
grant execute on function pg_temp.g(text), pg_temp.oid(text) to authenticated;
create function pg_temp.line(n integer) returns jsonb language sql immutable as
  $$ select jsonb_build_array(jsonb_build_object('sku_code', 'PURERIGIN-COCONUT-OIL-200ML', 'qty', n)) $$;
grant execute on function pg_temp.line(integer) to authenticated;

-- ── registration: a DSA for itself, a DSM for a DSA of its team ─────────
select pg_temp.act(pg_temp.u(11), pg_temp.t());
insert into got select 'reg', public.register_premise_retailer(pg_temp.k(1), 'b9-15@rtm.local', 'Unity Mall Kiosk', 'mall',
                                                               '12 Unity Road, Ilorin');
select is(pg_temp.g('reg') ->> 'status', 'INVITED', 'a DSA registers a premise retailer: an INVITED membership');
select pg_temp.reset();
select is((select row(tu.role::text, tu.territory_id, tu.reports_to_id)::text from public.tenant_users tu
            where tu.id = (pg_temp.g('reg') ->> 'tenant_user_id')::uuid),
  row('PREMISE_RETAILER', pg_temp.p(), pg_temp.m(11))::text, 'in the DSA''s territory, reporting to the DSA');
select is((select row(a.dsa_id, a.premise_kind, a.status)::text from public.dsa_premise_retailers a
            where a.retailer_id = pg_temp.u(15)),
  row(pg_temp.u(11), 'MALL', 'ACTIVE')::text, 'the premise records its DSA and kind');
select pg_temp.act(pg_temp.u(11), pg_temp.t());
select is(public.register_premise_retailer(pg_temp.k(1), 'b9-15@rtm.local', 'Unity Mall Kiosk', 'mall',
                                           '12 Unity Road, Ilorin'),
  pg_temp.g('reg'), 'a replay returns the same reply');
select throws_ok($$ select public.register_premise_retailer(pg_temp.k(2), 'b9-7@rtm.local', 'Shop Owner Kiosk', 'SHOP', '1 Ilorin Road') $$,
  '23505', 'that person is already a member of this tenant', 'an existing member is not registered again');
select throws_ok($$ select public.register_premise_retailer(pg_temp.k(3), 'b9-16@rtm.local', 'School Tuck', 'SCHOOL', '3 Ilorin Road', pg_temp.m(12)) $$,
  '42501', 'a DSA registers retailers for themselves', 'a DSA never registers for another DSA');
select pg_temp.act(pg_temp.u(10), pg_temp.t());
select throws_ok($$ select public.register_premise_retailer(pg_temp.k(4), 'b9-16@rtm.local', 'School Tuck', 'SCHOOL', '3 Ilorin Road') $$,
  'P0001', 'choose the DSA who will supervise this retailer', 'a DSM names the DSA');
select throws_ok($$ select public.register_premise_retailer(pg_temp.k(5), 'b9-16@rtm.local', 'School Tuck', 'SCHOOL', '3 Ilorin Road', pg_temp.m(14)) $$,
  '42501', 'that DSA is not in your team', 'a DSM registers only for its own team');
insert into got select 'reg2', public.register_premise_retailer(pg_temp.k(6), 'b9-16@rtm.local', 'Unilorin Tuck Shop', 'SCHOOL',
                                                                '3 University Road, Ilorin', pg_temp.m(12));
select is((select a.dsa_id from public.dsa_premise_retailers a where a.retailer_id = pg_temp.u(16)), pg_temp.u(12),
  'a DSM registers a retailer for a DSA of its team');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.register_premise_retailer(pg_temp.k(7), 'b9-17@rtm.local', 'Office Kiosk', 'OFFICE', '9 Ilorin Road') $$,
  '42501', null, 'a TM does not register premise retailers');
-- both accept; a premise retailer signs in with a password
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select is(public.accept_tenant_invitation(pg_temp.k(8), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid) ->> 'status', 'ACTIVE',
  'the retailer accepts the invitation');
select pg_temp.act(pg_temp.u(16), pg_temp.t());
select lives_ok($$ select public.accept_tenant_invitation(pg_temp.k(9), (pg_temp.g('reg2') ->> 'tenant_user_id')::uuid) $$,
  'the second retailer accepts');
select pg_temp.reset();
select is(public.auth_sign_in_method(pg_temp.u(15)), 'PASSWORD', 'a premise retailer signs in with a password, never a code');

-- ── pairing nearby verified shop owners ─────────────────────────────────
select pg_temp.act(pg_temp.u(11), pg_temp.t());
insert into got select 'pairA', public.pair_retailer_shop(pg_temp.k(10), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(1));
select is(pg_temp.g('pairA') ->> 'status', 'ACTIVE', 'the DSA pairs its retailer with shop A');
select throws_ok($$ select public.pair_retailer_shop(pg_temp.k(11), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(3)) $$,
  'P0001', 'pair only a shop in the retailer''s territory whose owner is a verified Teafair shop owner',
  'a shop in another territory is refused');
select throws_ok($$ select public.pair_retailer_shop(pg_temp.k(12), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(5)) $$,
  'P0001', 'pair only a shop in the retailer''s territory whose owner is a verified Teafair shop owner',
  'a shop whose owner is not a shop-owner member is refused');
select throws_ok($$ select public.pair_retailer_shop(pg_temp.k(13), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(1)) $$,
  'P0001', 'this shop is already paired with the retailer', 'a pairing is made once');
select pg_temp.act(pg_temp.u(12), pg_temp.t());
select throws_ok($$ select public.pair_retailer_shop(pg_temp.k(14), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(2)) $$,
  '42501', 'that retailer is not yours to manage', 'another DSA never pairs someone else''s retailer');
select pg_temp.act(pg_temp.u(10), pg_temp.t());
insert into got select 'pairB', public.pair_retailer_shop(pg_temp.k(15), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.s(2));
select is(pg_temp.g('pairB') ->> 'status', 'ACTIVE', 'the DSA''s DSM pairs too');
select throws_ok($$ select public.unpair_retailer_shop(pg_temp.k(16), (pg_temp.g('pairB') ->> 'pairing_id')::uuid, 'short') $$,
  'P0001', 'give a reason of 10 to 300 characters', 'unpairing needs a reason');
select is(public.unpair_retailer_shop(pg_temp.k(17), (pg_temp.g('pairB') ->> 'pairing_id')::uuid, 'the shop closed for repairs') ->> 'status',
  'ENDED', 'the DSM unpairs shop B');

-- ── the retailer's shelf and home (no phone) ────────────────────────────
select pg_temp.act(pg_temp.u(15), pg_temp.t());
insert into got select 'cat', public.get_premise_catalogue();
select is(array[pg_temp.g('cat') ->> 'depot', pg_temp.g('cat') ->> 'warehouse', pg_temp.g('cat') ->> 'settlements',
                (jsonb_array_length(pg_temp.g('cat') -> 'shops'))::text],
  array['B9-Depot', 'B9-Depot', '["BANK_TRANSFER"]', '1'], 'the shelf: the depot, bank transfer only, one paired shop');
insert into got select 'home', public.get_reseller_home();
select is(array[pg_temp.g('home') #>> '{premise,name}', pg_temp.g('home') ->> 'dsa', pg_temp.g('home') #>> '{modes,SHOP_PICKUP}',
                pg_temp.g('home') #>> '{modes,STOCKIST_PICKUP}', pg_temp.g('home') #>> '{modes,DIRECT_DISPATCH}'],
  array['Unity Mall Kiosk', 'Person 11', 'true', 'true', 'true'], 'the home: premise, DSA and the three modes');
select ok((pg_temp.g('cat')::text || pg_temp.g('home')::text) !~ '\+?234[0-9]{8}', 'no phone in the retailer''s reads');

-- ── booking: three modes, bank transfer only ────────────────────────────
select throws_ok($$ select public.place_premise_order(pg_temp.k(20), pg_temp.line(3), 'SHOP_PICKUP', pg_temp.s(2)) $$,
  'P0001', 'that shop is not paired with your premise', 'an unpaired shop is refused');
select throws_ok($$ select public.place_premise_order(pg_temp.k(21), pg_temp.line(3), 'DIRECT_DISPATCH', null, 'MONVELO') $$,
  'P0001', 'a premise order is paid first by bank transfer, cleared by Finance', 'Monvelo is not offered for a premise');
select throws_ok($$ select public.place_premise_order(pg_temp.k(22), pg_temp.line(3), 'STOCKIST_PICKUP', pg_temp.s(1)) $$,
  'P0001', 'only a nearby shop pickup names a shop', 'only a shop pickup names a shop');
select throws_ok($$ select public.place_premise_order(pg_temp.k(23), pg_temp.line(2), 'DIRECT_DISPATCH') $$,
  'P0001', null, 'whole packs only (B7)');
insert into got select 'o1', public.place_premise_order(pg_temp.k(24), pg_temp.line(3), 'SHOP_PICKUP', pg_temp.s(1));
insert into got select 'o2', public.place_premise_order(pg_temp.k(25), pg_temp.line(3), 'STOCKIST_PICKUP');
insert into got select 'o3', public.place_premise_order(pg_temp.k(26), pg_temp.line(6), 'DIRECT_DISPATCH');
select pg_temp.reset();
select is((select row(o.retail_shop_id, o.fulfilment_warehouse_id, o.agent_id, o.placed_by, o.pickup_shop_id,
                      o.total_amount, o.settlement_method)::text from public.orders o where o.id = pg_temp.oid('o1')),
  row(null::uuid, null::uuid, pg_temp.u(11), pg_temp.u(15), pg_temp.s(1), 12000.00, 'BANK_TRANSFER')::text,
  'a shop pickup: no buying shop, no warehouse, the DSA accountable, the retailer the placer');
select is((select count(*)::integer from public.stock_reservations r where r.order_id = pg_temp.oid('o1')), 0,
  'a shop pickup reserves no Teafair stock');
select is((select row(a.status, a.dsa_id, a.dsm_id, a.units, a.goods_value, a.retailer_commission, a.dsa_commission,
                      a.dsm_commission)::text from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o1')),
  row('PENDING', pg_temp.u(11), pg_temp.u(10), 3.000, 12000.00, 600.00, 240.00, 120.00)::text,
  'attributed to the retailer, the DSA and the DSM at the tenant''s rates, PENDING');
select is((select array[a.retailer_commission_bps, a.dsa_commission_bps, a.dsm_commission_bps]
             from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o1')),
  array[500, 200, 100], 'the rates in force at booking are snapshotted on the order (2026-12-15)');
select throws_ok($$ update public.premise_sales_attributions set dsa_commission = 1, dsa_commission_bps = 1
                     where order_id = pg_temp.oid('o1') $$,
  '42501', 'an order''s commission is fixed when it is booked', 'a booked order''s commission never moves');
select is((select array[o.fulfilment_warehouse_id::text, (select sum(r.quantity)::text from public.stock_reservations r
                                                          where r.order_id = o.id and r.status = 'RESERVED')]
             from public.orders o where o.id = pg_temp.oid('o2')),
  array[pg_temp.d()::text, '3.000'], 'a stockist pickup reserves at the territory''s depot');
select is((select o.fulfilment_warehouse_id from public.orders o where o.id = pg_temp.oid('o3')), pg_temp.d(),
  'direct dispatch ships from the depot that serves the territory');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.place_premise_order(pg_temp.k(27), pg_temp.line(3), 'DIRECT_DISPATCH') $$,
  '42501', null, 'only a premise retailer books a premise order');

-- ── SHOP_PICKUP: pay first, the right shop owner, then the code ─────────
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select throws_ok($$ select public.ready_shop_pickup(pg_temp.k(30), pg_temp.oid('o1'), 'test-gw-secret') $$,
  'P0001', 'awaiting Finance: the bank transfer for this order has not been cleared', 'no handover before Finance clears');
select pg_temp.act(pg_temp.u(8), pg_temp.t());
select throws_ok($$ select public.ready_shop_pickup(pg_temp.k(31), pg_temp.oid('o1'), 'test-gw-secret') $$,
  '42501', 'not permitted to fulfil this order', 'another shop''s owner never hands it over');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok($$ select public.confirm_trade_order(pg_temp.k(32), pg_temp.oid('o1')) $$,
  '42501', 'not permitted to fulfil this order', 'the depot never fulfils a shop pickup');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok($$ select public.confirm_trade_order(pg_temp.k(33), pg_temp.oid('o1')) $$,
  '42501', 'not permitted to fulfil this order', 'nor does the logistics manager');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select lives_ok($$ select public.approve_trade_order_payment(pg_temp.k(34), pg_temp.oid('o1'), 'GTB-B9-0001') $$,
  'Finance clears the shop pickup''s transfer');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
insert into got select 'pk', public.get_shop_pickups();
select is((select row(e ->> 'stage', e ->> 'goods_value', e ->> 'handling_fee', e ->> 'collector')::text
             from jsonb_array_elements(pg_temp.g('pk') -> 'pickups') e where (e ->> 'order_id')::uuid = pg_temp.oid('o1')),
  row('AWAITING_FULFILMENT', '12000.00', '300.00', 'Unity Mall Kiosk')::text,
  'the shop owner sees the paid pickup: its value and the fee it will earn');
select ok(pg_temp.g('pk')::text !~ '\+?234[0-9]{8}', 'no phone in the shop owner''s pickups');
insert into got select 'ready', public.ready_shop_pickup(pg_temp.k(35), pg_temp.oid('o1'), 'test-gw-secret');
select is(array[pg_temp.g('ready') ->> 'status', pg_temp.g('ready') ->> 'destination_email', pg_temp.g('ready') ->> 'code_purpose',
                (pg_temp.g('ready') ->> 'code' ~ '^[0-9]{6}$')::text],
  array['IN_TRANSIT', 'b9-15@rtm.local', 'PICKUP', 'true'], 'ready for pickup: a 6-digit code for the retailer''s email');
select is(public.ready_shop_pickup(pg_temp.k(35), pg_temp.oid('o1'), 'test-gw-secret') ? 'code', false,
  'a replay carries no code');
select pg_temp.reset();
select is((select count(*)::integer from public.shop_stock_credits c where c.order_id = pg_temp.oid('o1')), 0,
  'no credit before the code is verified');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select is(public.confirm_trade_delivery(pg_temp.k(36), pg_temp.oid('o1'),
            case when pg_temp.g('ready') ->> 'code' = '000000' then '111111' else '000000' end) ->> 'reason',
  'INVALID', 'a wrong code is refused');
select pg_temp.reset();
select is((select array[(select count(*) from public.shop_stock_credits c where c.order_id = pg_temp.oid('o1'))::text,
                        (select a.status from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o1'))]),
  array['0', 'PENDING'], 'still nothing credited or earned after a wrong code');
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select throws_ok(format($$ select public.confirm_trade_delivery(%L, %L, %L) $$, pg_temp.k(37), pg_temp.oid('o1'), pg_temp.g('ready') ->> 'code'),
  '42501', 'not permitted to fulfil this order', 'the retailer cannot confirm its own pickup');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select is(public.confirm_trade_delivery(pg_temp.k(38), pg_temp.oid('o1'), pg_temp.g('ready') ->> 'code') ->> 'confirmed',
  'true', 'the right code hands the goods over');
select pg_temp.reset();
select is((select array_agg(c.kind || ':' || c.units || ':' || c.amount order by c.kind) from public.shop_stock_credits c
            where c.order_id = pg_temp.oid('o1')),
  array['HANDLING:3.000:300.00', 'STOCK_REPLACEMENT:3.000:12000.00'],
  'the owner is credited 100% of the wholesale value and 100 a unit');
select is((select a.status from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o1')), 'EARNED',
  'the attribution is earned on the code');
select is(public.shop_credit_balance(pg_temp.t(), pg_temp.s(1)), 12300.00::numeric, 'shop A holds 12,300 of credit');
select is((select o.status from public.orders o where o.id = pg_temp.oid('o1')), 'DELIVERED', 'the order is complete');
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select is((select e ->> 'stage' from jsonb_array_elements(public.get_reseller_orders() -> 'orders') e
            where (e ->> 'order_id')::uuid = pg_temp.oid('o1')), 'COMPLETED', 'the retailer sees it collected');

-- ── STOCKIST_PICKUP: Finance and logistics first, the code to the retailer
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select lives_ok($$ select public.approve_trade_order_payment(pg_temp.k(40), pg_temp.oid('o2'), 'GTB-B9-0002') $$,
  'Finance clears the depot pickup');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok($$ select public.confirm_trade_order(pg_temp.k(41), pg_temp.oid('o2')) $$,
  'P0001', 'awaiting logistics: the logistics manager has not released this order''s stock', 'the LM releases first');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select lives_ok($$ select public.approve_trade_stock_release(pg_temp.k(42), pg_temp.oid('o2')) $$, 'the LM releases it');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select lives_ok($$ select public.confirm_trade_order(pg_temp.k(43), pg_temp.oid('o2')) $$, 'the stockist confirms');
insert into got select 'desk', public.get_stockist_orders();
select is((select row(e ->> 'shop_name', e ->> 'fulfilment_mode', e ->> 'customer_kind')::text
             from jsonb_array_elements(pg_temp.g('desk') -> 'to_dispatch') e where (e ->> 'order_id')::uuid = pg_temp.oid('o2')),
  row('Unity Mall Kiosk', 'STOCKIST_PICKUP', 'PREMISE')::text, 'the depot sees the premise and the mode');
select ok(pg_temp.g('desk')::text !~ '\+?234[0-9]{8}', 'no phone in the depot''s orders');
insert into got select 'disp', public.dispatch_trade_order(pg_temp.k(44), pg_temp.oid('o2'), null, 'test-gw-secret');
select is(array[pg_temp.g('disp') ->> 'destination_email', pg_temp.g('disp') ->> 'code_purpose'],
  array['b9-15@rtm.local', 'PICKUP'], 'the depot''s code goes to the retailer, worded for a pickup');
select is(public.get_active_delivery_contact(pg_temp.oid('o2')) ->> 'contact_phone', '+2348011110015',
  'the stockist reads the retailer''s number just in time');
select pg_temp.reset();
select is((select count(*)::integer from public.audit_logs l
            where l.operation = 'TRADE_DELIVERY_CONTACT_VIEWED' and l.entity_id = pg_temp.u(15)::text
              and l.after::text !~ '234'), 1, 'audited without the number');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select is(public.confirm_trade_delivery(pg_temp.k(45), pg_temp.oid('o2'), pg_temp.g('disp') ->> 'code') ->> 'confirmed', 'true',
  'the retailer collects with its code');
select pg_temp.reset();
select is((select array[(select a.status from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o2')),
                        (select count(*) from public.shop_stock_credits c where c.order_id = pg_temp.oid('o2'))::text,
                        (select f.fee_amount from public.stockist_handling_fees f where f.order_id = pg_temp.oid('o2'))::text]),
  array['EARNED', '0', '150.00'], 'a depot pickup: attribution earned, no shop credit, the depot''s SLA fee');

-- ── DIRECT_DISPATCH: cancelled before Finance, it earns nothing ─────────
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select is(public.cancel_premise_order(pg_temp.k(50), pg_temp.oid('o3')) ->> 'status', 'CANCELLED',
  'the retailer cancels an uncleared order');
select throws_ok($$ select public.cancel_premise_order(pg_temp.k(51), pg_temp.oid('o1')) $$,
  'P0001', 'Finance has cleared this order, so it is no longer cancelled here; ask Teafair for a refund',
  'a cleared order is not cancelled here');
select pg_temp.reset();
select is((select array[(select a.status from public.premise_sales_attributions a where a.order_id = pg_temp.oid('o3')),
                        (select count(*) from public.stock_reservations r
                          where r.order_id = pg_temp.oid('o3') and r.status = 'RESERVED')::text]),
  array['VOID', '0'], 'a cancelled order voids its attribution and frees its stock');

-- ── the shop owner redeems the credit on their own restock ──────────────
select pg_temp.act(pg_temp.u(7), pg_temp.t());
insert into got select 'r5', public.place_trade_order(pg_temp.k(60), pg_temp.s(1), pg_temp.line(3), null, 'BANK_TRANSFER');
insert into got select 'r4', public.place_trade_order(pg_temp.k(61), pg_temp.s(1), pg_temp.line(6), null, 'BANK_TRANSFER');
insert into got select 'a5', public.apply_shop_stock_credit(pg_temp.k(62), pg_temp.oid('r5'));
select is(array[pg_temp.g('a5') ->> 'credit_applied', pg_temp.g('a5') ->> 'to_pay', pg_temp.g('a5') ->> 'paid'],
  array['12000.00', '0.00', 'true'], 'credit pays a 12,000 restock in full');
select pg_temp.reset();
select ok(public.trade_payment_cleared(pg_temp.t(), pg_temp.oid('r5')), 'a credit-paid order counts as cleared');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok($$ select public.approve_trade_order_payment(pg_temp.k(63), pg_temp.oid('r5'), 'GTB-B9-0005') $$,
  'P0001', 'this order''s transfer is already cleared', 'Finance has nothing left to clear on it');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
insert into got select 'a4', public.apply_shop_stock_credit(pg_temp.k(64), pg_temp.oid('r4'));
select is(array[pg_temp.g('a4') ->> 'credit_applied', pg_temp.g('a4') ->> 'to_pay', pg_temp.g('a4') ->> 'paid'],
  array['300.00', '23700.00', 'false'], 'the rest of the credit pays part of a 24,000 restock');
select throws_ok($$ select public.apply_shop_stock_credit(pg_temp.k(65), pg_temp.oid('r4')) $$,
  'P0001', 'credit is already applied to this order', 'credit is applied once per order');
select throws_ok($$ select public.apply_shop_stock_credit(pg_temp.k(66), pg_temp.oid('o1')) $$,
  'P0001', 'use your credit on your own shop''s bank transfer order', 'never on someone else''s order');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select is((select e ->> 'to_pay' from jsonb_array_elements(public.get_trade_payments_to_clear() -> 'to_clear') e
            where (e ->> 'order_id')::uuid = pg_temp.oid('r4')), '23700.00', 'Finance sees what is left to pay');
select is(public.approve_trade_order_payment(pg_temp.k(67), pg_temp.oid('r4'), 'GTB-B9-0004') ->> 'amount', '23700.00',
  'and clears that amount');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select is((select e ->> 'available' from jsonb_array_elements(public.get_shop_pickups() -> 'credits') e
            where (e ->> 'shop_id')::uuid = pg_temp.s(1)), '0.00', 'the shop''s credit is used up');
select throws_ok($$ select public.apply_shop_stock_credit(pg_temp.k(68), pg_temp.oid('r4')) $$,
  'P0001', 'this order is already paid', 'a cleared order takes no more credit');

-- ── the DSA's workspace and the DSM's team ──────────────────────────────
select pg_temp.act(pg_temp.u(11), pg_temp.t());
insert into got select 'ws11', public.get_dsa_workspace();
select is(array[jsonb_array_length(pg_temp.g('ws11') -> 'retailers'), jsonb_array_length(pg_temp.g('ws11') -> 'orders'),
                jsonb_array_length(pg_temp.g('ws11') #> '{retailers,0,pairings}')],
  array[1, 3, 1], 'the DSA: its retailer, its three orders, one live pairing');
select is(array[pg_temp.g('ws11') #>> '{earnings,earned}', pg_temp.g('ws11') #>> '{earnings,pending}',
                pg_temp.g('ws11') #>> '{earnings,earned_value}'],
  array['480.00', '0', '24000.00'], 'the DSA earned 2% of the two collected orders; the cancelled one earns nothing');
select ok(pg_temp.g('ws11')::text !~ '\+?234[0-9]{8}', 'no phone in the DSA''s workspace');
select pg_temp.act(pg_temp.u(10), pg_temp.t());
insert into got select 'ws10', public.get_dsa_workspace();
select is(array[jsonb_array_length(pg_temp.g('ws10') -> 'retailers'), jsonb_array_length(pg_temp.g('ws10') -> 'dsas')],
  array[2, 2], 'the DSM sees both DSAs and both retailers of its team');
select is(pg_temp.g('ws10') #>> '{earnings,earned}', '240.00', 'the DSM earned 1% of the collected orders');
select pg_temp.act(pg_temp.u(14), pg_temp.t());
select is(jsonb_array_length(public.get_dsa_workspace() -> 'retailers'), 0, 'another team''s DSA sees none of them');
select pg_temp.act(pg_temp.u(11), pg_temp.t());
select throws_ok($$ select public.reassign_premise_retailer(pg_temp.k(70), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.m(12)) $$,
  '42501', null, 'a DSA does not reassign');
select pg_temp.act(pg_temp.u(10), pg_temp.t());
select lives_ok($$ select public.reassign_premise_retailer(pg_temp.k(71), (pg_temp.g('reg') ->> 'tenant_user_id')::uuid, pg_temp.m(12)) $$,
  'the DSM moves the retailer to DSA 12');
select pg_temp.reset();
select is((select array[(select tu.reports_to_id from public.tenant_users tu
                          where tu.id = (pg_temp.g('reg') ->> 'tenant_user_id')::uuid)::text,
                        (select count(*) from public.dsa_premise_retailers a where a.retailer_id = pg_temp.u(15)
                           and a.status = 'ENDED')::text]),
  array[pg_temp.m(12)::text, '1'], 'the new DSA supervises; the old assignment is ended');

-- ── RLS and roles ───────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select is(array[(select count(*) from public.orders)::integer, (select count(*) from public.dsa_premise_retailers)::integer,
                (select count(*) from public.premise_sales_attributions)::integer,
                (select count(*) from public.shop_stock_credits)::integer],
  array[0, 2, 3, 0], 'the retailer reads no order table, only its own premise and attributions');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select is(array[(select count(*) from public.premise_sales_attributions)::integer,
                (select count(*) from public.shop_stock_credits)::integer,
                (select count(*) from public.retailer_shop_pairings)::integer],
  array[0, 4, 0], 'the shop owner reads its own credit lines only');
select throws_ok($$ select public.get_dsa_workspace() $$, '42501', null, 'a shop owner has no DSA workspace');
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select throws_ok($$ select public.get_shop_pickups() $$, '42501', null, 'a retailer has no pickup counter');
select lives_ok($$ select public.get_my_payout_profile() $$, 'a retailer reads its own payout profile');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok($$ select public.get_reseller_home() $$, '42501', null, 'a stockist has no retailer home');
select pg_temp.act(pg_temp.u(15), pg_temp.t());
select throws_ok($$ insert into public.shop_stock_credits (tenant_id, retail_shop_id, owner_id, order_id, kind, amount)
                    values ('7eaf0000-0000-4000-8000-000000000001', 'b9050000-0000-4000-8000-000000000001',
                            'b9000000-0000-4000-8000-000000000015', 'b9040000-0000-4000-8000-000000000001', 'HANDLING', 1) $$,
  '42501', null, 'nobody writes the credit ledger directly');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select lives_ok(format($$ select public.run_daily_stockist_cob_reconciliation(%L, %L) $$, pg_temp.k(80),
                       (now() at time zone 'Africa/Lagos')::date),
  'the close of business still runs with stock credit counted as money in');

select * from finish();
rollback;
