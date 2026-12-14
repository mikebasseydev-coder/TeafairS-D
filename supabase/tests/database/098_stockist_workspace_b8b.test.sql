-- B8b: the stockist workspace (plan 2026-12-11 §3; approved 2026-12-12). The
-- STOCKIST role, routing (territory depot, zone depot, REGIONAL; Monvelo
-- always REGIONAL), the CSM's appointments citing a DISTRIBUTION decision,
-- confirm / refuse / dispatch / resend / confirm delivery with the owner's
-- code and its lock, the sweep leaving a confirmed order, and the reads.
begin;
create extension if not exists pgtap with schema extensions;

select plan(74);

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
select pg_temp.o(n), '7eaf0000-0000-4000-8000-000000000001', 'B8B-GTB-' || n, 12000, pg_temp.u(8) from generate_series(1, 5) n where n not in (4, 5);
insert into public.trade_stock_releases (order_id, tenant_id, warehouse_id, logistics_approved_by)
select pg_temp.o(n), '7eaf0000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001', pg_temp.u(7)
  from generate_series(1, 5) n where n not in (4, 5);
-- O5 is left waiting for Finance, so the midnight sweep still cancels it
set local session_replication_role = origin;
do $$ begin perform vault.create_secret('test-gw-secret', 'gateway_secret'); end $$;
select public.stock_reserve_order(o, now() + interval '12 hours')
  from public.orders o where o.id in (select pg_temp.o(n) from generate_series(1, 5) n) order by o.id;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;

-- a citable DISTRIBUTION decision for TEAFAIR (as 084): CSM 8 files, ZSM 1 reviews
create function pg_temp.cite() returns uuid language plpgsql as $$
declare v_rid uuid; v_slot jsonb; v_id uuid;
begin
  perform pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
  v_rid := (public.file_contact_report(pg_temp.k(100), jsonb_build_object(
    'met_at', now() - interval '1 hour', 'channel', 'MEETING',
    'attendees', jsonb_build_array(jsonb_build_object('name', 'Ada', 'side', 'TEAFAIR')),
    'summary', 'Agreed the Ikeja stockist.',
    'decisions', jsonb_build_array(jsonb_build_object('subject', 'DISTRIBUTION', 'text', 'Ikeja stockist')),
    'recipients', jsonb_build_array(jsonb_build_object('name', 'Chidi', 'channel', 'WHATSAPP', 'address', '+2348031112222'))))
    ->> 'report_id')::uuid;
  perform pg_temp.act(pg_temp.u(1), '7eaf0000-0000-4000-8000-000000000001');
  perform public.review_contact_report(pg_temp.k(101), v_rid, 'APPROVED');
  perform pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
  v_slot := public.request_contact_report_hard_copy(pg_temp.k(102), v_rid, 'application/pdf', 1000);
  perform set_config('role', 'postgres', true);
  insert into storage.objects (bucket_id, name, metadata)
  values ('contact-reports', v_slot ->> 'storage_path', jsonb_build_object('size', '1000', 'mimetype', 'application/pdf'));
  perform pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
  perform public.attach_contact_report_hard_copy(pg_temp.k(103), (v_slot ->> 'hard_copy_id')::uuid);
  perform set_config('role', 'postgres', true);
  select d.id into v_id from public.contact_report_decisions d where d.report_id = v_rid;
  return v_id;
