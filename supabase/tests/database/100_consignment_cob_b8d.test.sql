-- B8d (user 2026-12-14, "Consignment Fulfillment Center Model"): stockist
-- depots are SLA-governed consignment centres. Customers pay Teafair directly
-- (bank transfer cleared by Finance, or Monvelo); a depot ships only what
-- Finance cleared AND the logistics manager released. The SLA's handling fee
-- accrues on a verified delivery. The LM reads live depot stock and runs the
-- Lagos close of business (COB); Finance and the TENANT_ADMIN read it.
begin;
create extension if not exists pgtap with schema extensions;

select plan(78);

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
  $$ select ('b8d00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.o(n integer) returns uuid language sql immutable as
  $$ select ('b8d40000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('b8d90000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.d() returns uuid language sql immutable as $$ select 'b8d30000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.yday() returns date language sql stable as
  $$ select (now() at time zone 'Africa/Lagos')::date - 1 $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.o(integer),
  pg_temp.k(integer), pg_temp.t(), pg_temp.d(), pg_temp.yday() to authenticated;

-- TEAFAIR: ZSM 1 (zone Z), TM 2 (Kano D), LM 3 (reports to CSM 4), CSM 4,
-- FINANCE_OFFICER 5, TENANT_ADMIN 6, shop owner 7 (verified email, shop A),
-- STOCKIST 9 (Kano D, runs depot D). SUREACH: LM 10 (its CSM 11).
set local session_replication_role = replica;
delete from vault.secrets where name = 'gateway_secret';
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'b8d-' || n || '@rtm.local', now() from generate_series(1, 11) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Person ' || n, 'b8d-' || n || '@rtm.local' from generate_series(1, 11) n
on conflict (id) do nothing;
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('b8d10000-0000-4000-8000-000000000001', pg_temp.t(), 'Kano', 'KN', pg_temp.u(1));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b8d20000-0000-4000-8000-000000000001', pg_temp.t(), 'b8d10000-0000-4000-8000-000000000001', 'Kano D');
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  ('b8d80000-0000-4000-8000-000000000001', pg_temp.t(), pg_temp.u(1), 'ZSM', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000002', pg_temp.t(), pg_temp.u(2), 'TM', 'b8d20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000004', pg_temp.t(), pg_temp.u(4), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000003', pg_temp.t(), pg_temp.u(3), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b8d80000-0000-4000-8000-000000000004'),
  ('b8d80000-0000-4000-8000-000000000005', pg_temp.t(), pg_temp.u(5), 'FINANCE_OFFICER', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000006', pg_temp.t(), pg_temp.u(6), 'TENANT_ADMIN', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000007', pg_temp.t(), pg_temp.u(7), 'RETAIL_SHOP_OWNER', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000009', pg_temp.t(), pg_temp.u(9), 'STOCKIST', 'b8d20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000011', '5eac0000-0000-4000-8000-000000000001', pg_temp.u(11), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  ('b8d80000-0000-4000-8000-000000000010', '5eac0000-0000-4000-8000-000000000001', pg_temp.u(10), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b8d80000-0000-4000-8000-000000000011');
insert into public.warehouses (id, tenant_id, name, kind, territory_id, manager_id) values
  (pg_temp.d(), pg_temp.t(), 'B8D-D', 'STOCKIST', 'b8d20000-0000-4000-8000-000000000001', pg_temp.u(9)),
  ('b8d30000-0000-4000-8000-000000000002', pg_temp.t(), 'B8D-R', 'REGIONAL', 'b8d20000-0000-4000-8000-000000000001', null);
update public.territories set trade_warehouse_id = pg_temp.d() where id = 'b8d20000-0000-4000-8000-000000000001';
insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, address_text, location) values
  ('b8d50000-0000-4000-8000-000000000001', 'Shop A B8d', '+2348077770001', pg_temp.u(7), 'HIGH_DENSITY', '1 Kano Road',
   extensions.st_setsrid(extensions.st_makepoint(8.52, 12.00), 4326));
-- the depot held 30 at the start of yesterday; yesterday it lost 2 (an adjustment) and
-- shipped 3 for O5 by hand, skipping both gates: 25 now
insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  ('b8d60000-0000-4000-8000-000000000001', pg_temp.t(), pg_temp.d(),
   'PURERIGIN-COCONUT-OIL-200ML', 'B8D-1', 25, now() + interval '200 days');
-- O1, O2, O3: bank transfer at depot D (O2 placed by LM 3); O5: yesterday's hand-made dispatch
insert into public.orders (id, tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                           territory_id, fulfilment_warehouse_id, settlement_method, placed_by, created_at)
select pg_temp.o(n), pg_temp.t(), 'FIELD_SALES', 'b8d50000-0000-4000-8000-000000000001',
       pg_temp.u(2), pg_temp.u(2), 12000, case when n = 5 then 'IN_TRANSIT' else 'PENDING' end,
       'b8d20000-0000-4000-8000-000000000001', pg_temp.d(), 'BANK_TRANSFER',
       case when n = 2 then pg_temp.u(3) else pg_temp.u(2) end, now() - make_interval(hours => 30 - n)
  from unnest(array[1, 2, 3, 5]) n;
insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
select pg_temp.t(), pg_temp.o(n), 'PURERIGIN-COCONUT-OIL-200ML', 3, 4000 from unnest(array[1, 2, 3, 5]) n;
set local session_replication_role = origin;
do $$ begin perform vault.create_secret('test-gw-secret', 'gateway_secret'); end $$;
select public.stock_reserve_order(o, now() + interval '12 hours')
  from public.orders o where o.id in (pg_temp.o(1), pg_temp.o(2), pg_temp.o(3)) order by o.id;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;

-- a citable DISTRIBUTION decision (as 098): CSM 4 files, ZSM 1 reviews
create function pg_temp.cite() returns uuid language plpgsql as $$
declare v_rid uuid; v_slot jsonb; v_id uuid;
begin
  perform pg_temp.act(pg_temp.u(4), pg_temp.t());
  v_rid := (public.file_contact_report(pg_temp.k(100), jsonb_build_object(
    'met_at', now() - interval '1 hour', 'channel', 'MEETING',
    'attendees', jsonb_build_array(jsonb_build_object('name', 'Ada', 'side', 'TEAFAIR')),
    'summary', 'Agreed the Kano depot SLA.',
    'decisions', jsonb_build_array(jsonb_build_object('subject', 'DISTRIBUTION', 'text', 'Kano depot SLA')),
    'recipients', jsonb_build_array(jsonb_build_object('name', 'Chidi', 'channel', 'WHATSAPP', 'address', '+2348031112222'))))
    ->> 'report_id')::uuid;
  perform pg_temp.act(pg_temp.u(1), pg_temp.t());
  perform public.review_contact_report(pg_temp.k(101), v_rid, 'APPROVED');
  perform pg_temp.act(pg_temp.u(4), pg_temp.t());
  v_slot := public.request_contact_report_hard_copy(pg_temp.k(102), v_rid, 'application/pdf', 1000);
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, metadata)
  values ('contact-reports', v_slot ->> 'storage_path', jsonb_build_object('size', '1000', 'mimetype', 'application/pdf'));
  perform pg_temp.act(pg_temp.u(4), pg_temp.t());
  perform public.attach_contact_report_hard_copy(pg_temp.k(103), (v_slot ->> 'hard_copy_id')::uuid);
  perform set_config('role', 'postgres', true);
  select d.id into v_id from public.contact_report_decisions d where d.report_id = v_rid;
  return v_id;
end; $$;
insert into got select 'decision', to_jsonb(pg_temp.cite());
select pg_temp.reset();
create function pg_temp.dec() returns uuid language sql as $$ select (v #>> '{}')::uuid from got where k = 'decision' $$;
grant execute on function pg_temp.dec() to authenticated;

-- yesterday's movements at noon Lagos, with triggers off (the batch above already reflects them)
set local session_replication_role = replica;
insert into public.stock_movements (tenant_id, kind, warehouse_id, sku_code, batch_number, quantity, reason,
                                    decision_id, recorded_by, order_id, created_at)
values
  (pg_temp.t(), 'ADJUSTMENT', pg_temp.d(), 'PURERIGIN-COCONUT-OIL-200ML', 'B8D-1', -2, 'two bottles broken',
   pg_temp.dec(), pg_temp.u(3), null, (pg_temp.yday() + time '12:00') at time zone 'Africa/Lagos'),
  (pg_temp.t(), 'SALE_DISPATCH', pg_temp.d(), 'PURERIGIN-COCONUT-OIL-200ML', 'B8D-1', 3, 'hand-made dispatch',
   null, pg_temp.u(9), pg_temp.o(5), (pg_temp.yday() + time '13:00') at time zone 'Africa/Lagos');
set local session_replication_role = origin;

-- ── routing: customers pay Teafair directly ─────────────────────────────
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8d20000-0000-4000-8000-000000000001', 'BANK_TRANSFER'),
  pg_temp.d(), 'a bank transfer goes to the territory''s stockist depot');
select is(public.trade_fulfilment_warehouse(pg_temp.t(), 'b8d20000-0000-4000-8000-000000000001', 'MONVELO'),
  'b8d30000-0000-4000-8000-000000000002'::uuid, 'Monvelo still goes to the REGIONAL warehouse');
select throws_ok($$ insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount,
                      status, territory_id, fulfilment_warehouse_id, settlement_method)
                    values ('7eaf0000-0000-4000-8000-000000000001', 'FIELD_SALES', 'b8d50000-0000-4000-8000-000000000001',
                            'b8d00000-0000-4000-8000-000000000002', 'b8d00000-0000-4000-8000-000000000002', 12000, 'PENDING',
                            'b8d20000-0000-4000-8000-000000000001', 'b8d30000-0000-4000-8000-000000000001',
                            'CASH_ON_DELIVERY') $$,
  'P0001', 'customers pay Teafair directly: by bank transfer, cleared by Finance, or by Monvelo',
  'no new trade order is paid on delivery, whatever the path');

