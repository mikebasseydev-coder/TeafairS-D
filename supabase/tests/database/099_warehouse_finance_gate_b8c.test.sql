-- B8c (user 2026-12-13): the Central/Regional warehouse (run by the LM) and
-- the Finance payment-clearance gate. Routing (on delivery only at a depot,
-- bank transfer at the REGIONAL else CENTRAL warehouse), the gate on the
-- table (no confirm or dispatch before Finance clears, never a refusal of a
-- paid order), Finance's approval (role, separation of duties, one transfer
-- reference per order), the LM's reads (no phone, no depot or other-tenant
-- order, Monvelo read-only), the delivery contact, the sweep, invitations and
-- the catalogue.
begin;
create extension if not exists pgtap with schema extensions;

select plan(70);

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
  $$ select ('b8c00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.o(n integer) returns uuid language sql immutable as
  $$ select ('b8c40000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('b8c90000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.o(integer),
  pg_temp.k(integer), pg_temp.t() to authenticated;

-- TEAFAIR: ZSM 1 (zone Z), TM 2 (Ikeja C, no depot), LM 3 (reports to CSM 4),
-- CSM 4, FINANCE_OFFICER 5, TENANT_ADMIN 6, shop owner 7 (verified email,
-- owns shop A), STOCKIST 9 (Epe C, runs depot D). SUREACH: LM 10 (reports to
-- its CSM 11). Persons 12 and 13: verified accounts with no membership.
set local session_replication_role = replica;
delete from vault.secrets where name = 'gateway_secret';
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'b8c-' || n || '@rtm.local', now() from generate_series(1, 13) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Person ' || n, 'b8c-' || n || '@rtm.local' from generate_series(1, 13) n
on conflict (id) do nothing;
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('b8c10000-0000-4000-8000-000000000001', pg_temp.t(), 'Ekiti', 'EK', pg_temp.u(1));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b8c20000-0000-4000-8000-000000000001', pg_temp.t(), 'b8c10000-0000-4000-8000-000000000001', 'Ikeja C'),
  ('b8c20000-0000-4000-8000-000000000002', pg_temp.t(), 'b8c10000-0000-4000-8000-000000000001', 'Epe C'),
  ('b8c20000-0000-4000-8000-000000000003', pg_temp.t(), 'b8c10000-0000-4000-8000-000000000001', 'Ado C');
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  ('b8c80000-0000-4000-8000-000000000001', pg_temp.t(), pg_temp.u(1), 'ZSM', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000002', pg_temp.t(), pg_temp.u(2), 'TM', 'b8c20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000004', pg_temp.t(), pg_temp.u(4), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000003', pg_temp.t(), pg_temp.u(3), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b8c80000-0000-4000-8000-000000000004'),
  ('b8c80000-0000-4000-8000-000000000005', pg_temp.t(), pg_temp.u(5), 'FINANCE_OFFICER', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000006', pg_temp.t(), pg_temp.u(6), 'TENANT_ADMIN', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000007', pg_temp.t(), pg_temp.u(7), 'RETAIL_SHOP_OWNER', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000009', pg_temp.t(), pg_temp.u(9), 'STOCKIST', 'b8c20000-0000-4000-8000-000000000002', 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000011', '5eac0000-0000-4000-8000-000000000001', pg_temp.u(11), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  ('b8c80000-0000-4000-8000-000000000010', '5eac0000-0000-4000-8000-000000000001', pg_temp.u(10), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b8c80000-0000-4000-8000-000000000011');
insert into public.warehouses (id, tenant_id, name, kind, territory_id, manager_id) values
  ('b8c30000-0000-4000-8000-000000000001', pg_temp.t(), 'B8C-R1', 'REGIONAL', 'b8c20000-0000-4000-8000-000000000001', null),
  ('b8c30000-0000-4000-8000-000000000002', pg_temp.t(), 'B8C-D', 'STOCKIST', 'b8c20000-0000-4000-8000-000000000002', pg_temp.u(9)),
  ('b8c30000-0000-4000-8000-000000000003', pg_temp.t(), 'B8C-R2', 'REGIONAL', 'b8c20000-0000-4000-8000-000000000002', null);
update public.territories set trade_warehouse_id = 'b8c30000-0000-4000-8000-000000000002' where id = 'b8c20000-0000-4000-8000-000000000002';
insert into public.operational_states (state_code, app_enabled) values ('EK', true)
  on conflict (state_code) do update set app_enabled = true;
insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
values (pg_temp.t(), 'EK', true, false, gen_random_uuid())
  on conflict (tenant_id, state_code) do update set app_enabled = true;
insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, address_text, location) values
  ('b8c50000-0000-4000-8000-000000000001', 'Shop A B8c', '+2348099990001', pg_temp.u(7), 'HIGH_DENSITY', '1 Ikeja Way',
   extensions.st_setsrid(extensions.st_makepoint(3.35, 6.60), 4326));
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
values (pg_temp.t(), 'b8c50000-0000-4000-8000-000000000001', 'b8c20000-0000-4000-8000-000000000001', pg_temp.u(2));
insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  ('b8c60000-0000-4000-8000-000000000001', pg_temp.t(), 'b8c30000-0000-4000-8000-000000000001',
   'PURERIGIN-COCONUT-OIL-200ML', 'B8C-1', 60, now() + interval '200 days'),
  ('b8c60000-0000-4000-8000-000000000002', pg_temp.t(), 'b8c30000-0000-4000-8000-000000000002',
   'PURERIGIN-COCONUT-OIL-200ML', 'B8C-2', 30, now() + interval '200 days');
-- O1, O2, O3: bank transfer at R1 (O2 placed by Finance 5 in this fixture);
-- O4: Monvelo at R1; O5: a legacy cash order at R1; O6: cash at depot D
insert into public.orders (id, tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                           territory_id, fulfilment_warehouse_id, settlement_method, placed_by, created_at)
select pg_temp.o(n), pg_temp.t(), 'FIELD_SALES', 'b8c50000-0000-4000-8000-000000000001',
       pg_temp.u(2), pg_temp.u(2), 12000, 'PENDING',
       case when n = 6 then 'b8c20000-0000-4000-8000-000000000002'::uuid else 'b8c20000-0000-4000-8000-000000000001'::uuid end,
       case when n = 6 then 'b8c30000-0000-4000-8000-000000000002'::uuid else 'b8c30000-0000-4000-8000-000000000001'::uuid end,
       case n when 4 then 'MONVELO' when 5 then 'CASH_ON_DELIVERY' when 6 then 'CASH_ON_DELIVERY' else 'BANK_TRANSFER' end,
       case when n = 2 then pg_temp.u(5) else pg_temp.u(2) end, now() - make_interval(mins => 60 - n)
  from generate_series(1, 6) n;
insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
select pg_temp.t(), pg_temp.o(n), 'PURERIGIN-COCONUT-OIL-200ML', 3, 4000 from generate_series(1, 6) n;
set local session_replication_role = origin;
do $$ begin perform vault.create_secret('test-gw-secret', 'gateway_secret'); end $$;
select public.stock_reserve_order(o, now() + interval '12 hours')
  from public.orders o where o.id in (select pg_temp.o(n) from generate_series(1, 6) n) order by o.id;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;

-- ── the role ────────────────────────────────────────────────────────────
select throws_ok($$ insert into public.tenant_users (tenant_id, profile_id, role, territory_id, status)
                    values ('7eaf0000-0000-4000-8000-000000000001', 'b8c00000-0000-4000-8000-000000000012', 'FINANCE_OFFICER',
                            'b8c20000-0000-4000-8000-000000000001', 'ACTIVE') $$,
  '23514', null, 'FINANCE_OFFICER is tenant-wide: no territory');
select is(public.auth_sign_in_method(pg_temp.u(5)), 'PASSWORD', 'a finance officer signs in with a password');
select is(public.auth_sign_in_method(pg_temp.u(3)), 'PASSWORD', 'the logistics manager signs in with a password');

-- ── routing ─────────────────────────────────────────────────────────────
-- B8d: on-delivery settlements route like a bank transfer, then the orders trigger refuses them
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8c20000-0000-4000-8000-000000000001', 'CASH_ON_DELIVERY'),
  'b8c30000-0000-4000-8000-000000000001'::uuid, 'no depot in Ikeja C: cash routes like a bank transfer (B8d), to be refused');
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8c20000-0000-4000-8000-000000000001', 'BANK_TRANSFER'),
  'b8c30000-0000-4000-8000-000000000001'::uuid, 'a bank transfer goes to the territory''s REGIONAL warehouse');
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8c20000-0000-4000-8000-000000000002', 'CASH_ON_DELIVERY'),
  'b8c30000-0000-4000-8000-000000000002'::uuid, 'Epe C''s depot takes cash on delivery');
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8c20000-0000-4000-8000-000000000002', 'BANK_TRANSFER'),
  'b8c30000-0000-4000-8000-000000000002'::uuid, 'B8d: a bank transfer in Epe C goes to its stockist depot');