end; $$;
insert into got select 'decision', to_jsonb(pg_temp.cite());
select pg_temp.reset();
create function pg_temp.dec() returns uuid language sql as $$ select (v #>> '{}')::uuid from got where k = 'decision' $$;
grant execute on function pg_temp.dec() to authenticated;

-- ── the role ────────────────────────────────────────────────────────────
select throws_ok($$ insert into public.tenant_users (tenant_id, profile_id, role, status)
                    values ('5eac0000-0000-4000-8000-000000000001', 'b8b00000-0000-4000-8000-000000000003', 'STOCKIST', 'ACTIVE') $$,
  '23514', null, 'a STOCKIST needs a territory');

-- ── routing ─────────────────────────────────────────────────────────────
select is(public.trade_fulfilment_warehouse('7eaf0000-0000-4000-8000-000000000001', 'b8b20000-0000-4000-8000-000000000001', 'BANK_TRANSFER'),
  'b8b30000-0000-4000-8000-000000000003'::uuid, 'no trade depot named: a bank transfer goes to the REGIONAL warehouse (B8d)');
select pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
select is(public.set_trade_stockist(pg_temp.k(30), pg_temp.dec(), null, 'b8b10000-0000-4000-8000-000000000001',
                                    'b8b30000-0000-4000-8000-000000000002') ->> 'warehouse_id',
  'b8b30000-0000-4000-8000-000000000002', 'the CSM names the zone''s depot (D2, in Epe)');
select pg_temp.reset();
select is(public.trade_fulfilment_warehouse('7eaf0000-0000-4000-8000-000000000001', 'b8b20000-0000-4000-8000-000000000001', 'TRANSFER_ON_DELIVERY'),
  'b8b30000-0000-4000-8000-000000000002'::uuid, 'Ikeja has no depot of its own: the zone''s');
select pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
select lives_ok(format('select public.set_trade_stockist(%L, %L, %L, null, %L)', pg_temp.k(31), pg_temp.dec(),
                       'b8b20000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000001'),
  'the CSM names Ikeja''s own depot (D1)');
select throws_ok(format('select public.set_trade_stockist(%L, %L, %L, null, %L)', pg_temp.k(32), pg_temp.dec(),
                        'b8b20000-0000-4000-8000-000000000002', 'b8b30000-0000-4000-8000-000000000001'),
  'P0001', 'the depot must be in that territory', 'a depot outside the territory is refused');
select throws_ok(format('select public.set_trade_stockist(%L, %L, null, null, %L)', pg_temp.k(33), pg_temp.dec(),
                        'b8b30000-0000-4000-8000-000000000001'),
  'P0001', 'name either a territory or a zone', 'neither a territory nor a zone is refused');
select throws_ok(format('select public.set_trade_stockist(%L, %L, %L, null, %L)', pg_temp.k(34), pg_temp.dec(),
                        'b8b20000-0000-4000-8000-000000000001', 'b8b30000-0000-4000-8000-000000000003'),
  'P0001', 'choose a stockist depot', 'a REGIONAL warehouse is not a trade depot');
select pg_temp.reset();
select is(public.trade_fulfilment_warehouse('7eaf0000-0000-4000-8000-000000000001', 'b8b20000-0000-4000-8000-000000000001', 'CASH_ON_DELIVERY'),
  'b8b30000-0000-4000-8000-000000000001'::uuid, 'cash goes to Ikeja''s own depot');
select is(public.trade_fulfilment_warehouse('7eaf0000-0000-4000-8000-000000000001', 'b8b20000-0000-4000-8000-000000000001', 'MONVELO'),
  'b8b30000-0000-4000-8000-000000000003'::uuid, 'Monvelo always goes REGIONAL');
update public.tenant_users set status = 'DISABLED' where profile_id = pg_temp.u(3);
select is(public.trade_fulfilment_warehouse('7eaf0000-0000-4000-8000-000000000001', 'b8b20000-0000-4000-8000-000000000001', 'CASH_ON_DELIVERY'),
  'b8b30000-0000-4000-8000-000000000002'::uuid, 'a depot whose STOCKIST is not ACTIVE is skipped: the zone''s');
update public.tenant_users set status = 'ACTIVE' where profile_id = pg_temp.u(3);
select ok((select prosrc ~ 'trade_fulfilment_warehouse\(' from pg_proc where proname = 'place_trade_order'),
  'place_trade_order routes through trade_fulfilment_warehouse');

-- ── appointing the STOCKIST ─────────────────────────────────────────────
select pg_temp.act(pg_temp.u(8), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.set_warehouse_stockist(%L, %L, %L, %L)', pg_temp.k(40), pg_temp.dec(),
                        'b8b30000-0000-4000-8000-000000000001', pg_temp.u(4)),
  'P0001', 'choose an active stockist of the depot''s territory', 'a STOCKIST of another territory is refused');
