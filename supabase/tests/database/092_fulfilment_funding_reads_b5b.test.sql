-- Spec B slice B5b: get_fulfilment_queue() and get_monvelo_agent_claims().
-- Scope (dispatch and delivery per A5's helpers, the JWT tenant only, the
-- agent's own members only), roles, no contact in either reply, grants and
-- definer settings. Fixtures go in directly with triggers off.
begin;
create extension if not exists pgtap with schema extensions;

select plan(30);

create function pg_temp.act(p_uid uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated',
                              'app_metadata', jsonb_build_object('active_tenant_id', p_tenant))::text, true);
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset() to authenticated;

-- ── fixtures ────────────────────────────────────────────────────────────
-- TEAFAIR: ZSM (1), Ikeja TM (2), LM (3) managing warehouse W (Ikeja),
-- Epe TM (4), DSA (5), Epe DSM (7). SUREACH: ZSM (6).
-- An agent member (8) and a stranger member of another agent (9). A CSM (10), the LM's manager.
set local session_replication_role = replica;
insert into auth.users (id, email)
select ('b5b00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'b5b-' || n || '@rtm.local' from generate_series(1, 10) n;
insert into public.profiles (id, full_name, email)
select ('b5b00000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, 'Person ' || n, 'b5b-' || n || '@rtm.local'
  from generate_series(1, 10) n
on conflict (id) do nothing;
insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('b5b10000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'Ogun', 'OG');
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('b5b10000-0000-4000-8000-000000000002', '5eac0000-0000-4000-8000-000000000001', 'Ogun', 'OG',
   'b5b00000-0000-4000-8000-000000000006');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b5b20000-0000-4000-8000-000000000003', '5eac0000-0000-4000-8000-000000000001', 'b5b10000-0000-4000-8000-000000000002', 'Sureach B5b'),
  ('b5b20000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'b5b10000-0000-4000-8000-000000000001', 'Ikeja B5b'),
  ('b5b20000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'b5b10000-0000-4000-8000-000000000001', 'Epe B5b');
insert into public.tenant_users (id, tenant_id, profile_id, role, status, is_primary) values
  ('b5b70000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000010',
   'CLIENT_SERVICE_MANAGER', 'ACTIVE', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  ('b5b80000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000001', 'ZSM', null, 'ACTIVE', true, null),
  ('b5b80000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000002', 'TM', 'b5b20000-0000-4000-8000-000000000001', 'ACTIVE', true, null),
  ('b5b80000-0000-4000-8000-000000000003', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000003', 'LOGISTICS_MANAGER', null, 'ACTIVE', true, 'b5b70000-0000-4000-8000-000000000001'),
  ('b5b80000-0000-4000-8000-000000000004', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000004', 'TM', 'b5b20000-0000-4000-8000-000000000002', 'ACTIVE', true, null),
  ('b5b80000-0000-4000-8000-000000000005', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000005', 'DSA', 'b5b20000-0000-4000-8000-000000000001', 'ACTIVE', true, 'b5b80000-0000-4000-8000-000000000002'),
  ('b5b80000-0000-4000-8000-000000000006', '5eac0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000006', 'ZSM', null, 'ACTIVE', true, null),
  ('b5b80000-0000-4000-8000-000000000007', '7eaf0000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000007', 'DSM', 'b5b20000-0000-4000-8000-000000000002', 'ACTIVE', true, 'b5b80000-0000-4000-8000-000000000004');
insert into public.warehouses (id, tenant_id, name, kind, territory_id, manager_id) values
  ('b5b30000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'B5B-IKEJA', 'REGIONAL',
   'b5b20000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000003');
-- P: paid in Ikeja (to dispatch); T: in transit in Ikeja; S: paid in SUREACH
insert into public.orders (id, tenant_id, channel, teafair_agent_id, total_amount, status, payment_route, public_reference,
                           territory_id, fulfilment_warehouse_id, created_at, delivery_lga_id, policy_version_tag, policy_accepted_at) values
  ('b5b40000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'ONLINE',
   'b5b00000-0000-4000-8000-000000000005', 7500, 'PAID', 'PAYSTACK_WEB', 'TF-B5B00P', 'b5b20000-0000-4000-8000-000000000001',
   'b5b30000-0000-4000-8000-000000000001', now() - interval '2 hours', md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now()),
  ('b5b40000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'ONLINE',
   'b5b00000-0000-4000-8000-000000000005', 9000, 'IN_TRANSIT', 'PAYSTACK_WEB', 'TF-B5B00T', 'b5b20000-0000-4000-8000-000000000001',
   'b5b30000-0000-4000-8000-000000000001', now() - interval '3 hours', md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now()),
  ('b5b40000-0000-4000-8000-000000000003', '5eac0000-0000-4000-8000-000000000001', 'ONLINE',
   'b5b00000-0000-4000-8000-000000000006', 4000, 'PAID', 'PAYSTACK_WEB', 'TF-B5B00S', 'b5b20000-0000-4000-8000-000000000003', gen_random_uuid(), now(),
   md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now());
insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price) values
  ('7eaf0000-0000-4000-8000-000000000001', 'b5b40000-0000-4000-8000-000000000001', 'PURERIGIN-COCONUT-OIL-200ML', 1, 5000),
  ('7eaf0000-0000-4000-8000-000000000001', 'b5b40000-0000-4000-8000-000000000001', 'PURERIGIN-COCONUT-OIL-100ML', 1, 2500);
insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone)
values ('b5b40000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001',
        'b5b20000-0000-4000-8000-000000000001', 'Secret Buyer', '+2348099990001');
insert into public.order_fulfilments (order_id, tenant_id, dispatched_by, tracking_reference, delivery_pin_hash,
                                      pin_sent_at, pin_failed_attempts, pin_locked_until)
values ('b5b40000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001',
        'b5b00000-0000-4000-8000-000000000003', 'GIG-1', extensions.crypt('4821', extensions.gen_salt('bf')),
        now() - interval '2 hours', 0, now() + interval '20 minutes');

-- two agents; member 8 of A1, member 9 of A2
insert into public.monvelo_agents (id, business_name, pos_network, network_agent_id, contact_phone, location, address_text,
  settlement_account_number, settlement_account_last4, settlement_bank_code, settlement_account_name, network_kyc_reference,
  recruited_by, status)
select ('b5b50000-0000-4000-8000-00000000000' || n)::uuid, 'Agent ' || n, 'OPAY', 'OP-B5B-' || n, '+23480311199' || n,
       extensions.st_setsrid(extensions.st_makepoint(3.35, 6.60), 4326)::extensions.geography, 'a',
       '01234500' || n || '1', '00' || n || '1', '058', 'ADE, BISI O.', 'KB5B' || n,
       'b5b00000-0000-4000-8000-000000000005', 'ACTIVE'
  from generate_series(1, 2) n;
insert into public.monvelo_agent_members (agent_id, profile_id, status) values
  ('b5b50000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000008', 'ACTIVE'),
  ('b5b50000-0000-4000-8000-000000000002', 'b5b00000-0000-4000-8000-000000000009', 'ACTIVE');
-- a trade order (PENDING) and its financing, claimed by A1; another claimed by A2
insert into public.orders (id, tenant_id, channel, teafair_agent_id, total_amount, status, created_at)
values ('b5b40000-0000-4000-8000-000000000009', '7eaf0000-0000-4000-8000-000000000001', 'FIELD_SALES',
        'b5b00000-0000-4000-8000-000000000005', 48000, 'PENDING', now()),
       ('b5b40000-0000-4000-8000-000000000008', '7eaf0000-0000-4000-8000-000000000001', 'FIELD_SALES',
        'b5b00000-0000-4000-8000-000000000005', 12000, 'PENDING', now());
insert into public.monvelo_financings (id, tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal,
  supply_date, status, approval_required, claimed_by_agent_id, claimed_by, claim_expires_at, pledge_id) values
  ('b5b60000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001', 'MV-BBBBBBB2', gen_random_uuid(),
   'b5b40000-0000-4000-8000-000000000009', gen_random_uuid(), 'b5b20000-0000-4000-8000-000000000001',
   'b5b00000-0000-4000-8000-000000000005', 48000, current_date + 1, 'CLAIMED', false,
   'b5b50000-0000-4000-8000-000000000001', 'b5b00000-0000-4000-8000-000000000008', now() + interval '10 minutes', gen_random_uuid()),
  ('b5b60000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001', 'MV-BBBBBBB3', gen_random_uuid(),
   'b5b40000-0000-4000-8000-000000000008', gen_random_uuid(), 'b5b20000-0000-4000-8000-000000000001',
   'b5b00000-0000-4000-8000-000000000005', 12000, current_date + 1, 'CLAIMED', false,
   'b5b50000-0000-4000-8000-000000000002', 'b5b00000-0000-4000-8000-000000000009', now() + interval '30 seconds', gen_random_uuid());
set local session_replication_role = origin;

-- ── get_fulfilment_queue ───────────────────────────────────────────────
select pg_temp.act('b5b00000-0000-4000-8000-000000000003', '7eaf0000-0000-4000-8000-000000000001');
create temp table lm as select public.get_fulfilment_queue() as r;
select pg_temp.reset();
create temp table lm_p as select e from lm, jsonb_array_elements(r -> 'to_dispatch') e where e ->> 'public_reference' = 'TF-B5B00P';
select is((select count(*)::int from lm_p), 1, 'the LM sees the paid order of the warehouse they manage');
select ok((select e ? 'order_id' and e ? 'placed_at' from lm_p), 'with its id and when it was placed');
select is((select (e ->> 'line_count')::int from lm_p), 2, 'with its line count');
select is((select (e ->> 'total_amount')::numeric from lm_p), 7500::numeric, 'and its total');
select is((select (r ->> 'can_dispatch')::boolean from lm), true, 'the LM may dispatch');
create temp table lm_t as select e from lm, jsonb_array_elements(r -> 'out_for_delivery') e where e ->> 'public_reference' = 'TF-B5B00T';
select is((select e ->> 'delivered_via' from lm_t), 'COURIER', 'the LM delivers as COURIER');
select is((select (e ->> 'code_sent')::boolean from lm_t), true, 'the buyer has a code');
select ok((select e ->> 'locked_until' from lm_t) is not null, 'a live lock is shown');
select is((select (e ->> 'has_tracking')::boolean from lm_t), true, 'tracking is a yes or no, not the text');
select ok((select r::text from lm) !~ '(Secret Buyer|\+234|4821|GIG-1|\$2[aby]\$)',
          'no buyer name or phone, no code or hash, no tracking text');
select ok((select r::text from lm) !~ 'TF-B5B00S', 'never a SUREACH order');

select pg_temp.act('b5b00000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001');
create temp table tm as select public.get_fulfilment_queue() as r;
select pg_temp.reset();
select is((select jsonb_array_length(r -> 'to_dispatch') from tm), 0, 'the Ikeja TM dispatches nothing');
select is((select e ->> 'delivered_via' from tm, jsonb_array_elements(r -> 'out_for_delivery') e where e ->> 'public_reference' = 'TF-B5B00T'),
          'FIELD_STAFF', 'the Ikeja TM delivers as field staff');
select is((select (r ->> 'can_dispatch')::boolean from tm), false, 'and may not dispatch');

select pg_temp.act('b5b00000-0000-4000-8000-000000000004', '7eaf0000-0000-4000-8000-000000000001');
create temp table epe as select public.get_fulfilment_queue() as r;
select pg_temp.reset();
select ok((select r::text from epe) !~ 'TF-B5B00T', 'the Epe TM sees no Ikeja delivery');

select pg_temp.act('b5b00000-0000-4000-8000-000000000001', '7eaf0000-0000-4000-8000-000000000001');
create temp table zsm as select public.get_fulfilment_queue() as r;
select pg_temp.reset();
select ok((select r -> 'to_dispatch' @> '[{"public_reference": "TF-B5B00P"}]' from zsm), 'the ZSM dispatches any paid web order');

select pg_temp.act('b5b00000-0000-4000-8000-000000000006', '5eac0000-0000-4000-8000-000000000001');
create temp table sur as select public.get_fulfilment_queue() as r;
select pg_temp.reset();
select ok((select r::text from sur) !~ 'TF-B5B00(P|T)', 'the SUREACH ZSM never sees a TEAFAIR order');
select ok((select r -> 'to_dispatch' @> '[{"public_reference": "TF-B5B00S"}]' from sur), 'and sees their own');

select pg_temp.act('b5b00000-0000-4000-8000-000000000005', '7eaf0000-0000-4000-8000-000000000001');
select throws_ok('select public.get_fulfilment_queue()', '42501', null, 'a DSA has no Deliveries tab (42501)');
select pg_temp.reset();
select pg_temp.act('b5b00000-0000-4000-8000-000000000006', '7eaf0000-0000-4000-8000-000000000001');
select throws_ok('select public.get_fulfilment_queue()', '42501', null, 'a claim naming a tenant one is not in is 42501');
select pg_temp.reset();

-- ── get_monvelo_agent_claims ───────────────────────────────────────────
select pg_temp.act('b5b00000-0000-4000-8000-000000000008', null);
create temp table m8 as select public.get_monvelo_agent_claims() as r;
select pg_temp.reset();
select is((select jsonb_array_length(r -> 'claims') from m8), 1, 'a member sees only their agent''s claim');
select is((select r -> 'claims' -> 0 ->> 'reference' from m8), 'MV-BBBBBBB2', 'by its reference');
select is((select (r -> 'claims' -> 0 ->> 'fundable')::boolean from m8), true, 'fundable: open order, over a minute left');
select is((select r -> 'claims' -> 0 ->> 'brand' from m8), (select name from public.tenants where id = '7eaf0000-0000-4000-8000-000000000001'),
          'the brand is named');
select ok((select r::text from m8) !~ '(shop_id|owner|phone|\+234|account)', 'no shop, owner, phone or account');

select pg_temp.act('b5b00000-0000-4000-8000-000000000009', null);
create temp table m9 as select public.get_monvelo_agent_claims() as r;
select pg_temp.reset();
select is((select (r -> 'claims' -> 0 ->> 'fundable')::boolean from m9), false, 'a claim ending in under a minute is not fundable');

select pg_temp.act('b5b00000-0000-4000-8000-000000000002', '7eaf0000-0000-4000-8000-000000000001');
select throws_ok('select public.get_monvelo_agent_claims()', '42501', null, 'tenant staff are no lenders (42501)');
select pg_temp.reset();

-- ── grants and settings ────────────────────────────────────────────────
select ok(has_function_privilege('authenticated', 'public.get_fulfilment_queue()', 'execute')
          and not has_function_privilege('anon', 'public.get_fulfilment_queue()', 'execute'),
          'get_fulfilment_queue: authenticated only');
select ok(has_function_privilege('authenticated', 'public.get_monvelo_agent_claims()', 'execute')
          and not has_function_privilege('anon', 'public.get_monvelo_agent_claims()', 'execute'),
          'get_monvelo_agent_claims: authenticated only');
select ok((select bool_and(p.prosecdef and p.provolatile = 's' and p.proconfig @> array['search_path=public, pg_temp'])
             from pg_proc p where p.proname in ('get_fulfilment_queue', 'get_monvelo_agent_claims')
              and p.pronamespace = 'public'::regnamespace),
          'both are STABLE SECURITY DEFINER with the pinned search_path');

select * from finish();
rollback;