select is(public.trade_central_warehouse(pg_temp.t(), 'b8c20000-0000-4000-8000-000000000003'),
  (select w.id from public.warehouses w where w.tenant_id = pg_temp.t() and w.kind = 'CENTRAL' order by w.created_at, w.id limit 1),
  'no REGIONAL warehouse in Ado C: the tenant''s CENTRAL one');

select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.place_trade_order('b8c90000-0000-4000-8000-000000000001', 'b8c50000-0000-4000-8000-000000000001',
                     '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":3}]'::jsonb, null, 'CASH_ON_DELIVERY') $$,
  'P0001', 'customers pay Teafair directly: by bank transfer, cleared by Finance, or by Monvelo',
  'a TM cannot place a cash order (B8d: customers pay Teafair directly)');
insert into got select 'placed', public.place_trade_order(pg_temp.k(2), 'b8c50000-0000-4000-8000-000000000001',
  '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":3}]'::jsonb, null, 'BANK_TRANSFER');
select pg_temp.reset();
select is((select v ->> 'warehouse_id' from got where k = 'placed'), 'b8c30000-0000-4000-8000-000000000001',
  'a bank transfer order is placed at R1');
select ok((select max(r.expires_at) from public.stock_reservations r
            where r.order_id = (select (v ->> 'order_id')::uuid from got where k = 'placed'))
          > now() + interval '24 hours', 'a bank transfer''s stock is held into the next day for Finance');