-- ── the SLA (the CSM, citing DISTRIBUTION) ──────────────────────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok(format('select public.set_stockist_sla(%L, %L, %L, %L, 100, %L, 50)', pg_temp.k(1), pg_temp.dec(), pg_temp.d(),
                        'Custody of consignment stock at the depot', 'PER_UNIT'),
  '42501', null, 'the LM does not set an SLA');
select pg_temp.act(pg_temp.u(4), pg_temp.t());
select throws_ok(format('select public.set_stockist_sla(%L, %L, %L, %L, 100, %L, 50)', pg_temp.k(2), pg_temp.dec(), pg_temp.d(),
                        'Custody of consignment stock at the depot', 'FLAT'),
  'P0001', null, 'an unknown fee kind is refused');
select throws_ok(format('select public.set_stockist_sla(%L, %L, %L, %L, 100, %L, 50)', pg_temp.k(3), pg_temp.dec(),
                        'b8d30000-0000-4000-8000-000000000002', 'Custody of consignment stock at the depot', 'PER_UNIT'),
  'P0001', 'that is not one of your stockist depots', 'a REGIONAL warehouse has no SLA');
insert into got select 'sla1', public.set_stockist_sla(pg_temp.k(4), pg_temp.dec(), pg_temp.d(),
  'Custody of consignment stock at the depot', 100, 'PERCENT', 200);
