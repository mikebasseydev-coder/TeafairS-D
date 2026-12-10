-- Owner ordering and Monvelo onboarding on demand (user rulings 2026-12-08;
-- migration 20261211120000). A shop owner orders for their own shop only; the
-- order's accountable agent is the ASA of the shop's Monvelo area, else the
-- territory's ACTIVE TM, else refused; placed_by records who placed it. The
-- checkout read reports onboarding instead of "not enrolled"; the owner's own
-- consent (MV-SHARE-2026-10) enrols the shop; the owner raises their own
-- request; the funding payment names the order's accountable agent.
begin;
create extension if not exists pgtap with schema extensions;

select plan(40);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR. Zone Osun:
--   territory A: area Ola (ASA 04), TM 03, regional warehouse
--   territory B: areas Xenon and Yaba (no ASA), TM 08, regional warehouse
--   territory C: no area, no TM, regional warehouse
-- owners: 07 owns S1 (A, enrolled in Ola) · 09 owns S2 (B, not enrolled) ·
--         10 owns S3 (C) · 11 owns nothing. S4 (A) has no owner.
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('b9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('b9100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.terr(c text) returns uuid language sql as $$
  select ('b9300000-0000-4000-8000-00000000000' || case c when 'A' then '1' when 'B' then '2' else '3' end)::uuid $$;
create function pg_temp.area(c text) returns uuid language sql as $$
  select ('b9400000-0000-4000-8000-00000000000' || case c when 'Ola' then '1' when 'Xenon' then '2' else '3' end)::uuid $$;
create function pg_temp.shop(n int) returns uuid language sql as $$ select ('b9500000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.key(n int) returns uuid language sql as $$ select ('b9900000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act(p_uid uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           jsonb_build_object('sub', p_uid, 'role', 'authenticated',
                              'app_metadata', jsonb_build_object('active_tenant_id', '7eaf0000-0000-4000-8000-000000000001'))::text, true);
$$;
create function pg_temp.reset() returns void language sql as $$
  select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true);
$$;
grant execute on function pg_temp.act(uuid), pg_temp.reset(), pg_temp.p(int), pg_temp.t1(), pg_temp.terr(text),
  pg_temp.area(text), pg_temp.shop(int), pg_temp.key(int) to authenticated;

insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at)
select pg_temp.p(n), '234810095' || lpad(n::text, 4, '0'), now(), 'b9-' || n || '@rtm.local', now()
  from generate_series(1, 11) n;

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('b9200000-0000-4000-8000-000000000001', pg_temp.t1(), 'Osun', 'OS');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  (pg_temp.terr('A'), pg_temp.t1(), 'b9200000-0000-4000-8000-000000000001', 'Osogbo'),
  (pg_temp.terr('B'), pg_temp.t1(), 'b9200000-0000-4000-8000-000000000001', 'Ilesa'),
  (pg_temp.terr('C'), pg_temp.t1(), 'b9200000-0000-4000-8000-000000000001', 'Ede');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  (pg_temp.area('Ola'), pg_temp.t1(), pg_temp.terr('A'), 'Ola'),
  (pg_temp.area('Xenon'), pg_temp.t1(), pg_temp.terr('B'), 'Xenon'),
  (pg_temp.area('Yaba'), pg_temp.t1(), pg_temp.terr('B'), 'Yaba');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1), pg_temp.t1(), pg_temp.p(1), 'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(3), pg_temp.t1(), pg_temp.p(3), 'TM', null, pg_temp.terr('A'), null, null, 'ACTIVE', true),
  (pg_temp.tu(8), pg_temp.t1(), pg_temp.p(8), 'TM', null, pg_temp.terr('B'), null, null, 'ACTIVE', true),
  (pg_temp.tu(7), pg_temp.t1(), pg_temp.p(7), 'RETAIL_SHOP_OWNER', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(9), pg_temp.t1(), pg_temp.p(9), 'RETAIL_SHOP_OWNER', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(10), pg_temp.t1(), pg_temp.p(10), 'RETAIL_SHOP_OWNER', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(11), pg_temp.t1(), pg_temp.p(11), 'RETAIL_SHOP_OWNER', null, null, null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1) where id = 'b9200000-0000-4000-8000-000000000001';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(4), pg_temp.t1(), pg_temp.p(4), 'ASA', null, pg_temp.terr('A'), pg_temp.area('Ola'), pg_temp.tu(3), 'ACTIVE', true);

insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, location, address_text) values
  (pg_temp.shop(1), 'Ola Stores', '+2348099951001', pg_temp.p(7), 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(4.55, 7.77), 4326), '1 Ola Road'),
  (pg_temp.shop(2), 'Ilesa Mart', '+2348099951002', pg_temp.p(9), 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(4.72, 7.62), 4326), '2 Ilesa Road'),
  (pg_temp.shop(3), 'Ede Corner', '+2348099951003', pg_temp.p(10), 'SUBURBAN', extensions.st_setsrid(extensions.st_makepoint(4.43, 7.73), 4326), '3 Ede Road'),
  (pg_temp.shop(4), 'Osogbo Kiosk', '+2348099951004', null, 'SUBURBAN', extensions.st_setsrid(extensions.st_makepoint(4.56, 7.78), 4326), '4 Osogbo Close');
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by) values
  (pg_temp.t1(), pg_temp.shop(1), pg_temp.terr('A'), pg_temp.p(1)),
  (pg_temp.t1(), pg_temp.shop(2), pg_temp.terr('B'), pg_temp.p(1)),
  (pg_temp.t1(), pg_temp.shop(3), pg_temp.terr('C'), pg_temp.p(1)),
  (pg_temp.t1(), pg_temp.shop(4), pg_temp.terr('A'), pg_temp.p(1));

insert into public.warehouses (id, tenant_id, name, kind, territory_id) values
  ('b9600000-0000-4000-8000-000000000001', pg_temp.t1(), 'OSOGBO REGIONAL', 'REGIONAL', pg_temp.terr('A')),
  ('b9600000-0000-4000-8000-000000000002', pg_temp.t1(), 'ILESA REGIONAL', 'REGIONAL', pg_temp.terr('B')),
  ('b9600000-0000-4000-8000-000000000003', pg_temp.t1(), 'EDE REGIONAL', 'REGIONAL', pg_temp.terr('C'));
insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at)
select pg_temp.t1(), ('b9600000-0000-4000-8000-00000000000' || n)::uuid, 'PURERIGIN-COCONUT-OIL-200ML', 'B9-' || n, 240, now() + interval '1 year'
  from generate_series(1, 3) n;

insert into public.operational_states (state_code, app_enabled) values ('OS', true)
on conflict (state_code) do update set app_enabled = true;
set local session_replication_role = replica;
insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
values (pg_temp.t1(), 'OS', true, false, gen_random_uuid())
on conflict (tenant_id, state_code) do update set app_enabled = true;
set local session_replication_role = origin;

insert into public.monvelo_tenant_settings (tenant_id, enabled, opening_limit, approval_cap, default_cure_days)
values (pg_temp.t1(), true, 200000, 0, 7)
on conflict (tenant_id) do update set enabled = true, opening_limit = 200000;
update public.monvelo_platform_settings set order_cutoff_local = '23:59:59';
insert into public.monvelo_brand_terms (tenant_id, brand, rebate_bps, valid_from, status, proposed_by, approved_by, approved_at)
select pg_temp.t1(), 'Purerigin', 300, public.monvelo_today() - 1, 'APPROVED', pg_temp.p(1), pg_temp.p(1), now()
 where (public.monvelo_terms_at(pg_temp.t1(), 'Purerigin', public.monvelo_today())).id is null;