-- ── the gate ────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok($$ select public.confirm_trade_order('b8c90000-0000-4000-8000-000000000010', 'b8c40000-0000-4000-8000-000000000001') $$,
  'P0001', 'awaiting Finance: the bank transfer for this order has not been cleared',
  'the LM cannot confirm an uncleared bank transfer');
select throws_ok($$ select public.refuse_trade_order('b8c90000-0000-4000-8000-000000000011', 'b8c40000-0000-4000-8000-000000000001', 'cannot fulfil this') $$,
  'P0001', 'an order paid by bank transfer is not refused at the warehouse; Finance handles its refund',
  'the LM cannot refuse a bank transfer order');
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000012', 'b8c40000-0000-4000-8000-000000000001', 'GTB-REF-0001') $$,
  '42501', null, 'the LM cannot clear a payment');
select throws_ok($$ select public.confirm_trade_order('b8c90000-0000-4000-8000-000000000013', 'b8c40000-0000-4000-8000-000000000005') $$,
  '42501', 'not permitted to fulfil this order', 'a Central/Regional warehouse never fulfils a cash order');
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select throws_ok($$ select public.confirm_trade_order('b8c90000-0000-4000-8000-000000000014', 'b8c40000-0000-4000-8000-000000000001') $$,
  'P0001', 'awaiting Finance: the bank transfer for this order has not been cleared', 'nor can the ZSM');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000015', 'b8c40000-0000-4000-8000-000000000001', 'GTB-REF-0001') $$,
  '42501', null, 'the selling TM cannot clear a payment');
