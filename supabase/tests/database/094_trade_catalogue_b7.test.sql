-- Slice B7 (2026-12-06): the trade catalogue and field checkout.
-- get_trade_catalogue (roles, territory, stock status, packs, tenant
-- isolation, no phone), get_field_order_shops (scope, no phone or owner),
-- place_trade_order with a settlement method (validation, idempotency, whole
-- packs), get_monvelo_checkout (gates mirrored, per-brand room),
-- request_monvelo_financing_for_order (the caller's own completed order key
-- only), PureRigin's display columns, grants and the domain boundary.
begin;
create extension if not exists pgtap with schema extensions;

select plan(48);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1, zone Ekiti: territory Ikeja (regional warehouse W1) with area Allen;
--     territory Ikorodu (no regional warehouse)
--     01 ZSM · 02 ZSA (Ekiti) · 03 TM (Ikeja) · 04 ASA (Allen) · 05 ASA (Allen, a
--     second one) · 06 DSA · 07 shop owner (owns S1) · 08 TM (Ikorodu)
-- T2: 15 TM and 14 ASA (its own territory, warehouse W2)
-- shops: S1, S2 in Ikeja; S3 in Ikorodu; S4 in T2 only
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('b7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('b7100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.shop(n int) returns uuid language sql as $$ select ('b7500000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.pt(lng float8, lat float8) returns extensions.geometry language sql as $$
  select extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326) $$;
create function pg_temp.act(p_uid uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated',
                              'app_metadata', jsonb_build_object('active_tenant_id', p_tenant))::text, true);
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
create function pg_temp.item(p_cat jsonb, p_sku text) returns jsonb language sql as $$
  select i from jsonb_array_elements(p_cat -> 'items') i where i ->> 'sku_code' = p_sku $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.p(int), pg_temp.t1(), pg_temp.t2(),
  pg_temp.shop(int), pg_temp.item(jsonb, text) to authenticated;

insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at)
select pg_temp.p(n), '234810077' || lpad(n::text, 4, '0'), now(), 'b7-' || n || '@rtm.local', now()
  from generate_series(1, 15) n;

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('b7200000-0000-4000-8000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('b7200000-0000-4000-8000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b7300000-0000-4000-8000-000000000001', pg_temp.t1(), 'b7200000-0000-4000-8000-000000000001', 'Ikeja'),
  ('b7300000-0000-4000-8000-000000000002', pg_temp.t1(), 'b7200000-0000-4000-8000-000000000001', 'Ikorodu'),
  ('b7300000-0000-4000-8000-000000000011', pg_temp.t2(), 'b7200000-0000-4000-8000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('b7400000-0000-4000-8000-000000000001', pg_temp.t1(), 'b7300000-0000-4000-8000-000000000001', 'Allen'),
  ('b7400000-0000-4000-8000-000000000011', pg_temp.t2(), 'b7300000-0000-4000-8000-000000000011', 'Allen B');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1), pg_temp.t1(), pg_temp.p(1), 'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(3), pg_temp.t1(), pg_temp.p(3), 'TM', null, 'b7300000-0000-4000-8000-000000000001', null, null, 'ACTIVE', true),
  (pg_temp.tu(8), pg_temp.t1(), pg_temp.p(8), 'TM', null, 'b7300000-0000-4000-8000-000000000002', null, null, 'ACTIVE', true),
  (pg_temp.tu(7), pg_temp.t1(), pg_temp.p(7), 'RETAIL_SHOP_OWNER', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(15), pg_temp.t2(), pg_temp.p(15), 'TM', null, 'b7300000-0000-4000-8000-000000000011', null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1) where id = 'b7200000-0000-4000-8000-000000000001';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(2), pg_temp.t1(), pg_temp.p(2), 'ZSA', 'b7200000-0000-4000-8000-000000000001', null, null, pg_temp.tu(1), 'ACTIVE', true),
  (pg_temp.tu(4), pg_temp.t1(), pg_temp.p(4), 'ASA', null, 'b7300000-0000-4000-8000-000000000001', 'b7400000-0000-4000-8000-000000000001', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(5), pg_temp.t1(), pg_temp.p(5), 'ASA', null, 'b7300000-0000-4000-8000-000000000001', 'b7400000-0000-4000-8000-000000000001', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(6), pg_temp.t1(), pg_temp.p(6), 'DSA', null, 'b7300000-0000-4000-8000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(14), pg_temp.t2(), pg_temp.p(14), 'ASA', null, 'b7300000-0000-4000-8000-000000000011', 'b7400000-0000-4000-8000-000000000011', pg_temp.tu(15), 'ACTIVE', true);

insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, location, address_text) values
  (pg_temp.shop(1), 'Allen Stores', '+2348099911001', pg_temp.p(7), 'MARKET_SQUARE', pg_temp.pt(3.35, 6.60), '1 Allen Avenue'),
  (pg_temp.shop(2), 'Opebi Mart', '+2348099911002', null, 'MARKET_SQUARE', pg_temp.pt(3.36, 6.61), '2 Opebi Road'),
  (pg_temp.shop(3), 'Ikorodu Depot', '+2348099911003', null, 'SUBURBAN', pg_temp.pt(3.50, 6.62), '3 Ikorodu Road'),
  (pg_temp.shop(4), 'Sureach Corner', '+2348099911004', null, 'SUBURBAN', pg_temp.pt(3.37, 6.63), '4 Sureach Close');
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by) values
  (pg_temp.t1(), pg_temp.shop(1), 'b7300000-0000-4000-8000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), pg_temp.shop(2), 'b7300000-0000-4000-8000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), pg_temp.shop(3), 'b7300000-0000-4000-8000-000000000002', pg_temp.p(1)),
  (pg_temp.t2(), pg_temp.shop(4), 'b7300000-0000-4000-8000-000000000011', pg_temp.p(14));