insert into got select 'sla2', public.set_stockist_sla(pg_temp.k(5), pg_temp.dec(), pg_temp.d(),
  '  Custody of consignment stock at the depot; counted weekly  ', 100, 'PER_UNIT', 50);
select pg_temp.reset();
select is((select v ->> 'replaced_sla_id' from got where k = 'sla2'), (select v ->> 'sla_id' from got where k = 'sla1'),
  'a new SLA replaces the active one');
select is((select array_agg(status order by status) from public.stockist_slas where warehouse_id = pg_temp.d()),
  array['ACTIVE', 'ENDED'], 'one ACTIVE SLA per depot; the old one is ENDED');
select is((select custody_terms from public.stockist_slas where warehouse_id = pg_temp.d() and status = 'ACTIVE'),
  'Custody of consignment stock at the depot; counted weekly', 'the custody terms are trimmed');
select is((select stockist_id from public.stockist_slas where warehouse_id = pg_temp.d() and status = 'ACTIVE'),
  pg_temp.u(9), 'the SLA binds the depot''s stockist');

-- ── gate 1: Finance ─────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(10), pg_temp.o(3)),
  'P0001', 'awaiting Finance: the bank transfer for this order has not been cleared', 'no release before Finance clears');
select throws_ok(format('select public.approve_trade_order_payment(%L, %L, %L)', pg_temp.k(11), pg_temp.o(1), 'GTB-B8D-0001'),
  '42501', null, 'the LM never clears a payment');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(12), pg_temp.o(1)),
  'P0001', null, 'the stockist cannot confirm before Finance clears');