select pg_temp.reset();
select throws_ok($$ insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, confirmed_at)
                    values ('b8c40000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001',
                            'b8c30000-0000-4000-8000-000000000001', 'CONFIRMED', now()) $$,
  'P0001', 'awaiting Finance: the bank transfer for this order has not been cleared',
  'the gate is on the table: no path confirms an uncleared transfer');

-- ── Finance clears ──────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000020', 'b8c40000-0000-4000-8000-000000000001', 'x') $$,
  'P0001', null, 'a transfer reference is 4 to 60 characters');
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000021', 'b8c40000-0000-4000-8000-000000000002', 'GTB-REF-0002') $$,
  '42501', 'you placed or sold this order, so someone else in Finance clears it', 'Finance never clears an order they placed');
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000022', 'b8c40000-0000-4000-8000-000000000005', 'GTB-REF-0005') $$,
  'P0001', 'no bank transfer order to clear', 'a cash order has no transfer to clear');
insert into got select 'cleared', public.approve_trade_order_payment(pg_temp.k(23), pg_temp.o(1), ' gtb-ref-0001 ');
select is((select v ->> 'transfer_reference' from got where k = 'cleared'), 'GTB-REF-0001', 'the reference is stored trimmed and upper-cased');
select is(public.approve_trade_order_payment(pg_temp.k(23), pg_temp.o(1), ' gtb-ref-0001 '), (select v from got where k = 'cleared'),
  'a replay returns the same reply');
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000024', 'b8c40000-0000-4000-8000-000000000001', 'GTB-REF-0009') $$,
  'P0001', 'this order''s transfer is already cleared', 'an order is cleared once');
select pg_temp.act(pg_temp.u(6), pg_temp.t());
select throws_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000025', 'b8c40000-0000-4000-8000-000000000002', 'gtb-ref-0001') $$,
  '23505', 'that transfer reference already cleared another order', 'one transfer reference clears one order');
select lives_ok($$ select public.approve_trade_order_payment('b8c90000-0000-4000-8000-000000000026', 'b8c40000-0000-4000-8000-000000000002', 'GTB-REF-0002') $$,
  'the TENANT_ADMIN clears too');
select pg_temp.reset();
select is((select count(*)::int from public.notifications n
            where n.kind = 'TRADE_PAYMENT_CLEARED' and n.user_id = pg_temp.u(3) and n.payload ->> 'order_id' = pg_temp.o(1)::text),
  1, 'the LM is told the transfer is cleared');
select ok((select min(r.expires_at) from public.stock_reservations r where r.order_id = pg_temp.o(1) and r.status = 'RESERVED')
          > now() + interval '6 days', 'a cleared order keeps its stock');
select is((select after ->> 'transfer_reference' from public.audit_logs
            where operation = 'approve_trade_order_payment' and entity_id = pg_temp.o(1)::text),
  'GTB-REF-0001', 'the clearance is audited');
select is((select actor_id from public.audit_logs
            where operation = 'approve_trade_order_payment' and entity_id = pg_temp.o(1)::text),
  pg_temp.u(5), 'by the finance officer');

-- ── Finance's read ──────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(5), pg_temp.t());
insert into got select 'fin', public.get_trade_payments_to_clear();
select pg_temp.reset();
select ok((select v -> 'to_clear' from got where k = 'fin') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(3))),
  'Finance sees the uncleared transfer');
select ok(not ((select v -> 'to_clear' from got where k = 'fin') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(1)))),
  'not the cleared one');
select ok((select v -> 'cleared_today' from got where k = 'fin')
            @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(1), 'transfer_reference', 'GTB-REF-0001')),
  'the cleared one is in today''s list');
select ok(position('+234' in (select v::text from got where k = 'fin')) = 0, 'no phone in Finance''s read');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok($$ select public.get_trade_payments_to_clear() $$, '42501', null, 'the LM does not read Finance''s list');

-- ── the warehouse fulfils a cleared order ───────────────────────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
insert into got select 'orders', public.get_warehouse_orders();
select is((select r ->> 'status' from got, jsonb_array_elements(v -> 'awaiting_finance') r
            where k = 'orders' and r ->> 'order_id' = pg_temp.o(3)::text), 'AWAITING_FINANCE',
  'an uncleared transfer waits for Finance, read-only');