-- products: PureRigin comes from its own migration (TEAFAIR); a T2-only product
insert into public.central_products (tenant_id, sku_code, product_name, brand, category, sale_category, nafdac_number,
                                     unit_price, wholesale_price, carton_units, is_active) values
  (pg_temp.t2(), 'B7-SUREACH-ONLY', 'Sureach Secret Product', 'Sureach', 'Pantry', 'FOOD', 'A7-7001', 1200, 1000, 12, true);

-- warehouses and stock: Ikeja has 240 bottles of 200ml and 6 of 100ml (under a carton)
insert into public.warehouses (id, tenant_id, name, kind, territory_id) values
  ('b7600000-0000-4000-8000-000000000001', pg_temp.t1(), 'IKEJA REGIONAL', 'REGIONAL', 'b7300000-0000-4000-8000-000000000001'),
  ('b7600000-0000-4000-8000-000000000011', pg_temp.t2(), 'IKEJA B REGIONAL', 'REGIONAL', 'b7300000-0000-4000-8000-000000000011');
insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
  (pg_temp.t1(), 'b7600000-0000-4000-8000-000000000001', 'PURERIGIN-COCONUT-OIL-200ML', 'B7-1', 240, now() + interval '1 year'),
  (pg_temp.t1(), 'b7600000-0000-4000-8000-000000000001', 'PURERIGIN-COCONUT-OIL-100ML', 'B7-2', 6, now() + interval '1 year'),
  (pg_temp.t2(), 'b7600000-0000-4000-8000-000000000011', 'B7-SUREACH-ONLY', 'B7-3', 50, now() + interval '1 year');

-- A6 §18.4: Ekiti is on for the app, and both tenants opted in (decision FK skipped, as 012)
insert into public.operational_states (state_code, app_enabled) values ('EK', true)
on conflict (state_code) do update set app_enabled = true;
set local session_replication_role = replica;
insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
values (pg_temp.t1(), 'EK', true, false, gen_random_uuid()), (pg_temp.t2(), 'EK', true, false, gen_random_uuid())
on conflict (tenant_id, state_code) do update set app_enabled = true;
set local session_replication_role = origin;