select throws_ok(format('select public.set_warehouse_stockist(%L, %L, %L, %L)', pg_temp.k(41), pg_temp.dec(),
                        'b8b30000-0000-4000-8000-000000000003', pg_temp.u(3)),
  'P0001', 'only a stockist depot has a stockist', 'a REGIONAL warehouse has no STOCKIST');
select is(public.set_warehouse_stockist(pg_temp.k(42), pg_temp.dec(), 'b8b30000-0000-4000-8000-000000000001', pg_temp.u(3))
            ->> 'stockist_id', pg_temp.u(3)::text, 'the CSM appoints Ikeja''s STOCKIST');
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.set_warehouse_stockist(%L, %L, %L, %L)', pg_temp.k(43), pg_temp.dec(),
                        'b8b30000-0000-4000-8000-000000000001', pg_temp.u(3)), '42501', null, 'a TM cannot appoint one');

-- ── confirm ─────────────────────────────────────────────────────────────
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(50), pg_temp.o(1)), '42501',
  'not permitted to fulfil this order', 'the TM cannot confirm (not the depot''s)');
select pg_temp.act(pg_temp.u(4), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(51), pg_temp.o(1)), '42501',
  'not permitted to fulfil this order', 'another depot''s STOCKIST cannot confirm');
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.confirm_trade_order(%L, %L)', pg_temp.k(52), pg_temp.o(4)), '42501',
  'not permitted to fulfil this order', 'a Monvelo order is not the depot''s to confirm');
select is(public.confirm_trade_order(pg_temp.k(53), pg_temp.o(1)) ->> 'status', 'CONFIRMED', 'the STOCKIST confirms O1');
select is(public.confirm_trade_order(pg_temp.k(53), pg_temp.o(1)) ->> 'status', 'CONFIRMED', 'a replay answers the same');
select is(public.confirm_trade_order(pg_temp.k(54), pg_temp.o(1)) ->> 'status', 'CONFIRMED', 'confirming again is harmless');
select pg_temp.reset();
select ok((select bool_and(expires_at > now() + interval '6 days') from public.stock_reservations
            where order_id = pg_temp.o(1) and status = 'RESERVED'), 'confirming holds the stock');

-- the midnight sweep skips a confirmed order, and still cancels an unconfirmed one
-- (the guard allows only later expiries; the fixture moves the clock back with triggers off)
set local session_replication_role = replica;
update public.stock_reservations set expires_at = now() - interval '1 minute' where order_id in (pg_temp.o(1), pg_temp.o(5));
set local session_replication_role = origin;
select ok(public.stock_reservation_sweep() >= 1, 'the sweep runs');
select is((select status from public.orders where id = pg_temp.o(1)), 'PENDING', 'the confirmed O1 survives the sweep');
select is((select status from public.orders where id = pg_temp.o(5)), 'CANCELLED', 'the unconfirmed O5 is cancelled');
update public.stock_reservations set expires_at = now() + interval '1 day' where order_id = pg_temp.o(1);

-- ── refuse ──────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.refuse_trade_order(%L, %L, %L)', pg_temp.k(60), pg_temp.o(3), 'no'), 'P0001',
  'give a reason of 5 to 300 characters', 'a refusal needs a reason');
-- B8d: every depot order is paid first, and a paid order is never refused at a desk (B8c: Finance refunds it)
select throws_ok(format('select public.refuse_trade_order(%L, %L, %L)', pg_temp.k(61), pg_temp.o(3), '  No   200ml left today '),
  'P0001', 'an order paid by bank transfer is not refused at the warehouse; Finance handles its refund',
  'the STOCKIST cannot refuse the paid O3');