insert into got values ('o0', public.get_stockist_orders());
select is((select r ->> 'status' from got, jsonb_array_elements(v -> 'awaiting_finance') r
            where k = 'o0' and r ->> 'order_id' = pg_temp.o(1)::text), 'AWAITING_FINANCE',
  'the stockist sees O1 waiting for Finance');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select is(public.approve_trade_order_payment(pg_temp.k(13), pg_temp.o(1), 'GTB-B8D-0001') ->> 'order_id', pg_temp.o(1)::text,
  'Finance clears O1');
select is(public.approve_trade_order_payment(pg_temp.k(14), pg_temp.o(2), 'GTB-B8D-0002') ->> 'order_id', pg_temp.o(2)::text,
  'Finance clears O2');

-- ── gate 2: logistics ───────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(15), pg_temp.o(1)),
  'P0001', 'awaiting logistics: the logistics manager has not released this order''s stock',
  'cleared but not released: the stockist still cannot confirm');
insert into got values ('o1', public.get_stockist_orders());
select is((select r ->> 'status' from got, jsonb_array_elements(v -> 'awaiting_finance') r
            where k = 'o1' and r ->> 'order_id' = pg_temp.o(1)::text), 'AWAITING_RELEASE',
  'O1 now waits for the release');
select is((select jsonb_array_length(v -> 'to_confirm') from got where k = 'o1'), 0, 'nothing to confirm yet');
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(16), pg_temp.o(1)),
  '42501', null, 'the stockist does not release');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(17), pg_temp.o(1)),
  '42501', null, 'Finance does not release');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(18), pg_temp.o(2)),
  '42501', 'you placed or sold this order, so another logistics manager releases it', 'the LM never releases an order they placed');
insert into got values ('rel', public.approve_trade_stock_release(pg_temp.k(19), pg_temp.o(1)));
select is((select v ->> 'order_id' from got where k = 'rel'), pg_temp.o(1)::text, 'the LM releases O1');
select is(public.approve_trade_stock_release(pg_temp.k(19), pg_temp.o(1)), (select v from got where k = 'rel'),
  'a replay returns the first answer');
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(20), pg_temp.o(1)),
  'P0001', 'this order''s stock is already released', 'a second release is refused');
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(21), pg_temp.o(1)),
  null, null, 'the LM cannot fulfil at a depot: only its stockist ships');
select pg_temp.act(pg_temp.u(10), '5eac0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.approve_trade_stock_release(%L, %L)', pg_temp.k(22), pg_temp.o(3)),
  'P0001', 'no depot order to release', 'another tenant''s LM sees no such order');
select pg_temp.reset();
select is((select count(*)::int from public.notifications where kind = 'TRADE_STOCK_RELEASED' and user_id = pg_temp.u(9)
             and payload ->> 'order_id' = pg_temp.o(1)::text), 1, 'the stockist is told');
select is((select logistics_approved_by from public.trade_stock_releases where order_id = pg_temp.o(1)), pg_temp.u(3),
  'the release records who approved it');