-- Monvelo: T1 on at ₦200,000 a brand; S1 enrolled in Allen (owner 07 has a
-- verified email); every day supplies; Purerigin has approved terms; the
-- cutoff is pinned to the end of the day (A6 §23 tests do the same)
insert into public.monvelo_tenant_settings (tenant_id, enabled, opening_limit, approval_cap, default_cure_days)
values (pg_temp.t1(), true, 200000, 0, 7)
on conflict (tenant_id) do update set enabled = true, opening_limit = 200000;
update public.monvelo_platform_settings set order_cutoff_local = '23:59:59';
-- (the local seed may already hold Purerigin terms; this file passes either way)
insert into public.monvelo_brand_terms (tenant_id, brand, rebate_bps, valid_from, status, proposed_by, approved_by, approved_at)
select pg_temp.t1(), 'Purerigin', 300, public.monvelo_today() - 1, 'APPROVED', pg_temp.p(1), pg_temp.p(1), now()
 where (public.monvelo_terms_at(pg_temp.t1(), 'Purerigin', public.monvelo_today())).id is null;
insert into public.monvelo_supply_days (tenant_id, area_id, day_of_week, active, set_by)
select pg_temp.t1(), 'b7400000-0000-4000-8000-000000000001', d, true, pg_temp.p(1) from generate_series(1, 7) d;
insert into public.monvelo_consent_challenges (id, tenant_id, shop_id, area_id, code_hash, expires_at, consumed_at, issued_by)
values ('b7700000-0000-4000-8000-000000000001', pg_temp.t1(), pg_temp.shop(1), 'b7400000-0000-4000-8000-000000000001',
        'x', now(), now(), pg_temp.p(4));
insert into public.monvelo_shop_enrolments (tenant_id, shop_id, area_id, recruited_by, consent_at, consent_version, consent_challenge_id)
values (pg_temp.t1(), pg_temp.shop(1), 'b7400000-0000-4000-8000-000000000001', pg_temp.p(4), now(), 'MV-SHARE-2026-10',
        'b7700000-0000-4000-8000-000000000001');

-- ── 1. PureRigin's display columns (the migration's update) ─────────────
select is((select jsonb_agg(jsonb_build_object('sku', sku_code, 'size', size_label, 'img', image_key,
                                                 'pack', break_bulk_units, 'carton', carton_units) order by sku_code)
             from public.central_products where tenant_id = pg_temp.t1() and sku_code like 'PURERIGIN-%'),
          '[{"sku":"PURERIGIN-COCONUT-OIL-100ML","size":"100ml","img":"purerigin-coconut-oil-100ml","pack":6,"carton":24},
            {"sku":"PURERIGIN-COCONUT-OIL-200ML","size":"200ml","img":"purerigin-coconut-oil-200ml","pack":3,"carton":12}]'::jsonb,
          'PureRigin keeps its quarter cartons and gains a size and a picture key');
select throws_ok($$ update public.central_products set image_key = 'https://evil.example/x.png'
                    where tenant_id = pg_temp.t1() and sku_code = 'PURERIGIN-COCONUT-OIL-200ML' $$,
                 '23514', null, 'an image key is a key, never a URL');

-- ── 2. get_trade_catalogue ──────────────────────────────────────────────
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
create temp table cat_asa on commit drop as select public.get_trade_catalogue() as c;
select pg_temp.reset();
select is((select (c ->> 'can_order')::boolean from cat_asa), true, 'an ASA may order');
select is((select c ->> 'territory' from cat_asa), 'Ikeja', 'the ASA reads their own territory');
select is((select pg_temp.item(c, 'PURERIGIN-COCONUT-OIL-200ML') - 'nafdac_number' - 'category' - 'product_name' from cat_asa),
          '{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","brand":"Purerigin","size_label":"200ml",
            "image_key":"purerigin-coconut-oil-200ml","unit_price":4000.00,"carton_units":12,"pack_units":3,
            "carton_price":48000.00,"stock":{"status":"in_stock","available":240.000}}'::jsonb,
          '200ml: the trade price, packs of 3, a carton of 12 at ₦48,000, in stock');