select ok((select v -> 'to_confirm' from got where k = 'orders') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(1), 'status', 'NEW', 'payment_cleared', true)),
  'a cleared one is ready to confirm');
select ok((select v -> 'monvelo' from got where k = 'orders') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(4))),
  'the Monvelo order is listed read-only');
select ok(position(pg_temp.o(6)::text in (select v::text from got where k = 'orders')) = 0,
  'no depot order on the warehouse''s list');
select ok(position(pg_temp.o(5)::text in (select v::text from got where k = 'orders')) = 0,
  'nor a cash order (the warehouse collects no cash)');
select ok(position('+234' in (select v::text from got where k = 'orders')) = 0, 'no phone in the warehouse''s orders');
select ok(position('@' in (select v::text from got where k = 'orders')) = 0, 'no email in the warehouse''s orders');

select throws_ok($$ select public.get_active_delivery_contact('b8c40000-0000-4000-8000-000000000001') $$,
  '42501', 'the shop''s contact is available only while its delivery is live', 'no contact before the order is confirmed');
select lives_ok($$ select public.confirm_trade_order('b8c90000-0000-4000-8000-000000000030', 'b8c40000-0000-4000-8000-000000000001') $$,
  'the LM confirms a cleared transfer');
select is(public.get_active_delivery_contact(pg_temp.o(1)) ->> 'contact_phone', '+2348099990001',
  'the LM reads the shop''s phone while the delivery is live');
select throws_ok($$ select public.refuse_trade_order('b8c90000-0000-4000-8000-000000000031', 'b8c40000-0000-4000-8000-000000000001', 'out of stock now') $$,
  'P0001', 'an order paid by bank transfer is not refused at the warehouse; Finance handles its refund',
  'a confirmed, paid order is not refused either');
insert into got select 'dispatch', public.dispatch_trade_order(pg_temp.k(32), pg_temp.o(1), 'Van 3', 'test-gw-secret');
select is((select v ->> 'status' from got where k = 'dispatch'), 'IN_TRANSIT', 'the LM dispatches it');
select ok((select v ->> 'code' from got where k = 'dispatch') ~ '^[0-9]{6}$', 'the owner''s code goes to the gateway once');
select is(public.confirm_trade_delivery(pg_temp.k(33), pg_temp.o(1), (select v ->> 'code' from got where k = 'dispatch')) ->> 'confirmed',
  'true', 'the right code delivers it');
select pg_temp.reset();
select is((select quantity::int from public.inventory_batches where id = 'b8c60000-0000-4000-8000-000000000001'), 57,
  'the warehouse''s stock is consumed at dispatch');
select is((select count(*)::int from public.audit_logs where operation = 'TRADE_DELIVERY_CONTACT_VIEWED'
            and after ->> 'order_id' = pg_temp.o(1)::text and after ->> 'as' = 'LOGISTICS_MANAGER'), 1,
  'the LM''s contact read is audited');
select ok(position('+234' in (select string_agg(after::text, '') from public.audit_logs
                               where operation = 'TRADE_DELIVERY_CONTACT_VIEWED' and after ->> 'order_id' = pg_temp.o(1)::text)) = 0,
  'without the number');

-- ── the warehouse's other reads, and who may not read them ──────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
insert into got select 'today', public.get_warehouse_today();
insert into got select 'stock', public.get_warehouse_stock();
select pg_temp.reset();
select is((select (v ->> 'awaiting_finance')::int from got where k = 'today'),
  (select count(*)::int from public.orders o where o.tenant_id = pg_temp.t() and o.settlement_method = 'BANK_TRANSFER'
     and o.status = 'PENDING' and o.fulfilment_warehouse_id in (select id from public.warehouses where tenant_id = pg_temp.t() and kind in ('CENTRAL', 'REGIONAL'))
     and not public.trade_payment_cleared(o.tenant_id, o.id)),
  'Today counts the transfers awaiting Finance');