select ok(exists (select 1 from public.audit_logs where operation = 'approve_trade_stock_release'
                   and entity_id = pg_temp.o(1)::text), 'the release is audited');
select throws_ok($$ insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, confirmed_at, confirmed_by)
                    values ('b8d40000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001',
                            'b8d30000-0000-4000-8000-000000000001', 'CONFIRMED', now(), 'b8d00000-0000-4000-8000-000000000009') $$,
  'P0001', 'awaiting logistics: the logistics manager has not released this order''s stock',
  'the gate is on the table: no path confirms an unreleased depot order');

-- ── the stockist ships O1; the handling fee accrues on delivery ────────
select pg_temp.act(pg_temp.u(9), pg_temp.t());
insert into got values ('o2', public.get_stockist_orders());
select ok((select v -> 'to_confirm' from got where k = 'o2')
            @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(1), 'payment_cleared', true, 'stock_released', true)),
  'released: O1 is ready to confirm');
select is(public.confirm_trade_order(pg_temp.k(30), pg_temp.o(1)) ->> 'status', 'CONFIRMED', 'the stockist confirms O1');
insert into got values ('d1', public.dispatch_trade_order(pg_temp.k(31), pg_temp.o(1), null, 'test-gw-secret'));
select ok((select v ->> 'code' ~ '^[0-9]{6}$' from got where k = 'd1'), 'dispatch draws the owner''s code');
select pg_temp.reset();
select is((select count(*)::int from public.stockist_handling_fees where order_id = pg_temp.o(1)), 0,
  'no fee before the delivery is verified');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select is(public.confirm_trade_delivery(pg_temp.k(32), pg_temp.o(1), (select v ->> 'code' from got where k = 'd1')) ->> 'confirmed',
  'true', 'the owner''s code delivers O1');
select pg_temp.reset();
select is((select fee_amount from public.stockist_handling_fees where order_id = pg_temp.o(1)), 150.00::numeric(15,2),
  'PER_UNIT: 3 units at ₦50 is ₦150');
select is((select units from public.stockist_handling_fees where order_id = pg_temp.o(1)), 3::numeric(14,3), 'over 3 units');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select is((public.get_stockist_today() ->> 'fees_today')::numeric, 150::numeric, 'the stockist sees today''s fees');
select is((select count(*)::int from public.stockist_handling_fees), 0, 'the fee table is staff-only: the stockist reads it through its RPCs');

-- ── the LM's live depot stock ───────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), pg_temp.t());
insert into got values ('inv', public.get_stockist_inventory());
select is((select v ->> 'can_release' from got where k = 'inv'), 'true', 'the LM can release');
select is((select (i ->> 'on_hand')::numeric from got, jsonb_array_elements(v -> 'depots') d, jsonb_array_elements(d -> 'items') i
            where k = 'inv' and d ->> 'warehouse_id' = pg_temp.d()::text), 22::numeric, 'on hand: 25 less the 3 shipped');
select is((select (i ->> 'available')::numeric from got, jsonb_array_elements(v -> 'depots') d, jsonb_array_elements(d -> 'items') i
            where k = 'inv' and d ->> 'warehouse_id' = pg_temp.d()::text), 16::numeric, 'available: 6 held for O2 and O3');
select is((select (i ->> 'stock_value')::numeric from got, jsonb_array_elements(v -> 'depots') d, jsonb_array_elements(d -> 'items') i
            where k = 'inv' and d ->> 'warehouse_id' = pg_temp.d()::text), 88000::numeric, 'valued at wholesale: 22 × ₦4,000');
select is((select d -> 'sla' ->> 'handling_fee_kind' from got, jsonb_array_elements(v -> 'depots') d
            where k = 'inv' and d ->> 'warehouse_id' = pg_temp.d()::text), 'PER_UNIT', 'with its SLA');
select ok((select v -> 'to_release' from got where k = 'inv')
            @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(2), 'can_release', false)),
  'O2 waits for release, but not by its own placer');