select is((select pg_temp.item(c, 'PURERIGIN-COCONUT-OIL-100ML') -> 'stock' from cat_asa),
          '{"status":"low","available":6.000}'::jsonb, '100ml: under a carton is low');
select is((select pg_temp.item(c, 'PURERIGIN-COCONUT-OIL-200ML') ->> 'nafdac_number' from cat_asa),
          'LG-IKJ-02-2134', 'the NAFDAC number travels with the product');
select is((select pg_temp.item(c, 'B7-SUREACH-ONLY') from cat_asa), null, 'another tenant''s product is never listed');
select ok((select c::text !~ '(\+?234|0)[789][01][0-9]{8}' from cat_asa), 'the catalogue holds no phone number');

select pg_temp.act(pg_temp.p(8), pg_temp.t1());
select is((select public.get_trade_catalogue() -> 'items' -> 0 -> 'stock'), '{"status":"unknown","available":null}'::jsonb,
          'a territory with no regional warehouse shows stock as unknown');
select is((public.get_trade_catalogue() ->> 'can_order')::boolean, false, 'a TM reads but does not order here');

select pg_temp.act(pg_temp.p(7), pg_temp.t1());
select is((public.get_trade_catalogue() ->> 'can_order')::boolean, true, 'a shop owner orders for their own shop (2026-12-08)');
select is(pg_temp.item(public.get_trade_catalogue(), 'PURERIGIN-COCONUT-OIL-200ML') -> 'stock' ->> 'status', 'in_stock',
          'the owner sees the stock of their shop''s territory');

select pg_temp.act(pg_temp.p(2), pg_temp.t1());
select is(public.get_trade_catalogue(pg_temp.shop(3)) ->> 'territory', 'Ikorodu', 'a ZSA reads a shop''s territory in their zone');
select throws_ok($$ select public.get_trade_catalogue(pg_temp.shop(4)) $$, '42501', null,
                 'a ZSA cannot read through another tenant''s shop');

select pg_temp.act(pg_temp.p(6), pg_temp.t1());
select throws_ok($$ select public.get_trade_catalogue() $$, '42501', null, 'a DSA does not read the trade catalogue');

select pg_temp.act(pg_temp.p(14), pg_temp.t2());
select is((select count(*)::int from jsonb_array_elements(public.get_trade_catalogue() -> 'items') i
            where i ->> 'sku_code' like 'PURERIGIN-%'), 0, 'SUREACH never sees TEAFAIR''s PureRigin');
select pg_temp.reset();

-- ── 3. get_field_order_shops ────────────────────────────────────────────
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is((select jsonb_agg(s ->> 'name' order by s ->> 'name') from jsonb_array_elements(public.get_field_order_shops()) s),
          '["Allen Stores","Opebi Mart"]'::jsonb, 'an ASA lists the shops of their territory');
select is((select jsonb_agg(k order by k) from jsonb_object_keys(public.get_field_order_shops() -> 0) k),
          '["address","id","name","territory","territory_id"]'::jsonb, 'a shop row carries no phone and no owner');
select ok(public.get_field_order_shops()::text !~ '2348099911', 'no shop phone reaches the field rep');
select pg_temp.act(pg_temp.p(2), pg_temp.t1());
select is((select jsonb_agg(s ->> 'name' order by s ->> 'name') from jsonb_array_elements(public.get_field_order_shops()) s),
          '["Allen Stores","Ikorodu Depot","Opebi Mart"]'::jsonb, 'a ZSA lists the zone''s shops, never another tenant''s');