select pg_temp.reset();
select is((select status from public.orders where id = pg_temp.o(3)), 'PENDING', 'the order stays open');
select is((select array_agg(distinct status) from public.stock_reservations where order_id = pg_temp.o(3)), array['RESERVED'],
  'its stock stays held');
select is((select count(*)::int from public.trade_fulfilments where order_id = pg_temp.o(3)), 0,
  'no fulfilment row is written for the refused attempt');
select is((select count(*)::int from public.notifications where kind = 'TRADE_ORDER_REFUSED' and user_id = pg_temp.u(2)
             and payload ->> 'order_id' = pg_temp.o(3)::text), 0, 'and nobody is told of a refusal');
select is(public.notification_category('TRADE_ORDER_REFUSED'), 'delivery', 'filed with deliveries in the Action Inbox');

-- ── dispatch ────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.dispatch_trade_order(%L, %L, null, %L)', pg_temp.k(70), pg_temp.o(1), 'wrong'),
  '42501', 'this operation must come through its gateway', 'dispatch needs the gateway proof');
select throws_ok(format('select public.dispatch_trade_order(%L, %L, null, %L)', pg_temp.k(71), pg_temp.o(2), 'test-gw-secret'),
  'P0001', 'confirm the order before dispatching it', 'an unconfirmed order cannot be dispatched');
select is(public.confirm_trade_order(pg_temp.k(72), pg_temp.o(2)) ->> 'status', 'CONFIRMED', 'O2 is confirmed');
select throws_ok(format('select public.dispatch_trade_order(%L, %L, null, %L)', pg_temp.k(73), pg_temp.o(2), 'test-gw-secret'),
  'P0001', null, 'a shop whose owner has no verified email cannot be dispatched (no code to send)');
insert into got values ('d1', public.dispatch_trade_order(pg_temp.k(74), pg_temp.o(1), ' GIG-77 ', 'test-gw-secret'));
select ok((select v ->> 'code' ~ '^[0-9]{6}$' from got where k = 'd1'), 'dispatch returns a 6-digit code to the gateway');
select is((select v ->> 'destination_email' from got where k = 'd1'), 'b8b-5@rtm.local', 'and the owner''s verified email');
select is((select v ->> 'reference' from got where k = 'd1'), 'TR-' || upper(substr(replace(pg_temp.o(1)::text, '-', ''), 1, 6)),
  'and the reference');
insert into got values ('d1r', public.dispatch_trade_order(pg_temp.k(74), pg_temp.o(1), ' GIG-77 ', 'test-gw-secret'));
select ok((select (v ->> 'replayed')::boolean and not v ? 'code' and not v ? 'destination_email' from got where k = 'd1r'),
  'a replay carries no code and no address');
select pg_temp.reset();
select is((select status from public.orders where id = pg_temp.o(1)), 'IN_TRANSIT', 'the order is in transit');
select is((select tracking_reference from public.trade_fulfilments where order_id = pg_temp.o(1)), 'GIG-77', 'with its tracking');
select is((select quantity::numeric from public.inventory_batches where id = 'b8b60000-0000-4000-8000-000000000001'), 27::numeric,
  'the stock left the depot');

-- ── resend ──────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
insert into got values ('r1', public.resend_trade_delivery_code(pg_temp.k(80), pg_temp.o(1), 'test-gw-secret'));
select ok((select v ->> 'code' ~ '^[0-9]{6}$' from got where k = 'r1'), 'a resend draws a new code');
select pg_temp.reset();
select is((select count(*)::int from public.trade_delivery_codes where order_id = pg_temp.o(1) and superseded_at is null), 1,
  'only the newest code is live');
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
insert into got values ('r2', public.resend_trade_delivery_code(pg_temp.k(81), pg_temp.o(1), 'test-gw-secret'));
select throws_ok(format('select public.resend_trade_delivery_code(%L, %L, %L)', pg_temp.k(82), pg_temp.o(1), 'test-gw-secret'),
  'P0001', 'too many codes for this delivery; try again within the hour', 'at most 3 codes an hour');

