-- B8b privacy (plan 2026-12-11 §1 gaps 1 and 2, §3.1 Addition 1, §3.2
-- Addition 2; approved 2026-12-12): the class A tables are staff-only; the
-- shop's phone and the OTP destination left the grants; the delivery contact
-- is the depot's STOCKIST's alone, only while the delivery is live, audited;
-- the stockist reads carry no phone or email; the payout profile is
-- unreadable and never echoed (idempotency, audit, replies).
begin;
create extension if not exists pgtap with schema extensions;

select plan(57);

create function pg_temp.act(p_uid uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated',
                              'app_metadata', jsonb_build_object('active_tenant_id', p_tenant))::text, true);
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.u(n integer) returns uuid language sql immutable as
  $$ select ('b8b00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.o(n integer) returns uuid language sql immutable as
  $$ select ('b8b40000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('b8b90000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.o(integer),
  pg_temp.k(integer) to authenticated;

-- TEAFAIR (T): ZSM 1 (covers zone Z), TM 2 (Ikeja), STOCKIST 3 (Ikeja, runs
-- depot D1), STOCKIST 4 (Epe, runs D2), shop owner 5 (verified email, owns
-- shop A), POS agent 6, LM 7 (reports to CSM 8), CSM 8, DSA 12 (Ikeja).
-- SUREACH: ZSM 10. Person 11 owns shop B and has no verified email.
set local session_replication_role = replica;
delete from vault.secrets where name = 'gateway_secret';
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'b8b-' || n || '@rtm.local', case when n = 11 then null else now() end
  from generate_series(1, 12) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Person ' || n, 'b8b-' || n || '@rtm.local' from generate_series(1, 12) n
on conflict (id) do nothing;
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('b8b10000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'Ogun', 'OG', pg_temp.u(1));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b8b20000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'b8b10000-0000-4000-8000-000000000001', 'Ikeja B8b'),
  ('b8b20000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'b8b10000-0000-4000-8000-000000000001', 'Epe B8b');
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  ('b8b80000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(1), 'ZSM', null, 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(2), 'TM', 'b8b20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000003', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(3), 'STOCKIST', 'b8b20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000004', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(4), 'STOCKIST', 'b8b20000-0000-4000-8000-000000000002', 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000005', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(5), 'RETAIL_SHOP_OWNER', null, 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000006', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(6), 'POS_AGENT', 'b8b20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000008', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(8), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  ('b8b80000-0000-4000-8000-000000000007', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(7), 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b8b80000-0000-4000-8000-000000000008'),
  ('b8b80000-0000-4000-8000-000000000012', '7eaf0000-0000-4000-8000-000000000001', pg_temp.u(12), 'DSA', 'b8b20000-0000-4000-8000-000000000001', 'ACTIVE', true, 'b8b80000-0000-4000-8000-000000000002'),
  ('b8b80000-0000-4000-8000-000000000010', '5eac0000-0000-4000-8000-000000000001', pg_temp.u(10), 'ZSM', null, 'ACTIVE', true, null);
insert into public.warehouses (id, tenant_id, name, kind, territory_id, manager_id) values
  ('b8b30000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'B8B-D1', 'STOCKIST', 'b8b20000-0000-4000-8000-000000000001', pg_temp.u(3)),
  ('b8b30000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'B8B-D2', 'STOCKIST', 'b8b20000-0000-4000-8000-000000000002', pg_temp.u(4)),
  ('b8b30000-0000-4000-8000-000000000003', '7eaf0000-0000-4000-8000-000000000001', 'B8B-R1', 'REGIONAL', 'b8b20000-0000-4000-8000-000000000001', null);
insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, address_text, location) values
  ('b8b50000-0000-4000-8000-000000000001', 'Shop A B8b', '+2348011110001', pg_temp.u(5), 'HIGH_DENSITY', '1 Allen Avenue',
   extensions.st_setsrid(extensions.st_makepoint(3.35, 6.60), 4326)),
  ('b8b50000-0000-4000-8000-000000000002', 'Shop B B8b', '+2348011110002', pg_temp.u(11), 'HIGH_DENSITY', '2 Allen Avenue',
   extensions.st_setsrid(extensions.st_makepoint(3.35, 6.60), 4326));
insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  ('b8b60000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001',
   'PURERIGIN-COCONUT-OIL-200ML', 'B8B-1', 30, now() + interval '200 days'),
  ('b8b60000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001',
   'PURERIGIN-COCONUT-OIL-100ML', 'B8B-2', 12, now() + interval '200 days');
-- O1, O3, O5: at D1 for shop A; O2: at D1 for shop B; O4: Monvelo at D1. B8d (2026-12-14): customers pay
-- Teafair directly, so O1, O2, O3 and O5 are bank transfers Finance cleared and the LM released (both gates)
insert into public.orders (id, tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                           territory_id, fulfilment_warehouse_id, settlement_method, placed_by, created_at)
select pg_temp.o(n), '7eaf0000-0000-4000-8000-000000000001', 'FIELD_SALES',
       case when n = 2 then 'b8b50000-0000-4000-8000-000000000002'::uuid else 'b8b50000-0000-4000-8000-000000000001'::uuid end,
       pg_temp.u(2), pg_temp.u(2), 12000, 'PENDING', 'b8b20000-0000-4000-8000-000000000001',
       'b8b30000-0000-4000-8000-000000000001',
       case n when 4 then 'MONVELO' else 'BANK_TRANSFER' end,
       case when n = 1 then pg_temp.u(5) else pg_temp.u(2) end, now() - make_interval(mins => 60 - n)
  from generate_series(1, 5) n;
insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
select '7eaf0000-0000-4000-8000-000000000001', pg_temp.o(n), 'PURERIGIN-COCONUT-OIL-200ML', 3, 4000 from generate_series(1, 5) n;
insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
select pg_temp.o(n), '7eaf0000-0000-4000-8000-000000000001', 'B8B-GTB-' || n, 12000, pg_temp.u(8) from generate_series(1, 5) n where n <> 4;
insert into public.trade_stock_releases (order_id, tenant_id, warehouse_id, logistics_approved_by)
select pg_temp.o(n), '7eaf0000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001', pg_temp.u(7)
  from generate_series(1, 5) n where n <> 4;
set local session_replication_role = origin;
do $$ begin perform vault.create_secret('test-gw-secret', 'gateway_secret'); end $$;
select public.stock_reserve_order(o, now() + interval '12 hours')
  from public.orders o where o.id in (select pg_temp.o(n) from generate_series(1, 5) n) order by o.id;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;

-- ── gap 2: the class A tables are staff-only ────────────────────────────
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select ok((select count(*) from public.orders where id in (select pg_temp.o(n) from generate_series(1, 5) n)) = 5,
  'the TM (staff) still reads the tenant''s orders');
select ok((select count(*) from public.warehouses where tenant_id = '7eaf0000-0000-4000-8000-000000000001') >= 3,
  'and its warehouses');
select pg_temp.act(pg_temp.u(5), '7eaf0000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.orders), 0, 'a shop owner reads no order row');
select is((select count(*)::int from public.inventory_batches), 0, 'nor any stock');
select is((select count(*)::int from public.warehouses), 0, 'nor any warehouse');
select pg_temp.act(pg_temp.u(6), '7eaf0000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.orders), 0, 'a POS agent reads no order row');
select is((select count(*)::int from public.payments), 0, 'nor any payment');
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select is((select count(*)::int from public.orders), 0, 'a STOCKIST reads no order row directly');
select is((select count(*)::int from public.stock_reservations), 0, 'nor any reservation');
select is((select count(*)::int from public.trade_fulfilments), 0, 'nor any trade fulfilment row');
select is((select count(*)::int from public.my_staff_tenant_ids()), 0, 'my_staff_tenant_ids() leaves a STOCKIST out');
select pg_temp.reset();
select is((select count(*)::int from pg_policies p
            where p.schemaname = 'public'
              and p.tablename in ('zones', 'territories', 'tenant_shop_coverage', 'routes', 'route_waypoints',
                                  'field_check_ins', 'warehouses', 'brand_approval_policies', 'central_products',
                                  'inventory_batches', 'requisitions', 'requisition_items', 'orders', 'order_items',
                                  'retail_stock_pickups', 'retail_stock_pickup_items', 'web_pos_partners',
                                  'web_pos_venues', 'payments', 'web_commissions', 'cash_audit_batches',
                                  'stock_movements', 'stock_reservations')
              and p.qual ~ 'my_staff_tenant_ids' and p.qual !~ 'my_tenant_ids\('),
  23, 'all 23 class A policies read my_staff_tenant_ids() and nothing wider');

-- ── gap 1: the shop's phone and the OTP destination left the grants ─────
select ok(not has_column_privilege('authenticated', 'public.retail_shops', 'contact_phone', 'select'),
  'authenticated cannot select retail_shops.contact_phone');
select ok(has_column_privilege('authenticated', 'public.retail_shops', 'shop_name', 'select'),
  'the shop''s name is still granted');
select ok(not has_column_privilege('authenticated', 'public.otp_challenges', 'destination_phone', 'select'),
  'authenticated cannot select otp_challenges.destination_phone');
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$ select contact_phone from public.retail_shops limit 1 $$, '42501', null,
  'a TM selecting a shop''s phone is refused');
select pg_temp.act(pg_temp.u(5), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$ select contact_phone from public.retail_shops where owner_id = auth.uid() $$, '42501', null,
  'even the owner reads the phone only through an RPC');
select pg_temp.reset();

-- ── Addition 1: the delivery contact ────────────────────────────────────
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501',
  'the shop''s contact is available only while its delivery is live',
  'before the depot confirms, there is no contact');
select is(public.confirm_trade_order(pg_temp.k(1), pg_temp.o(1)) ->> 'status', 'CONFIRMED', 'the STOCKIST confirms O1');
insert into got values ('c1', public.get_active_delivery_contact(pg_temp.o(1)));
select is((select v ->> 'contact_phone' from got where k = 'c1'), '+2348011110001', 'confirmed: the STOCKIST gets the phone');
select is((select v ->> 'shop_name' from got where k = 'c1'), 'Shop A B8b', 'with the shop''s name');
select pg_temp.reset();
select is((select count(*)::int from public.audit_logs
            where operation = 'TRADE_DELIVERY_CONTACT_VIEWED' and actor_id = pg_temp.u(3)), 1,
  'the read is audited');
select ok((select bool_and(coalesce(after::text, '') !~ '8011110001' and coalesce(before::text, '') !~ '8011110001')
             from public.audit_logs where operation = 'TRADE_DELIVERY_CONTACT_VIEWED'),
  'the audit row never holds the number');
select is((select after ->> 'order_id' from public.audit_logs
            where operation = 'TRADE_DELIVERY_CONTACT_VIEWED' and actor_id = pg_temp.u(3)), pg_temp.o(1)::text,
  'it names the order');

select pg_temp.act(pg_temp.u(4), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501', null,
  'another depot''s STOCKIST is refused');
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501', null,
  'the TM is refused');
select pg_temp.act(pg_temp.u(1), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501', null,
  'the ZSM is refused');
select pg_temp.act(pg_temp.u(12), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501', null,
  'the DSA is refused until B9');
select pg_temp.act(pg_temp.u(10), '5eac0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501', null,
  'another tenant is refused');

-- in transit: still live
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
insert into got values ('d1', public.dispatch_trade_order(pg_temp.k(2), pg_temp.o(1), null, 'test-gw-secret'));
select is(public.get_active_delivery_contact(pg_temp.o(1)) ->> 'contact_phone', '+2348011110001',
  'in transit: the STOCKIST still gets the phone');
-- delivered: closed
select is(public.confirm_trade_delivery(pg_temp.k(3), pg_temp.o(1), (select v ->> 'code' from got where k = 'd1')) ->> 'confirmed',
  'true', 'the owner''s code delivers O1');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(1)), '42501',
  'the shop''s contact is available only while its delivery is live', 'delivered: the contact is closed');
-- not refused (B8d): closed
-- B8d: a paid order is never refused at a desk, so O3 stays unconfirmed: no contact either
select throws_ok(format('select public.refuse_trade_order(%L, %L, %L)', pg_temp.k(4), pg_temp.o(3), 'Out of the 200ml today'),
  'P0001', null, 'the STOCKIST cannot refuse the paid O3');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(3)), '42501', null,
  'unconfirmed: the contact is closed');