select ok((select v::text !~ '\+?234[0-9]{9,10}|080[0-9]{8}' from got where k = 'inv'), 'no phone number in the read');
select pg_temp.act(pg_temp.u(6), pg_temp.t());
select is(public.get_stockist_inventory() ->> 'can_release', 'false', 'the TENANT_ADMIN reads, never releases');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok('select public.get_stockist_inventory()', '42501', null, 'Finance does not read depot stock');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok('select public.get_stockist_inventory()', '42501', null, 'nor does a stockist');

-- ── Finance's "Cleared today" is the Lagos day ──────────────────────────
select pg_temp.reset();
update public.trade_payment_clearances
   set cleared_at = ((now() at time zone 'Africa/Lagos')::date)::timestamp at time zone 'Africa/Lagos' - interval '1 minute'
 where order_id = pg_temp.o(2);
select pg_temp.act(pg_temp.u(5), pg_temp.t());
insert into got values ('fin', public.get_trade_payments_to_clear());
select ok((select v -> 'cleared_today' from got where k = 'fin') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(1))),
  'cleared after Lagos midnight: today');
select ok(not ((select v -> 'cleared_today' from got where k = 'fin') @> jsonb_build_array(jsonb_build_object('order_id', pg_temp.o(2)))),
  'cleared a minute before Lagos midnight: not today');

-- ── close of business ───────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok(format('select public.run_daily_stockist_cob_reconciliation(%L, %L)', pg_temp.k(40), pg_temp.yday()),
  '42501', null, 'Finance does not run the reconciliation');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok(format('select public.run_daily_stockist_cob_reconciliation(%L, %L)', pg_temp.k(41), pg_temp.yday() + 2),
  'P0001', null, 'not a day still to come');
insert into got values ('y', public.run_daily_stockist_cob_reconciliation(pg_temp.k(42), pg_temp.yday()));
insert into got values ('t', public.run_daily_stockist_cob_reconciliation(pg_temp.k(43), pg_temp.yday() + 1));
select pg_temp.reset();
create function pg_temp.rec(p_date date) returns public.daily_stock_reconciliations language sql as $$
  select * from public.daily_stock_reconciliations where warehouse_id = pg_temp.d() and business_date = p_date $$;
grant execute on function pg_temp.rec(date) to authenticated;
select is(array[(pg_temp.rec(pg_temp.yday())).opening_units, (pg_temp.rec(pg_temp.yday())).closing_units,
                (pg_temp.rec(pg_temp.yday())).net_outbound_units, (pg_temp.rec(pg_temp.yday())).dispatched_units,
                (pg_temp.rec(pg_temp.yday())).shrinkage_units, (pg_temp.rec(pg_temp.yday())).unapproved_units],
  array[30, 25, 5, 3, 2, 3]::numeric[], 'yesterday: opening 30, closing 25, 5 out: 3 dispatched and 2 lost, 3 unapproved');
select is((pg_temp.rec(pg_temp.yday())).variances,
  array['UNAPPROVED_RELEASE', 'SHRINKAGE_OVER_TOLERANCE', 'CREDIT_SHORTFALL'],
  'yesterday: a dispatch without the gates, shrinkage over the 1% tolerance, ₦12,000 shipped against no credit');
select is((pg_temp.rec(pg_temp.yday())).status, 'VARIANCE_DETECTED', 'flagged VARIANCE_DETECTED');
select is((pg_temp.rec(pg_temp.yday())).provisional, false, 'a closed day is final');
select is(array[(pg_temp.rec(pg_temp.yday() + 1)).opening_units, (pg_temp.rec(pg_temp.yday() + 1)).closing_units,
                (pg_temp.rec(pg_temp.yday() + 1)).delivered_units, (pg_temp.rec(pg_temp.yday() + 1)).reserved_units],
  array[25, 22, 3, 6]::numeric[], 'today: 25 to 22, 3 delivered, 6 held');