-- ── confirm delivery ────────────────────────────────────────────────────
create function pg_temp.wrong() returns text language sql as $$
  select case when (select v ->> 'code' from got where k = 'r2') = '000000' then '000001' else '000000' end $$;
grant execute on function pg_temp.wrong() to authenticated;
select is(public.confirm_trade_delivery(pg_temp.k(90), pg_temp.o(1), (select v ->> 'code' from got where k = 'd1')) ->> 'reason',
  'INVALID', 'a superseded code no longer works');
select is(public.confirm_trade_delivery(pg_temp.k(91), pg_temp.o(1), pg_temp.wrong()) ->> 'attempts_remaining', '3',
  'each wrong code counts');
select is(public.confirm_trade_delivery(pg_temp.k(92), pg_temp.o(1), pg_temp.wrong()) ->> 'reason', 'INVALID', 'a third');
select is(public.confirm_trade_delivery(pg_temp.k(93), pg_temp.o(1), pg_temp.wrong()) ->> 'reason', 'INVALID', 'a fourth');
select is(public.confirm_trade_delivery(pg_temp.k(94), pg_temp.o(1), pg_temp.wrong()) ->> 'reason', 'LOCKED', 'the fifth locks it');
select is(public.confirm_trade_delivery(pg_temp.k(95), pg_temp.o(1), (select v ->> 'code' from got where k = 'r2')) ->> 'reason',
  'LOCKED', 'while locked, even the right code waits');
select throws_ok(format('select public.confirm_trade_delivery(%L, %L, %L)', pg_temp.k(96), pg_temp.o(1), '12345'), 'P0001',
  'the delivery code must be 6 digits', 'a code is 6 digits');
select pg_temp.reset();
update public.trade_fulfilments set code_locked_until = now() - interval '1 second' where order_id = pg_temp.o(1);
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok(format('select public.confirm_trade_delivery(%L, %L, %L)', pg_temp.k(97), pg_temp.o(1), '123456'), '42501',
  'not permitted to fulfil this order', 'the TM cannot confirm the delivery');
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
select is(public.confirm_trade_delivery(pg_temp.k(98), pg_temp.o(1), (select v ->> 'code' from got where k = 'r2')) ->> 'confirmed',
  'true', 'after the lock, the right code delivers');
select is(public.confirm_trade_delivery(pg_temp.k(99), pg_temp.o(1), '000000') ->> 'confirmed', 'true',
  'a later try on a delivered order answers delivered');
select throws_ok(format('select public.refuse_trade_order(%L, %L, %L)', pg_temp.k(110), pg_temp.o(1), 'Too late now'), 'P0001',
  'only an order not yet dispatched can be refused', 'a delivered order cannot be refused');
select pg_temp.reset();
select is((select status from public.orders where id = pg_temp.o(1)), 'DELIVERED', 'the order is delivered');
select is((select status from public.trade_fulfilments where order_id = pg_temp.o(1)), 'DELIVERED', 'and its fulfilment');

-- ── the stockist's reads ────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(3), '7eaf0000-0000-4000-8000-000000000001');
insert into got values ('orders', public.get_stockist_orders()), ('today', public.get_stockist_today()),
                       ('stock', public.get_stockist_stock());
select is((select jsonb_array_length(v -> 'to_dispatch') from got where k = 'orders'), 1, 'O2 waits for dispatch');
select is((select jsonb_array_length(v -> 'to_confirm') from got where k = 'orders'), 1, 'the paid, released O3 waits for confirmation');
select is((select jsonb_array_length(v -> 'closed_today') from got where k = 'orders'), 1, 'O1 delivered today');
select is((select v -> 'to_dispatch' -> 0 ->> 'owner_email_on_file' from got where k = 'orders'), 'false',
  'O2 says its owner has no verified email');