insert into public.monvelo_supply_days (tenant_id, area_id, day_of_week, active, set_by)
select pg_temp.t1(), a, d, true, pg_temp.p(1)
  from unnest(array[pg_temp.area('Ola'), pg_temp.area('Xenon'), pg_temp.area('Yaba')]) a, generate_series(1, 7) d;
insert into public.monvelo_consent_challenges (id, tenant_id, shop_id, area_id, code_hash, expires_at, consumed_at, issued_by)
values ('b9700000-0000-4000-8000-000000000001', pg_temp.t1(), pg_temp.shop(1), pg_temp.area('Ola'), 'x', now(), now(), pg_temp.p(4));
insert into public.monvelo_shop_enrolments (tenant_id, shop_id, area_id, recruited_by, consent_at, consent_version, consent_challenge_id)
values (pg_temp.t1(), pg_temp.shop(1), pg_temp.area('Ola'), pg_temp.p(4), now(), 'MV-SHARE-2026-10', 'b9700000-0000-4000-8000-000000000001');

create temp table placed (n int primary key, reply jsonb) on commit drop;
grant all on placed to authenticated;

-- ── 1. the owner's shops and catalogue ──────────────────────────────────
select pg_temp.act(pg_temp.p(7));
select is((select jsonb_agg(x ->> 'id') from jsonb_array_elements(public.get_field_order_shops()) x),
          jsonb_build_array(pg_temp.shop(1)), 'an owner''s order shops are their own, and only those');
select ok(public.get_field_order_shops()::text !~ '(phone|owner|\+234)', 'no phone and no owner in the shop list');
select is((public.get_trade_catalogue() ->> 'can_order')::boolean, true, 'an owner with a covered shop orders');
select pg_temp.act(pg_temp.p(11));
select is(public.get_field_order_shops(), '[]'::jsonb, 'an owner with no shop lists none');
select is((public.get_trade_catalogue() ->> 'can_order')::boolean, false, 'an owner with no covered shop cannot order');

-- ── 2. place_trade_order as an owner ────────────────────────────────────
select pg_temp.act(pg_temp.p(7));
select throws_ok($$ select public.place_trade_order(pg_temp.key(1), pg_temp.shop(4), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'CASH_ON_DELIVERY') $$,
                 '42501', 'you order for your own shop', 'an owner cannot order for a shop they do not own');