select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select throws_ok($$ select public.get_field_order_shops() $$, '42501', null, 'a TM does not order from the app catalogue');
select pg_temp.reset();

-- ── 4. place_trade_order with a settlement method ───────────────────────
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is(public.place_trade_order('b7900000-0000-4000-8000-000000000001', pg_temp.shop(2),
            '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12},{"sku_code":"PURERIGIN-COCONUT-OIL-100ML","qty":6}]', null, 'BANK_TRANSFER')
            ->> 'settlement_method', 'BANK_TRANSFER', 'no stockist here (B8c): a bank transfer first, at the regional warehouse');
select is(public.place_trade_order('b7900000-0000-4000-8000-000000000001', pg_temp.shop(2),
            '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12},{"sku_code":"PURERIGIN-COCONUT-OIL-100ML","qty":6}]', null, 'BANK_TRANSFER')
            ->> 'total_amount', '63000.00', 'a replay returns the first reply (12 × ₦4,000 + 6 × ₦2,500)');
select throws_ok($$ select public.place_trade_order('b7900000-0000-4000-8000-000000000001', pg_temp.shop(2),
                      '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12},{"sku_code":"PURERIGIN-COCONUT-OIL-100ML","qty":6}]',
                      null, 'MONVELO') $$,
                 'TF002', null, 'the same key with another settlement is a mismatch');
select throws_ok($$ select public.place_trade_order('b7900000-0000-4000-8000-000000000002', pg_temp.shop(2),
            '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":3}]', null, 'TRANSFER_ON_DELIVERY') $$,
          'P0001', 'customers pay Teafair directly: by bank transfer, cleared by Finance, or by Monvelo',
          'transfer on delivery is refused (B8d: customers pay Teafair directly)');
select throws_ok($$ select public.place_trade_order(gen_random_uuid(), pg_temp.shop(2),
                      '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":3}]', null, 'CREDIT') $$,
                 'P0001', 'choose how the shop pays: cash or transfer on delivery, bank transfer first, or Monvelo', 'an unknown settlement is refused');
select throws_ok($$ select public.place_trade_order(gen_random_uuid(), pg_temp.shop(2),
                      '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":2}]', null, 'BANK_TRANSFER') $$,
                 'P0001', null, 'two bottles is not a whole pack of three');
select pg_temp.reset();
select is((select jsonb_agg(settlement_method order by settlement_method) from public.orders
            where tenant_id = pg_temp.t1() and retail_shop_id = pg_temp.shop(2)),
          '["BANK_TRANSFER"]'::jsonb, 'one order with its settlement; the replay and the refusals added none');
select throws_ok($$ update public.orders set settlement_method = 'BARTER' where retail_shop_id = pg_temp.shop(2) $$,
                 '23514', null, 'the column only takes the four methods');

-- ── 5. get_monvelo_checkout ─────────────────────────────────────────────
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is(public.get_monvelo_checkout(pg_temp.shop(2)) - 'supply_date' - 'cutoff_at' - 'onboarding' - 'enrolled',
          '{"available":false,"reason":"the shop has no owner account, so it cannot use Monvelo","brands":[]}'::jsonb,
          'an unenrolled shop with no owner account: onboarding cannot reach anyone (2026-12-08)');
create temp table mv on commit drop as select public.get_monvelo_checkout(pg_temp.shop(1)) as c;
select is((select (c ->> 'available')::boolean from mv), true, 'the enrolled shop passes every gate');
select is((select b - 'brand' from mv, jsonb_array_elements(c -> 'brands') b where b ->> 'brand' = 'Purerigin'),
          '{"blocked":null,"limit":200000.00,"exposure":0.00,"remaining":200000.00}'::jsonb,
          'Purerigin: the opening limit, nothing used');
select is((select b ->> 'blocked' from mv, jsonb_array_elements(c -> 'brands') b where b ->> 'brand' = 'Sureach'), null,
          'another tenant''s brand is not listed');