select pg_temp.reset();
update public.orders set status = 'CANCELLED' where id = pg_temp.o(5);
insert into public.trade_fulfilments (order_id, tenant_id, warehouse_id, status, confirmed_at, confirmed_by)
values (pg_temp.o(5), '7eaf0000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001', 'CONFIRMED', now(), pg_temp.u(3));
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.get_active_delivery_contact(%L)', pg_temp.o(5)), '42501', null,
  'cancelled: the contact is closed');

-- the stockist's reads carry no phone and no email
insert into got values ('orders', public.get_stockist_orders()), ('today', public.get_stockist_today()),
                       ('stock', public.get_stockist_stock());
select pg_temp.reset();
select ok((select bool_and(v::text !~ '801111000' and v::text !~ '@rtm\.local') from got where k in ('orders', 'today', 'stock')),
  'get_stockist_orders, get_stockist_today and get_stockist_stock hold no phone or email');
select ok((select v::text ~ 'Shop A B8b' from got where k = 'orders'), 'the orders read does name the shop');
select ok(not exists (select 1 from public.idempotency_logs l where l.response::text ~ '@rtm\.local' and l.actor_id = pg_temp.u(3)),
  'no stored reply of the STOCKIST''s holds the owner''s email');
select ok(not exists (select 1 from public.idempotency_logs l
                       where l.actor_id = pg_temp.u(3) and l.response ? 'code'),
  'no stored reply holds a delivery code');