select is((select (v ->> 'delivered_today')::int from got where k = 'today'), 1, 'today: one delivered');
select is((select (v ->> 'to_dispatch')::int from got where k = 'today'), 1, 'today: one to dispatch');
select is((select v -> 'depots' -> 0 ->> 'name' from got where k = 'today'), 'B8B-D1', 'today names the depot');
select is((select e ->> 'state' from got, jsonb_array_elements(v -> 'items') e
            where k = 'stock' and e ->> 'sku_code' = 'PURERIGIN-COCONUT-OIL-100ML'), 'low',
  'the 100ml (12 of a 24 carton) is low');
select is((select (e ->> 'available')::numeric from got, jsonb_array_elements(v -> 'items') e
            where k = 'stock' and e ->> 'sku_code' = 'PURERIGIN-COCONUT-OIL-200ML'), 18::numeric,
  'the 200ml: 27 on hand, 3 held each for O2, O3 (paid, not refused: B8d) and the Monvelo O4');
select pg_temp.act(pg_temp.u(4), '7eaf0000-0000-4000-8000-000000000001');
select is((select jsonb_array_length(public.get_stockist_orders() -> 'to_dispatch')), 0, 'another depot''s STOCKIST sees none of it');
select pg_temp.act(pg_temp.u(2), '7eaf0000-0000-4000-8000-000000000001');
select throws_ok($$ select public.get_stockist_orders() $$, '42501', null, 'the TM cannot read the stockist''s workspace');
select pg_temp.reset();

select ok((select bool_and(p.prosecdef and 'search_path=public, pg_temp' = any(p.proconfig))
             from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('confirm_trade_order', 'refuse_trade_order', 'dispatch_trade_order',
                                'resend_trade_delivery_code', 'confirm_trade_delivery', 'get_active_delivery_contact',
                                'get_stockist_today', 'get_stockist_orders', 'get_stockist_stock',
                                'set_warehouse_stockist', 'set_trade_stockist', 'upsert_agent_payout_profile',
                                'get_my_payout_profile')),
  'every B8b RPC is SECURITY DEFINER with the pinned search_path');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                       and p.proname in ('trade_depot_stockist', 'trade_fulfilment_warehouse', 'set_warehouse_stockist', 'set_trade_stockist',
                                         'trade_can_fulfil', 'trade_owner_code_email', 'trade_draw_code', 'trade_order_reference',
                                         'confirm_trade_order', 'refuse_trade_order', 'dispatch_trade_order',
                                         'resend_trade_delivery_code', 'confirm_trade_delivery', 'trade_contact_role',
                                         'get_active_delivery_contact', 'stockist_depot_ids', 'stockist_order_row',
                                         'get_stockist_orders', 'stockist_stock_rows', 'get_stockist_stock', 'get_stockist_today')
                       and p.prosrc ~ '(monvelo|web)_'),
  'no B8b trade or stockist function names a monvelo_ or web_ object (A6 §15)');
select ok(not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
                       and p.proname in ('trade_depot_stockist', 'trade_fulfilment_warehouse', 'set_warehouse_stockist', 'set_trade_stockist',
                                         'trade_can_fulfil', 'trade_owner_code_email', 'trade_draw_code', 'trade_order_reference',
                                         'confirm_trade_order', 'refuse_trade_order', 'dispatch_trade_order',
                                         'resend_trade_delivery_code', 'confirm_trade_delivery', 'trade_contact_role',
                                         'get_active_delivery_contact', 'stockist_depot_ids', 'stockist_order_row',
                                         'get_stockist_orders', 'stockist_stock_rows', 'get_stockist_stock', 'get_stockist_today') and p.prosrc ~* 'district'),
  'no district anywhere');

select * from finish();
rollback;