select is((select c ->> 'supply_date' from mv), (public.monvelo_today() + 1)::text, 'the request is for tomorrow');
select throws_ok($$ select public.get_monvelo_checkout(pg_temp.shop(4)) $$, 'P0001', 'shop not found',
                 'a shop the tenant does not cover is not found');
select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select throws_ok($$ select public.get_monvelo_checkout(pg_temp.shop(1)) $$, '42501', null, 'a TM does not read checkout');
select pg_temp.reset();

-- ── 6. request_monvelo_financing_for_order ──────────────────────────────
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select throws_ok($$ select public.request_monvelo_financing_for_order(gen_random_uuid(), 'b7900000-0000-4000-8000-000000000099') $$,
                 'P0001', 'the order this Monvelo request waits for has not been placed', 'an unplaced order key is refused');
select is(public.place_trade_order('b7900000-0000-4000-8000-000000000003', pg_temp.shop(1),
            '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'MONVELO') ->> 'settlement_method', 'MONVELO',
          'the Monvelo order is placed first');
select pg_temp.act(pg_temp.p(5), pg_temp.t1());
select throws_ok($$ select public.request_monvelo_financing_for_order(gen_random_uuid(), 'b7900000-0000-4000-8000-000000000003') $$,
                 'P0001', 'the order this Monvelo request waits for has not been placed',
                 'another ASA cannot name someone else''s order by its key');
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is(public.request_monvelo_financing_for_order('b7900000-0000-4000-8000-000000000004', 'b7900000-0000-4000-8000-000000000003')
            - 'financing_id' - 'reference',
          '{"status":"OFFERED","principal":48000.00,"approval_required":false}'::jsonb,
          'the dependent request finances the order the key named');
select is(public.request_monvelo_financing_for_order('b7900000-0000-4000-8000-000000000004', 'b7900000-0000-4000-8000-000000000003') ->> 'status',
          'OFFERED', 'a replay of the request returns its first reply');
select is((select b ->> 'exposure' from jsonb_array_elements(public.get_monvelo_checkout(pg_temp.shop(1)) -> 'brands') b
            where b ->> 'brand' = 'Purerigin'), '48000.00', 'the open request counts against the brand''s room');
select pg_temp.reset();
select is((select count(*)::int from public.monvelo_financings f join public.orders o on o.id = f.order_id
            where o.retail_shop_id = pg_temp.shop(1)), 1, 'one financing, however often the request is replayed');

-- ── 7. grants and the domain boundary ───────────────────────────────────
select ok(has_function_privilege('authenticated', 'public.get_trade_catalogue(uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.get_field_order_shops()', 'execute')
          and has_function_privilege('authenticated', 'public.get_monvelo_checkout(uuid, uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.request_monvelo_financing_for_order(uuid, uuid)', 'execute')
          and has_function_privilege('authenticated', 'public.place_trade_order(uuid, uuid, jsonb, uuid, text)', 'execute'),
          'authenticated calls the five');
select ok(not has_function_privilege('anon', 'public.get_trade_catalogue(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.get_field_order_shops()', 'execute')
          and not has_function_privilege('anon', 'public.get_monvelo_checkout(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.request_monvelo_financing_for_order(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.place_trade_order(uuid, uuid, jsonb, uuid, text)', 'execute'),
          'anon calls none of them');
select is((select count(*)::int from pg_proc where proname = 'place_trade_order' and pronamespace = 'public'::regnamespace), 1,
          'one place_trade_order: the four-argument one is gone');
select is((select array_agg(proname::text order by proname) from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname in ('get_trade_catalogue', 'get_field_order_shops', 'place_trade_order')
              and regexp_replace(prosrc, 'monvelo_shop_area_asa', '', 'g') ~ 'monvelo_'),
          null, 'the RTM reads and the order read no Monvelo table; the order''s one exception is monvelo_shop_area_asa (A6 §15)');

select * from finish();
rollback;