select ok(not has_table_privilege('authenticated', 'public.trade_delivery_codes', 'select'),
  'nobody reads the delivery code hashes');

-- ── Addition 2: the payout profile ──────────────────────────────────────
select ok(not has_table_privilege('authenticated', 'public.agent_payout_profiles', 'select')
      and not has_table_privilege('anon', 'public.agent_payout_profiles', 'select'),
  'anon and authenticated hold no SELECT on agent_payout_profiles');
select ok(has_table_privilege('service_role', 'public.agent_payout_profiles', 'select')
      and not has_table_privilege('service_role', 'public.agent_payout_profiles', 'insert')
      and not has_table_privilege('service_role', 'public.agent_payout_profiles', 'update'),
  'service_role may only read it (finance settlement)');

select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select is(public.get_my_payout_profile() ->> 'on_file', 'false', 'nothing on file yet');
select throws_ok(format('select public.upsert_agent_payout_profile(%L, %L, null, %L, %L)', pg_temp.k(20),
                        '08031234567', '058', '0123456789'), 'P0001',
  'the first save needs your phone, BVN, bank and account number', 'the first save needs every field');
select throws_ok(format('select public.upsert_agent_payout_profile(%L, %L, %L, %L, %L)', pg_temp.k(21),
                        '0803123', '12345678901', '058', '0123456789'), 'P0001',
  'enter a Nigerian mobile number, such as 0803 123 4567', 'a short phone is refused');
