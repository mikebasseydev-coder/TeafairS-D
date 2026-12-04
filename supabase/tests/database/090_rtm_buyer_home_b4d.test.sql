-- Slice B4d (user go-ahead and rulings 2026-12-04): the shop owner's restock
-- home. get_buyer_active_orders, get_buyer_restock, get_monvelo_owner_codes:
-- only the caller's own shops, only the JWT tenant, the live membership,
-- RETAIL_SHOP_OWNER and a POS_AGENT who owns a shop, no buyer or shop
-- contact and never a code, grants, and the domain line (A6 §15).
begin;
create extension if not exists pgtap with schema extensions;

select plan(40);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: 01 ZSM · 02 TM · 03 owner (shops A, B) · 04 owner (shop C)
--     05 POS agent who owns shop D · 06 POS agent with no shop
--     07 DISABLED owner (shop E) · 08 ZSA
-- T2: 13 owner (also 03's shop A sells to SUREACH) · 14 ZSM
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('22000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('52000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.s(c text) returns uuid language sql as $$
  select ('92000000-0000-0000-0000-00000000000' || (ascii(c) - 64)::text)::uuid $$;
create function pg_temp.pt() returns extensions.geometry language sql as $$
  select extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326) $$;

insert into auth.users (id, phone, phone_confirmed_at)
select pg_temp.p(n), '234820000' || lpad(n::text, 4, '0'), now() from generate_series(1, 14) n;

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('32000000-0000-0000-0000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('32000000-0000-0000-0000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('42000000-0000-0000-0000-000000000001', pg_temp.t1(), '32000000-0000-0000-0000-000000000001', 'Ikeja'),
  ('42000000-0000-0000-0000-000000000011', pg_temp.t2(), '32000000-0000-0000-0000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('62000000-0000-0000-0000-000000000001', pg_temp.t1(), '42000000-0000-0000-0000-000000000001', 'Allen');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1),  pg_temp.t1(), pg_temp.p(1),  'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(2),  pg_temp.t1(), pg_temp.p(2),  'TM',  null, '42000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  (pg_temp.tu(3),  pg_temp.t1(), pg_temp.p(3),  'RETAIL_SHOP_OWNER', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(4),  pg_temp.t1(), pg_temp.p(4),  'RETAIL_SHOP_OWNER', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(5),  pg_temp.t1(), pg_temp.p(5),  'POS_AGENT', null, '42000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  (pg_temp.tu(6),  pg_temp.t1(), pg_temp.p(6),  'POS_AGENT', null, '42000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  (pg_temp.tu(7),  pg_temp.t1(), pg_temp.p(7),  'RETAIL_SHOP_OWNER', null, null, null, 'DISABLED', true),
  (pg_temp.tu(14), pg_temp.t2(), pg_temp.p(14), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(13), pg_temp.t2(), pg_temp.p(13), 'RETAIL_SHOP_OWNER', null, null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1) where id = '32000000-0000-0000-0000-000000000001';
update public.zones set zsm_id = pg_temp.p(14) where id = '32000000-0000-0000-0000-000000000011';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(8), pg_temp.t1(), pg_temp.p(8), 'ZSA', '32000000-0000-0000-0000-000000000001', null, pg_temp.tu(1), 'ACTIVE', true);

-- shops: 03 owns A and B, 04 owns C, 05 owns D, 07 owns E; F has no owner
insert into public.retail_shops (id, shop_name, contact_phone, density_category, location, owner_id) values
  (pg_temp.s('A'), 'Secret Shop A', '+2348077710001', 'MARKET_SQUARE', pg_temp.pt(), pg_temp.p(3)),
  (pg_temp.s('B'), 'Secret Shop B', '+2348077710002', 'MARKET_SQUARE', pg_temp.pt(), pg_temp.p(3)),
  (pg_temp.s('C'), 'Secret Shop C', '+2348077710003', 'MARKET_SQUARE', pg_temp.pt(), pg_temp.p(4)),
  (pg_temp.s('D'), 'Secret Shop D', '+2348077710004', 'SUBURBAN',      pg_temp.pt(), pg_temp.p(5)),
  (pg_temp.s('E'), 'Secret Shop E', '+2348077710005', 'SUBURBAN',      pg_temp.pt(), pg_temp.p(7)),
  (pg_temp.s('F'), 'Secret Shop F', '+2348077710006', 'SUBURBAN',      pg_temp.pt(), null);

insert into public.central_products (tenant_id, sku_code, product_name, brand, category, nafdac_number, unit_price, wholesale_price) values
  (pg_temp.t1(), 'TEA-1', 'Tiger tea',   'Tiger', 'Beverages', 'A7-1001', 1200, 1000),
  (pg_temp.t1(), 'TEA-2', 'Lipton tea',  'Lipton', 'Beverages', 'A7-1002', 600, 500),
  (pg_temp.t1(), 'TEA-3', 'Green tea',   'Tiger', 'Beverages', 'A7-1003', 300, 250),
  (pg_temp.t2(), 'OMO-1', 'Omo sachet',  'Omo', 'Laundry', 'A7-2001', 1200, 900);

-- orders, written directly (triggers off). Ages in hours.
create function pg_temp.o(n int) returns uuid language sql as $$ select ('82000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into public.orders (id, tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, territory_id, total_amount, status, created_at, updated_at) values
  -- owner 03 (shops A and B), TEAFAIR: three on their way, one delivered earlier, one later, one cancelled
  (pg_temp.o(1),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 3000, 'PENDING',    now() - interval '1 hour',  now()),
  (pg_temp.o(2),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('B'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 2000, 'PAID',       now() - interval '2 hours', now()),
  (pg_temp.o(3),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 1500, 'IN_TRANSIT', now() - interval '3 hours', now()),
  (pg_temp.o(4),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 1000, 'PENDING',    now() - interval '4 hours', now()),
  (pg_temp.o(5),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 4000, 'DELIVERED',  now() - interval '48 hours', now() - interval '40 hours'),
  (pg_temp.o(6),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('B'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 5000, 'DELIVERED',  now() - interval '30 hours', now() - interval '20 hours'),
  (pg_temp.o(7),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 700,  'CANCELLED',  now() - interval '5 minutes', now()),
  -- owner 04 (shop C)
  (pg_temp.o(8),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('C'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 800,  'PENDING',    now() - interval '1 hour', now()),
  -- POS agent 05 (shop D)
  (pg_temp.o(9),  pg_temp.t1(), 'FIELD_SALES', pg_temp.s('D'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 600,  'PAID',       now() - interval '1 hour', now()),
  -- an unowned shop's order
  (pg_temp.o(10), pg_temp.t1(), 'FIELD_SALES', pg_temp.s('F'), pg_temp.p(8), pg_temp.p(8), '42000000-0000-0000-0000-000000000001', 999,  'PENDING',    now() - interval '1 hour', now()),
  -- shop A ordering from SUREACH: not TEAFAIR's to show, and 03 is no SUREACH member
  (pg_temp.o(11), pg_temp.t2(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(14), pg_temp.p(14), '42000000-0000-0000-0000-000000000011', 9999, 'PENDING', now() - interval '1 hour', now()),
  (pg_temp.o(12), pg_temp.t2(), 'FIELD_SALES', pg_temp.s('A'), pg_temp.p(14), pg_temp.p(14), '42000000-0000-0000-0000-000000000011', 9000, 'DELIVERED', now() - interval '2 hours', now());
insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone) values
  (pg_temp.o(1), pg_temp.t1(), '42000000-0000-0000-0000-000000000001', 'Buyer Secret', '+2348011112222');
insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price) values
  (pg_temp.t1(), pg_temp.o(1), 'TEA-1', 3, 1000),
  (pg_temp.t1(), pg_temp.o(2), 'TEA-2', 4, 500),
  (pg_temp.t1(), pg_temp.o(3), 'TEA-2', 3, 500),
  (pg_temp.t1(), pg_temp.o(4), 'TEA-1', 1, 1000),
  (pg_temp.t1(), pg_temp.o(5), 'TEA-1', 4, 1000),
  (pg_temp.t1(), pg_temp.o(6), 'TEA-2', 10, 500),
  (pg_temp.t1(), pg_temp.o(6), 'TEA-3', 20, 250),
  (pg_temp.t1(), pg_temp.o(7), 'TEA-3', 99, 250),
  (pg_temp.t2(), pg_temp.o(12), 'OMO-1', 10, 900);
insert into public.payments (tenant_id, order_id, teafair_agent_id, amount, payment_status, paystack_reference) values
  (pg_temp.t1(), pg_temp.o(6), pg_temp.p(8), 5000, 'SUCCESS', 'b4d-paid-6'),
  (pg_temp.t1(), pg_temp.o(5), pg_temp.p(8), 4000, 'FAILED',  'b4d-failed-5');

-- Monvelo: TEAFAIR on; two live delivery codes for 03's shops, one used, one
-- expired, a repayment code, and a live code for 04's shop
insert into public.monvelo_tenant_settings (tenant_id, enabled) values (pg_temp.t1(), true)
  on conflict (tenant_id) do update set enabled = true;
create function pg_temp.f(n int) returns uuid language sql as $$ select ('c2000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
insert into public.monvelo_financings (id, tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal, supply_date, approval_required, status)
values
  (pg_temp.f(1), pg_temp.t1(), 'MV-AAAAAAAB', pg_temp.s('A'), pg_temp.o(3), '62000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001', pg_temp.p(8), 1500, current_date, false, 'FUNDED'),
  (pg_temp.f(2), pg_temp.t1(), 'MV-AAAAAAAC', pg_temp.s('B'), pg_temp.o(2), '62000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001', pg_temp.p(8), 2000, current_date, false, 'FUNDED'),
  (pg_temp.f(3), pg_temp.t1(), 'MV-AAAAAAAD', pg_temp.s('C'), pg_temp.o(8), '62000000-0000-0000-0000-000000000001', '42000000-0000-0000-0000-000000000001', pg_temp.p(8), 800,  current_date, false, 'FUNDED');
insert into public.monvelo_owner_challenges (tenant_id, financing_id, repayment_id, purpose, code_hash, expires_at, consumed_at, issued_by) values
  (pg_temp.t1(), pg_temp.f(1), null, 'DELIVERY', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() + interval '20 minutes', null, pg_temp.p(8)),
  (pg_temp.t1(), pg_temp.f(2), null, 'DELIVERY', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() + interval '50 minutes', null, pg_temp.p(8)),
  (pg_temp.t1(), pg_temp.f(2), null, 'DELIVERY', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() + interval '50 minutes', now(), pg_temp.p(8)),
  (pg_temp.t1(), pg_temp.f(1), null, 'DELIVERY', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() - interval '1 minute', null, pg_temp.p(8)),
  (pg_temp.t1(), pg_temp.f(1), gen_random_uuid(), 'REPAYMENT', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() + interval '20 minutes', null, pg_temp.p(8)),
  (pg_temp.t1(), pg_temp.f(3), null, 'DELIVERY', '$2a$10$secrethashsecrethashsecrethashsecrethashsecrethashse', now() + interval '20 minutes', null, pg_temp.p(8));
set local session_replication_role = origin;

create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
grant execute on function pg_temp.p(int), pg_temp.t1(), pg_temp.t2() to authenticated;
create table pg_temp.r (who text primary key, active jsonb, restock jsonb, codes jsonb);
grant all on pg_temp.r to authenticated;
create function pg_temp.read_as(p_who text, n int, p_tenant uuid) returns void language plpgsql as $f$
begin
  perform pg_temp.act_as(pg_temp.p(n), p_tenant);
  insert into pg_temp.r values (p_who, public.get_buyer_active_orders(), public.get_buyer_restock(), public.get_monvelo_owner_codes());
  perform set_config('role', 'postgres', true);
end;
$f$;
grant execute on function pg_temp.read_as(text, int, uuid) to authenticated;

select pg_temp.read_as('o3', 3, pg_temp.t1());
select pg_temp.read_as('o4', 4, pg_temp.t1());
select pg_temp.read_as('pos5', 5, pg_temp.t1());
select pg_temp.read_as('pos6', 6, pg_temp.t1());
select pg_temp.read_as('t2o', 13, pg_temp.t2());
create function pg_temp.a(w text) returns jsonb language sql as $$ select active from pg_temp.r where who = w $$;
create function pg_temp.b(w text) returns jsonb language sql as $$ select restock from pg_temp.r where who = w $$;
create function pg_temp.c(w text) returns jsonb language sql as $$ select codes from pg_temp.r where who = w $$;

-- ── active orders (live) ────────────────────────────────────────────────
select is((pg_temp.a('o3') #>> '{active,count}')::int, 4, 'owner: four orders on their way across both shops');
select is(jsonb_array_length(pg_temp.a('o3') #> '{active,orders}'), 3, 'at most three listed');
select is(pg_temp.a('o3') #>> '{active,orders,0,ref}', upper(left(replace(pg_temp.o(1)::text, '-', ''), 8)), 'newest first, with a short reference');
select is(pg_temp.a('o3') #>> '{active,orders,0,stage}', 'PENDING', 'the stage');
select is(pg_temp.a('o3') #>> '{active,orders,1,total}', '2000.00', 'money is a decimal string');
select is((pg_temp.a('o3') #>> '{active,orders,2,items}')::int, 1, 'line count');
select is((pg_temp.a('o3') ->> 'shops')::int, 2, 'the owner''s shops');
select is((pg_temp.a('o4') #>> '{active,count}')::int, 1, 'another owner sees only their own shop');
select is((pg_temp.a('pos5') #>> '{active,count}')::int, 1, 'a POS agent who owns a shop sees its orders');
select is(pg_temp.a('pos6') -> 'active', '{"count": 0, "orders": []}'::jsonb, 'a POS agent with no shop reads an empty home');
select is((pg_temp.a('pos6') ->> 'shops')::int, 0, 'and no shops');
select is((pg_temp.a('t2o') #>> '{active,count}')::int, 0, 'SUREACH owner without shops: nothing');

-- ── buy again and invoices (cached read) ────────────────────────────────
select is(jsonb_array_length(pg_temp.b('o3') -> 'buy_again'), 3, 'buy again: the three products ordered (cancelled lines left out)');
select is(pg_temp.b('o3') #>> '{buy_again,0,sku}', 'TEA-1', 'the most recently ordered product first');
select is(pg_temp.b('o3') #>> '{buy_again,0,last_qty}', '3', 'its last quantity');
select is(pg_temp.b('o3') #>> '{buy_again,0,price}', '1000.00', 'today''s wholesale price');
select is(pg_temp.b('o3') #>> '{buy_again,2,last_qty}', '20', 'the cancelled order''s 99 is not the last quantity');
select is(jsonb_array_length(pg_temp.b('o3') -> 'invoices'), 2, 'invoices: the delivered orders only');
select is(pg_temp.b('o3') #>> '{invoices,0,total}', '5000.00', 'latest delivered first');
select is(pg_temp.b('o3') #>> '{invoices,0,paid}', 'true', 'paid: a successful payment');
select is(pg_temp.b('o3') #>> '{invoices,1,paid}', 'false', 'a failed payment is not paid');
select is((pg_temp.b('o3') #>> '{invoices,0,items}')::int, 2, 'invoice line count');
select ok(pg_temp.b('o3') ? 'generated_at', 'the cached read carries generated_at');
select is(pg_temp.b('pos6') -> 'buy_again', '[]'::jsonb, 'no shop: nothing to buy again');
select ok(pg_temp.b('o3')::text !~ 'OMO', 'SUREACH products never in a TEAFAIR read');

-- ── Monvelo delivery codes (live, counted) ──────────────────────────────
select is((pg_temp.c('o3') #>> '{delivery_codes,live}')::int, 2, 'two live delivery codes: used, expired and repayment codes left out');
select ok((pg_temp.c('o3') #>> '{delivery_codes,next_expires_at}')::timestamptz < now() + interval '30 minutes', 'the soonest expiry');
select is((pg_temp.c('o4') #>> '{delivery_codes,live}')::int, 1, 'another owner: their own shop''s code only');
select is(pg_temp.c('o3') ->> 'enabled', 'true', 'Monvelo on for TEAFAIR');
select is(pg_temp.c('t2o') -> 'delivery_codes', '{"live": 0, "next_expires_at": null}'::jsonb, 'SUREACH: nothing of TEAFAIR''s');

-- ── NDPA ────────────────────────────────────────────────────────────────
select ok((select string_agg(active::text || restock::text || codes::text, ' ') from pg_temp.r) !~ '(Secret|\+234|2348|\$2a\$|MV-)',
          'no shop name, phone, buyer, code hash or financing reference in any reply');

-- ── who may read ────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(2), pg_temp.t1());
select throws_ok($$select public.get_buyer_active_orders()$$, '42501', null, 'a TM is refused');
select pg_temp.act_as(pg_temp.p(8), pg_temp.t1());
select throws_ok($$select public.get_buyer_restock()$$, '42501', null, 'a ZSA is refused');
select pg_temp.act_as(pg_temp.p(7), pg_temp.t1());
select throws_ok($$select public.get_buyer_active_orders()$$, '42501', null, 'a DISABLED owner is refused (live membership)');
select throws_ok($$select public.get_monvelo_owner_codes()$$, '42501', null, 'and gets no code count');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t2());
select throws_ok($$select public.get_buyer_restock()$$, '42501', null, 'a claim to a tenant one is not in is refused');

-- ── grants and shape ────────────────────────────────────────────────────
reset role;
select ok(has_function_privilege('authenticated', 'public.get_buyer_active_orders()', 'execute')
          and has_function_privilege('authenticated', 'public.get_buyer_restock()', 'execute')
          and has_function_privilege('authenticated', 'public.get_monvelo_owner_codes()', 'execute'), 'the app may call the three');
select ok(not has_function_privilege('anon', 'public.get_buyer_restock()', 'execute')
          and not has_function_privilege('authenticated', 'public.buyer_owned_shops()', 'execute'), 'anon may not; the helper is internal');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=public, pg_temp']) from pg_proc
            where oid in ('public.get_buyer_active_orders()'::regprocedure, 'public.get_buyer_restock()'::regprocedure,
                          'public.get_monvelo_owner_codes()'::regprocedure)),
          'SECURITY DEFINER with a pinned search_path');
select ok((select bool_and(prosrc !~ '(^|[^a-z_])monvelo_[a-z]') from pg_proc
            where oid in ('public.get_buyer_active_orders()'::regprocedure, 'public.get_buyer_restock()'::regprocedure)),
          'the RTM reads touch no Monvelo table (A6 §15)');

select * from finish();
rollback;