select is(array[(pg_temp.rec(pg_temp.yday() + 1)).dispatched_value, (pg_temp.rec(pg_temp.yday() + 1)).cleared_credit,
                (pg_temp.rec(pg_temp.yday() + 1)).handling_fees],
  array[12000, 12000, 150]::numeric[], 'today: ₦12,000 shipped against ₦12,000 cleared; ₦150 in fees');
select is((pg_temp.rec(pg_temp.yday() + 1)).status, 'MATCHED', 'today matches');
select is((pg_temp.rec(pg_temp.yday() + 1)).provisional, true, 'today is provisional');

select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok(format('select public.sign_off_stockist_cob(%L, %L, %L)', pg_temp.k(50), (pg_temp.rec(pg_temp.yday() + 1)).id, 'All fine today'),
  'P0001', null, 'today cannot be signed off before close of business');
select throws_ok(format('select public.sign_off_stockist_cob(%L, %L, %L)', pg_temp.k(51), (pg_temp.rec(pg_temp.yday())).id, 'ok'),
  'P0001', 'explain the variance in a note of at least 10 characters', 'a variance needs a note');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok(format('select public.sign_off_stockist_cob(%L, %L, %L)', pg_temp.k(52), (pg_temp.rec(pg_temp.yday())).id,
                        'Finance tries to sign'), '42501', null, 'only the LM signs off');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select lives_ok(format('select public.sign_off_stockist_cob(%L, %L, %L)', pg_temp.k(53), (pg_temp.rec(pg_temp.yday())).id,
                       'Two bottles broken in the rain; O5 shipped before B8d, under review'), 'the LM signs off with a note');
select throws_ok(format('select public.sign_off_stockist_cob(%L, %L, %L)', pg_temp.k(54), (pg_temp.rec(pg_temp.yday())).id,
                        'Signing a second time'), 'P0001', 'this day is already signed off', 'once only');
select lives_ok(format('select public.run_daily_stockist_cob_reconciliation(%L, %L)', pg_temp.k(55), pg_temp.yday()),
  'a rerun of a signed-off day');
select pg_temp.reset();
select is((pg_temp.rec(pg_temp.yday())).sign_off_note, 'Two bottles broken in the rain; O5 shipped before B8d, under review',
  'leaves the signed-off day as it was');

-- the reads: Finance and the TENANT_ADMIN see the LM's note; nobody else reads COB
select pg_temp.act(pg_temp.u(5), pg_temp.t());
insert into got values ('cob', public.get_stockist_cob(pg_temp.yday()));
select is((select v ->> 'can_run' from got where k = 'cob'), 'false', 'Finance reads, never runs');
select is((select d -> 'reconciliation' ->> 'sign_off_note' from got, jsonb_array_elements(v -> 'depots') d
            where k = 'cob' and d ->> 'warehouse_id' = pg_temp.d()::text),
  'Two bottles broken in the rain; O5 shipped before B8d, under review', 'Finance sees the LM''s note');
select pg_temp.act(pg_temp.u(6), pg_temp.t());
select ok((select count(*) from public.daily_stock_reconciliations where warehouse_id = pg_temp.d()) = 2,
  'the TENANT_ADMIN reads the reconciliations');
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select throws_ok('select public.get_stockist_cob()', '42501', null, 'the stockist does not read COB');
select is((select count(*)::int from public.daily_stock_reconciliations), 0, 'nor its table');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select is((select count(*)::int from public.daily_stock_reconciliation_lines), 0, 'a TM reads no COB line');
select pg_temp.act(pg_temp.u(10), '5eac0000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.daily_stock_reconciliations where tenant_id = pg_temp.t()), 0,
  'another tenant''s LM reads none of it');

-- ── the live signal: data-free, for desks only ──────────────────────────
select pg_temp.act(pg_temp.u(9), pg_temp.t());
select ok((select count(*) from public.trade_live_signals where tenant_id = pg_temp.t()) > 0, 'the stockist''s desk is nudged');
select pg_temp.act(pg_temp.u(7), pg_temp.t());
select is((select count(*)::int from public.trade_live_signals), 0, 'a shop owner gets no signal');

select * from finish();
rollback;