select throws_ok(format('select public.upsert_agent_payout_profile(%L, %L, %L, %L, %L)', pg_temp.k(22),
                        '08031234567', '1234567890', '058', '0123456789'), 'P0001', 'a BVN is 11 digits',
  'a 10-digit BVN is refused');
select throws_ok(format('select public.upsert_agent_payout_profile(%L, %L, %L, %L, %L)', pg_temp.k(23),
                        '08031234567', '12345678901', '058', '012345678'), 'P0001',
  'an account number (NUBAN) is 10 digits', 'a 9-digit account is refused');
insert into got values ('p1', public.upsert_agent_payout_profile(pg_temp.k(24), '0803 123 4567', '12345678901', '058', '0123456789'));
select is((select jsonb_build_object('phone', v -> 'phone', 'bvn_last4', v -> 'bvn_last4', 'account_last4', v -> 'account_last4',
                                     'bank_code', v -> 'bank_code') from got where k = 'p1'),
  '{"phone": "+2348031234567", "bvn_last4": "8901", "account_last4": "6789", "bank_code": "058"}'::jsonb,
  'saved: the reply is masked, the phone normalised');
select ok((select v::text !~ '12345678901' and v::text !~ '0123456789' from got where k = 'p1'),
  'the reply holds neither the BVN nor the full account');
select is(public.get_my_payout_profile() ->> 'bvn_last4', '8901', 'get_my_payout_profile reads it back masked');
select throws_ok($$ select bvn from public.agent_payout_profiles $$, '42501', null, 'the owner cannot select the table');
select is(public.upsert_agent_payout_profile(pg_temp.k(25), null, null, '044', null) ->> 'bank_code', '044',
  'an update may change the bank alone');
select pg_temp.reset();
select is((select bvn from public.agent_payout_profiles where profile_id = pg_temp.u(2)), '12345678901',
  'the BVN is kept as given, for finance');
select ok(not exists (select 1 from public.idempotency_logs l
                       where l.key in (pg_temp.k(24), pg_temp.k(25))
                         and l.response::text ~ '12345678901|0123456789'),
  'no stored reply holds the BVN or the full account (the request is kept only as a hash of salted digests)');
select ok(not exists (select 1 from public.audit_logs a
                       where a.operation = 'upsert_agent_payout_profile'
                         and (coalesce(a.after::text, '') || coalesce(a.before::text, '')) ~ '12345678901|0123456789|8031234567'),
  'no audit row holds them either');
select pg_temp.act(pg_temp.u(5), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$ select public.get_my_payout_profile() $$, '42501', null, 'a shop owner has no payout profile');
select pg_temp.act(pg_temp.u(7), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.upsert_agent_payout_profile(%L, %L, %L, %L, %L)', pg_temp.k(26),
                        '08031234567', '12345678901', '058', '0123456789'), '42501', null, 'nor does the LM');

select * from finish();
rollback;