select throws_ok($$ select public.place_trade_order(pg_temp.key(2), pg_temp.shop(1), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', pg_temp.terr('B'), 'CASH_ON_DELIVERY') $$,
                 '42501', 'your shop orders in its own territory', 'an owner cannot name another territory');
insert into placed values (3, public.place_trade_order(pg_temp.key(3), pg_temp.shop(1), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'TRANSFER_ON_DELIVERY'));
select pg_temp.reset();
select is((select jsonb_build_object('agent', o.agent_id, 'teafair', o.teafair_agent_id, 'placed', o.placed_by, 'terr', o.territory_id, 'settle', o.settlement_method)
             from public.orders o, placed p where p.n = 3 and o.id = (p.reply ->> 'order_id')::uuid),
          jsonb_build_object('agent', pg_temp.p(4), 'teafair', pg_temp.p(4), 'placed', pg_temp.p(7), 'terr', pg_temp.terr('A'), 'settle', 'TRANSFER_ON_DELIVERY'),
          'an enrolled shop''s order: the area''s ASA is accountable, the owner placed it');

select pg_temp.act(pg_temp.p(9));
insert into placed values (4, public.place_trade_order(pg_temp.key(4), pg_temp.shop(2), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'MONVELO'));
select pg_temp.reset();
select is((select jsonb_build_object('teafair', o.teafair_agent_id, 'placed', o.placed_by)
             from public.orders o, placed p where p.n = 4 and o.id = (p.reply ->> 'order_id')::uuid),
          jsonb_build_object('teafair', pg_temp.p(8), 'placed', pg_temp.p(9)),
          'with no Monvelo area the territory''s TM is accountable');

select pg_temp.act(pg_temp.p(10));
select throws_ok($$ select public.place_trade_order(pg_temp.key(5), pg_temp.shop(3), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'CASH_ON_DELIVERY') $$,
                 'P0001', 'no Teafair field agent covers your shop yet; ask Teafair to assign one',
                 'with neither an ASA nor a TM the order is refused');

select pg_temp.act(pg_temp.p(4));
insert into placed values (6, public.place_trade_order(pg_temp.key(6), pg_temp.shop(1), '[{"sku_code":"PURERIGIN-COCONUT-OIL-200ML","qty":12}]', null, 'MONVELO'));
select pg_temp.reset();
select is((select jsonb_build_object('teafair', o.teafair_agent_id, 'placed', o.placed_by)
             from public.orders o, placed p where p.n = 6 and o.id = (p.reply ->> 'order_id')::uuid),
          jsonb_build_object('teafair', pg_temp.p(4), 'placed', pg_temp.p(4)),
          'a field agent''s order: they placed it and are accountable, as before');

-- ── 3. the checkout read: onboarding on demand ──────────────────────────
select pg_temp.act(pg_temp.p(9));
create temp table c1 on commit drop as select public.get_monvelo_checkout(pg_temp.shop(2)) as c;
select is((select c - 'supply_date' - 'cutoff_at' from c1),
          jsonb_build_object('available', false, 'reason', 'choose the shop''s Monvelo area', 'brands', '[]'::jsonb, 'enrolled', false,
            'onboarding', jsonb_build_object('mode', 'OWNER_CONSENT', 'consent_version', 'MV-SHARE-2026-10', 'area_id', null,
              'areas', jsonb_build_array(jsonb_build_object('id', pg_temp.area('Xenon'), 'name', 'Xenon'),
                                         jsonb_build_object('id', pg_temp.area('Yaba'), 'name', 'Yaba')))),
          'an unenrolled shop is not refused: the owner is asked to consent, in one of the territory''s areas');
select ok((select c::text !~ 'not enrolled' from c1), 'the old "not enrolled" blocker is gone');
create temp table c2 on commit drop as select public.get_monvelo_checkout(pg_temp.shop(2), pg_temp.area('Xenon')) as c;
select is((select jsonb_build_object('available', c -> 'available', 'area', c -> 'onboarding' -> 'area_id') from c2),
          jsonb_build_object('available', true, 'area', pg_temp.area('Xenon')),
          'with the area chosen, every other gate passes');
select is((select b ->> 'remaining' from c2, jsonb_array_elements(c -> 'brands') b where b ->> 'brand' = 'Purerigin'),
          '200000.00', 'and the brand room is the opening limit');
select throws_ok($$ select public.get_monvelo_checkout(pg_temp.shop(1)) $$, 'P0001', 'shop not found',
                 'an owner reads checkout for their own shop only');
select pg_temp.act(pg_temp.p(4));
create temp table c3 on commit drop as select public.get_monvelo_checkout(pg_temp.shop(4)) as c;
select is((select jsonb_build_object('reason', c -> 'reason', 'mode', c -> 'onboarding' -> 'mode', 'area', c -> 'onboarding' -> 'area_id') from c3),
          jsonb_build_object('reason', 'the shop has no owner account, so it cannot use Monvelo', 'mode', null, 'area', null),
          'a shop with no owner cannot be onboarded, so no consent step is offered (2026-12-09)');
select pg_temp.reset();
update public.retail_shops set owner_id = pg_temp.p(10) where id = pg_temp.shop(4);
select pg_temp.act(pg_temp.p(4));
create temp table c4 on commit drop as select public.get_monvelo_checkout(pg_temp.shop(4)) as c;
select pg_temp.reset();
update public.retail_shops set owner_id = null where id = pg_temp.shop(4);
select pg_temp.act(pg_temp.p(4));
select is((select jsonb_build_object('mode', c -> 'onboarding' -> 'mode', 'area', c -> 'onboarding' -> 'area_id') from c4),
          jsonb_build_object('mode', 'OWNER_CODE', 'area', pg_temp.area('Ola')),
          'a field agent onboards an owned shop with the owner''s code, in the agent''s own area');
select ok((select c::text !~ '(phone|\+234|@)' from c3), 'no phone or email in the checkout read');

-- ── 3b. past the day's cutoff (Redmi, 2026-12-10) ───────────────────────
-- The consent step is still offered, with the cutoff beside it; a shop that
-- has already consented gets no step, only the cutoff (that is what the Redmi
-- showed for a shop its owner had enrolled earlier the same evening).
select pg_temp.reset();
update public.monvelo_platform_settings set order_cutoff_local = '00:00:00';
select pg_temp.act(pg_temp.p(9));
select is((select jsonb_build_object('mode', c -> 'onboarding' -> 'mode', 'cutoff', c ->> 'reason' ~ 'cutoff has passed', 'available', c -> 'available')
             from (select public.get_monvelo_checkout(pg_temp.shop(2), pg_temp.area('Xenon')) as c) x),
          jsonb_build_object('mode', 'OWNER_CONSENT', 'cutoff', true, 'available', false),
          'after the cutoff an unenrolled shop still gets the consent step, the cutoff beside it');
select pg_temp.act(pg_temp.p(7));
select is((select jsonb_build_object('onboarding', c -> 'onboarding', 'enrolled', c -> 'enrolled', 'cutoff', c ->> 'reason' ~ 'cutoff has passed')
             from (select public.get_monvelo_checkout(pg_temp.shop(1)) as c) x),
          jsonb_build_object('onboarding', null, 'enrolled', true, 'cutoff', true),
          'after the cutoff an enrolled shop gets no consent step: its consent is on file, only the cutoff stops it');
select pg_temp.reset();
update public.monvelo_platform_settings set order_cutoff_local = '23:59:59';

-- ── 4. the owner's own consent ──────────────────────────────────────────
select pg_temp.act(pg_temp.p(9));
select throws_ok($$ select public.consent_monvelo_for_my_shop(pg_temp.key(10), pg_temp.shop(2), pg_temp.area('Xenon'), 'MV-SHARE-2025-01') $$,
                 'P0001', 'the consent wording has changed; read it again', 'consent names the current wording');
select throws_ok($$ select public.consent_monvelo_for_my_shop(pg_temp.key(11), pg_temp.shop(2), pg_temp.area('Ola'), 'MV-SHARE-2026-10') $$,
                 'P0001', 'that area is not in your shop''s territory', 'the area is in the shop''s territory');
select throws_ok($$ select public.consent_monvelo_for_my_shop(pg_temp.key(12), pg_temp.shop(1), pg_temp.area('Ola'), 'MV-SHARE-2026-10') $$,
                 'P0001', 'shop not found', 'an owner consents for their own shop only');
select is(public.consent_monvelo_for_my_shop(pg_temp.key(13), pg_temp.shop(2), pg_temp.area('Xenon'), 'MV-SHARE-2026-10') - 'shop_code',
          '{"enrolled": true, "status": "ACTIVE"}'::jsonb, 'the owner''s tick enrols the shop');
select is(public.consent_monvelo_for_my_shop(pg_temp.key(13), pg_temp.shop(2), pg_temp.area('Xenon'), 'MV-SHARE-2026-10') - 'shop_code',
          '{"enrolled": true, "status": "ACTIVE"}'::jsonb, 'a replay answers the same');
select pg_temp.reset();
select is((select jsonb_build_object('status', e.status, 'area', e.area_id, 'by', e.recruited_by, 'version', e.consent_version,
                                     'code', ch.code_hash, 'consumed', ch.consumed_at is not null)
             from public.monvelo_shop_enrolments e
             join public.monvelo_consent_challenges ch on ch.id = e.consent_challenge_id
            where e.tenant_id = pg_temp.t1() and e.shop_id = pg_temp.shop(2)),
          jsonb_build_object('status', 'ACTIVE', 'area', pg_temp.area('Xenon'), 'by', pg_temp.p(9), 'version', 'MV-SHARE-2026-10',
                             'code', 'IN-APP-OWNER-CONSENT', 'consumed', true),
          'the enrolment records the owner''s own consent, versioned, with a consumed challenge no code matches');
select is((select count(*)::int from public.audit_logs a
            where a.operation = 'consent_monvelo_for_my_shop' and a.entity_id = pg_temp.shop(2)::text), 1,
          'audited once');
select pg_temp.act(pg_temp.p(9));
select is((public.get_monvelo_checkout(pg_temp.shop(2)) -> 'onboarding'), 'null'::jsonb, 'once consented, no onboarding is asked');
select pg_temp.act(pg_temp.p(4));
select throws_ok($$ select public.consent_monvelo_for_my_shop(pg_temp.key(14), pg_temp.shop(1), pg_temp.area('Ola'), 'MV-SHARE-2026-10') $$,
                 '42501', null, 'a field agent cannot tick the owner''s consent');

-- ── 5. the owner raises their own request ───────────────────────────────
select pg_temp.act(pg_temp.p(9));
select ok((public.request_monvelo_financing_for_order(pg_temp.key(20), pg_temp.key(4)) ->> 'status') in ('OFFERED', 'AWAITING_APPROVAL'),
          'the owner requests Monvelo for their own order');
select pg_temp.reset();
select is((select f.raised_by from public.monvelo_financings f, placed p
            where p.n = 4 and f.order_id = (p.reply ->> 'order_id')::uuid),
          pg_temp.p(9), 'the owner is the raiser');
select pg_temp.act(pg_temp.p(7));
select throws_ok(format($$ select public.request_monvelo_financing(%L, %L) $$, pg_temp.key(21),
                        (select (reply ->> 'order_id') from placed where n = 6)),
                 '42501', 'only the order''s raiser requests its financing',
                 'an owner cannot finance an order their field agent placed');
select throws_ok(format($$ select public.request_monvelo_financing(%L, %L) $$, pg_temp.key(22),
                        (select (reply ->> 'order_id') from placed where n = 4)),
                 '42501', 'only the order''s raiser requests its financing',
                 'nor another owner''s order');
select pg_temp.act(pg_temp.p(4));
select ok((public.request_monvelo_financing_for_order(pg_temp.key(23), pg_temp.key(6)) ->> 'status') in ('OFFERED', 'AWAITING_APPROVAL'),
          'a field agent still requests for their own order');

-- ── 6. funding names the accountable agent; grants ──────────────────────
select pg_temp.reset();
select ok((select prosrc ~ 'select o\.teafair_agent_id from public\.orders o' and prosrc !~ 'null, v_fin\.raised_by, v_fin\.principal'
             from pg_proc where oid = 'public.start_monvelo_funding(uuid,uuid,uuid)'::regprocedure),
          'the funding payment''s teafair_agent_id is the order''s accountable agent, never the raiser');
select ok(has_function_privilege('authenticated', 'public.consent_monvelo_for_my_shop(uuid, uuid, uuid, text)', 'execute')
          and not has_function_privilege('anon', 'public.consent_monvelo_for_my_shop(uuid, uuid, uuid, text)', 'execute'),
          'authenticated may consent; anon may not');
select ok(not has_function_privilege('authenticated', 'public.monvelo_shop_area_asa(uuid, uuid)', 'execute')
          and not has_function_privilege('anon', 'public.monvelo_shop_area_asa(uuid, uuid)', 'execute'),
          'the area ASA helper is internal');
select is((select count(*)::int from pg_proc where proname = 'get_monvelo_checkout' and pronamespace = 'public'::regnamespace), 1,
          'one get_monvelo_checkout: the one-argument form is gone');
select col_is_fk('public', 'orders', 'placed_by', 'orders.placed_by references profiles');

select * from finish();
rollback;