select is((select (v ->> 'delivered_today')::int from got where k = 'today') >= 1, true, 'and today''s deliveries');
select is((select (r ->> 'on_hand')::numeric::int from got, jsonb_array_elements(v -> 'items') r
            where k = 'stock' and r ->> 'warehouse_id' = 'b8c30000-0000-4000-8000-000000000001'), 57,
  'Stock shows R1 after the dispatch');
select ok(position('b8c30000-0000-4000-8000-000000000002' in (select v::text from got where k = 'stock')) = 0,
  'no depot stock on the warehouse''s Stock');
select pg_temp.act(pg_temp.u(10), '5eac0000-0000-4000-8000-000000000001');
select ok(position(pg_temp.o(3)::text in public.get_warehouse_orders()::text) = 0, 'another tenant''s LM sees none of it');
select throws_ok($$ select public.get_active_delivery_contact('b8c40000-0000-4000-8000-000000000001') $$,
  '42501', null, 'nor its delivery contact');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok($$ select public.get_warehouse_orders() $$, '42501', null, 'a STOCKIST does not read the warehouse');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok($$ select public.get_warehouse_orders() $$, '42501', null, 'nor does Finance');
select pg_temp.reset();

-- ── the sweep: an uncleared transfer lapses, a cleared one stays ────────
set local session_replication_role = replica;
update public.stock_reservations set expires_at = now() - interval '1 minute'
 where order_id in (pg_temp.o(2), pg_temp.o(3)) and status = 'RESERVED';
set local session_replication_role = origin;
select ok(public.stock_reservation_sweep() >= 1, 'the sweep runs');
select is((select status from public.orders where id = pg_temp.o(3)), 'CANCELLED', 'an uncleared transfer lapses with its supply days');
select is((select status from public.orders where id = pg_temp.o(2)), 'PENDING', 'a cleared one is never swept');

-- ── invitations ─────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(4), pg_temp.t());
select is(public.invite_tenant_user(pg_temp.k(40), 'b8c-12@rtm.local', 'FINANCE_OFFICER', null, null) ->> 'status', 'INVITED',
  'the CSM invites a finance officer');
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select throws_ok($$ select public.invite_tenant_user('b8c90000-0000-4000-8000-000000000041', 'b8c-13@rtm.local', 'FINANCE_OFFICER', null, null) $$,
  '42501', null, 'a ZSM does not invite Finance');
select throws_ok($$ select public.invite_tenant_user('b8c90000-0000-4000-8000-000000000042', 'b8c-13@rtm.local', 'STOCKIST', null, null) $$,
  'P0001', 'a stockist needs the territory of their depot', 'a stockist needs a territory');
select is(public.invite_tenant_user(pg_temp.k(43), 'b8c-13@rtm.local', 'STOCKIST', 'b8c20000-0000-4000-8000-000000000002', null) ->> 'status',
  'INVITED', 'the ZSM invites a stockist into a territory of the zone');
select pg_temp.reset();

-- ── the catalogue shows the warehouse the order will use ────────────────
select pg_temp.act(pg_temp.u(2), pg_temp.t());
insert into got select 'cat', public.get_trade_catalogue(null);
select pg_temp.reset();
select is((select v ->> 'fulfilment' from got where k = 'cat'), 'WAREHOUSE', 'Ikeja C buys from the warehouse');
select is((select v -> 'settlements' from got where k = 'cat'), '["BANK_TRANSFER","MONVELO"]'::jsonb,
  'by bank transfer first, or Monvelo');
select is((select (r -> 'stock' ->> 'available')::numeric::int from got, jsonb_array_elements(v -> 'items') r
            where k = 'cat' and r ->> 'sku_code' = 'PURERIGIN-COCONUT-OIL-200ML'),
  (select sum(quantity - quantity_reserved)::int from public.inventory_batches
    where warehouse_id = 'b8c30000-0000-4000-8000-000000000001' and sku_code = 'PURERIGIN-COCONUT-OIL-200ML'),
  'the stock shown is R1''s');

select * from finish();
rollback;
