-- Slice B4b (user go-ahead 2026-12-03): get_monvelo_portfolio. Scope per role
-- (TM territory; CSM and TENANT_ADMIN tenant), tenant isolation, the exposure
-- rule (REFUND_DUE counts nothing, R63), lenders masked (A6 §16.2.2), no
-- personal data, the live membership, the Monvelo switch, the grants.
begin;
create extension if not exists pgtap with schema extensions;

select plan(33);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: 01 ZSM · 03 TM (Ikeja) · 04 ASA (Ikeja/Allen) · 06 TM (Ikorodu) · 07 TENANT_ADMIN
--     12 DISABLED CSM · 18 CSM          T2: 16 TM (Ikeja B)
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('20000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- lenders (Monvelo agents): never in a reply
create function pg_temp.ag(n int) returns uuid language sql as $$ select ('a9000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (id, phone, phone_confirmed_at)
select pg_temp.p(n), '234800000' || lpad(n::text, 4, '0'), now() from generate_series(1, 18) n;

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('30000000-0000-0000-0000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('30000000-0000-0000-0000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('40000000-0000-0000-0000-000000000001', pg_temp.t1(), '30000000-0000-0000-0000-000000000001', 'Ikeja'),
  ('40000000-0000-0000-0000-000000000002', pg_temp.t1(), '30000000-0000-0000-0000-000000000001', 'Ikorodu'),
  ('40000000-0000-0000-0000-000000000011', pg_temp.t2(), '30000000-0000-0000-0000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('60000000-0000-0000-0000-000000000001', pg_temp.t1(), '40000000-0000-0000-0000-000000000001', 'Allen'),
  ('60000000-0000-0000-0000-000000000003', pg_temp.t1(), '40000000-0000-0000-0000-000000000002', 'Ijede'),
  ('60000000-0000-0000-0000-000000000011', pg_temp.t2(), '40000000-0000-0000-0000-000000000011', 'Allen B');
insert into public.tenant_users (tenant_id, profile_id, role, zone_id, territory_id, area_id, status, is_primary) values
  (pg_temp.t1(), pg_temp.p(1),  'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(3),  'TM',  null, '40000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(6),  'TM',  null, '40000000-0000-0000-0000-000000000002', null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(7),  'TENANT_ADMIN', null, null, null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(12), 'CLIENT_SERVICE_MANAGER', null, null, null, 'DISABLED', true),
  (pg_temp.t1(), pg_temp.p(18), 'CLIENT_SERVICE_MANAGER', null, null, null, 'ACTIVE', true),
  (pg_temp.t2(), pg_temp.p(16), 'TM',  null, '40000000-0000-0000-0000-000000000011', null, 'ACTIVE', true);
insert into public.tenant_users (tenant_id, profile_id, role, territory_id, area_id, reports_to_id, status, is_primary)
select pg_temp.t1(), pg_temp.p(4), 'ASA', '40000000-0000-0000-0000-000000000001', '60000000-0000-0000-0000-000000000001', tu.id, 'ACTIVE', true
  from public.tenant_users tu where tu.tenant_id = pg_temp.t1() and tu.profile_id = pg_temp.p(3);

insert into public.monvelo_tenant_settings (tenant_id, enabled) values (pg_temp.t1(), true), (pg_temp.t2(), true)
on conflict (tenant_id) do update set enabled = true;

-- financings and a pledge, written directly (triggers and keys off)
set local session_replication_role = replica;
insert into public.monvelo_financings
  (tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal, outstanding,
   late_charge_amount, supply_date, approval_required, status, funder_agent_id, funded_at, closed_at) values
  -- Ikeja
  (pg_temp.t1(), 'MV-AAAAAAA2', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 10000, 0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(1), now(), null),
  (pg_temp.t1(), 'MV-AAAAAAA3', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 20000, 15000, 0,    current_date, false, 'DELIVERED',                  pg_temp.ag(1), now(), null),
  (pg_temp.t1(), 'MV-AAAAAAA4', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 5000,  6000,  1000, current_date, false, 'DEFAULTED_WITH_LATE_CHARGE', pg_temp.ag(2), now(), null),
  (pg_temp.t1(), 'MV-AAAAAAA5', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 7000,  0,     0,    current_date, false, 'REFUND_DUE',                 pg_temp.ag(2), now(), null),
  (pg_temp.t1(), 'MV-AAAAAAA6', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 4000,  0,     0,    current_date, false, 'REPAID_WITHIN_WINDOW',       pg_temp.ag(1), now(), now()),
  (pg_temp.t1(), 'MV-AAAAAAA7', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', pg_temp.p(4), 3000,  0,     0,    current_date, false, 'REQUESTED',                  null,          null,  null),
  -- Ikorodu
  (pg_temp.t1(), 'MV-AAAAAAB2', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000003', '40000000-0000-0000-0000-000000000002', pg_temp.p(4), 8000,  0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(3), now(), null),
  -- SUREACH
  (pg_temp.t2(), 'MV-AAAAAAB3', gen_random_uuid(), gen_random_uuid(), '60000000-0000-0000-0000-000000000011', '40000000-0000-0000-0000-000000000011', pg_temp.p(16), 9999, 0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(9), now(), null);
insert into public.monvelo_pledges (tenant_id, agent_id, area_id, supply_date, amount, remaining, pledged_by) values
  (pg_temp.t1(), pg_temp.ag(1), '60000000-0000-0000-0000-000000000001', public.monvelo_today(), 50000, 20000, pg_temp.p(4)),
  (pg_temp.t1(), pg_temp.ag(3), '60000000-0000-0000-0000-000000000003', public.monvelo_today(), 1000,  1000,  pg_temp.p(4));
set local session_replication_role = origin;

-- ── acting as a user, the way PostgREST does ────────────────────────────
create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
grant execute on function pg_temp.p(int), pg_temp.t1(), pg_temp.t2(), pg_temp.ag(int) to authenticated;
create table pg_temp.r (who text primary key, body jsonb);
grant all on pg_temp.r to authenticated;
create function pg_temp.read_as(p_who text, n int, p_tenant uuid) returns void language plpgsql as $f$
begin
  perform pg_temp.act_as(pg_temp.p(n), p_tenant);
  insert into pg_temp.r values (p_who, public.get_monvelo_portfolio(30));
  perform set_config('role', 'postgres', true);
end;
$f$;
grant execute on function pg_temp.read_as(text, int, uuid) to authenticated;

select pg_temp.read_as('tm', 3, pg_temp.t1());
select pg_temp.read_as('tm6', 6, pg_temp.t1());
select pg_temp.read_as('admin', 7, pg_temp.t1());
select pg_temp.read_as('csm', 18, pg_temp.t1());
select pg_temp.read_as('t2tm', 16, pg_temp.t2());
create function pg_temp.g(p_who text) returns jsonb language sql as $$ select body from pg_temp.r where who = p_who $$;

-- ── scope ───────────────────────────────────────────────────────────────
select is(pg_temp.g('tm') -> 'scope', '{"kind":"territory","label":"Ikeja"}'::jsonb, 'TM: their territory');
select is(pg_temp.g('tm') #>> '{exposure,total}', '30000.00', 'TM Ikeja: FUNDED 10000 + DELIVERED min(15000, 20000) + DEFAULTED min(6000, 5000)');
select is((pg_temp.g('tm') #>> '{exposure,financings}')::int, 3, 'TM: three financings carry exposure');
select is(pg_temp.g('tm') #>> '{exposure,awaiting_delivery}', '10000.00', 'TM: funded, not yet delivered');
select is(pg_temp.g('tm') #>> '{exposure,delivered}', '15000.00', 'TM: delivered, repayment due');
select is(pg_temp.g('tm6') #>> '{exposure,total}', '8000.00', 'TM Ikorodu sees only Ikorodu');
select is(pg_temp.g('tm') -> 'territories', '[]'::jsonb, 'a TM gets no territory table');
select is(pg_temp.g('admin') -> 'scope', '{"kind":"tenant","label":"Teafair"}'::jsonb, 'TENANT_ADMIN: the whole tenant');
select is(pg_temp.g('admin') #>> '{exposure,total}', '38000.00', 'TENANT_ADMIN: both territories');
select is((pg_temp.g('admin') ->> 'read_only')::boolean, true, 'TENANT_ADMIN is read-only');
select is(pg_temp.g('csm') #>> '{exposure,total}', '38000.00', 'CSM: the whole tenant');
select is((pg_temp.g('csm') ->> 'read_only')::boolean, false, 'the CSM is not marked read-only');
select is(jsonb_path_query_array(pg_temp.g('admin') -> 'territories', '$[*].name'), '["Ikeja","Ikorodu"]'::jsonb,
          'territories ranked by exposure');
select is(pg_temp.g('admin') -> 'territories' -> 0 ->> 'exposure', '30000.00', 'Ikeja exposure in the tenant table');

-- ── tenant isolation ────────────────────────────────────────────────────
select is(pg_temp.g('t2tm') #>> '{exposure,total}', '9999.00', 'SUREACH sees its own financing only');
select is(pg_temp.g('admin')::text ~ '9999', false, 'TEAFAIR sees nothing of SUREACH');

-- ── the figures ─────────────────────────────────────────────────────────
select is(pg_temp.g('tm') -> 'overdue', '{"count":1,"outstanding":"6000.00","late_charges":"1000.00"}'::jsonb, 'overdue: count, outstanding, late charges');
select is(pg_temp.g('tm') -> 'refund_due', '{"count":1,"principal":"7000.00"}'::jsonb, 'refund due is shown apart');
select is((pg_temp.g('tm') #>> '{window,repaid_on_time}')::int, 1, 'repaid within the window, in the period');
select is(pg_temp.g('tm') #>> '{window,repaid_principal}', '4000.00', 'repaid principal in the period');
select is(jsonb_path_query_array(pg_temp.g('tm') -> 'pipeline', '$[*].status'),
          '["REQUESTED","FUNDED","DELIVERED","DEFAULTED_WITH_LATE_CHARGE","REFUND_DUE"]'::jsonb,
          'the pipeline lists open statuses in order, never a closed one');
select is(pg_temp.g('tm') -> 'pledged' -> 0 ->> 'pledged', '50000.00', 'pledges in the territory today');
select is(pg_temp.g('admin') -> 'pledged' -> 0 ->> 'pledged', '51000.00', 'pledges across the tenant today');

-- ── lenders: masked ─────────────────────────────────────────────────────
select is((pg_temp.g('tm') #>> '{lenders,count}')::int, 2, 'two lenders carry Ikeja exposure (REFUND_DUE counts nothing)');
select is(pg_temp.g('tm') #> '{lenders,shares}', '[{"rank":1,"share_bps":8333},{"rank":2,"share_bps":1667}]'::jsonb,
          'lender concentration as ranked shares');
select is((select count(*)::int from pg_temp.r
            where body::text ~* ('a9000000|agent|business|partner|shop|phone|email|2348000')),
          0, 'no lender id, lender name, shop or contact in any reply (A6 §16.2.2, NDPA)');

-- ── refusals ────────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(1), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'a ZSM covering no zone has no portfolio (B4b amendment: 104)');
select pg_temp.act_as(pg_temp.p(4), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'an ASA has no portfolio (field dashboard instead)');
select pg_temp.act_as(pg_temp.p(12), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'a DISABLED CSM is refused (live membership)');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t2());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'a claim to a tenant one is not in is refused');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(0)$$, '22023', null, 'a period of 0 days is 22023');
reset role;
update public.monvelo_tenant_settings set enabled = false where tenant_id = pg_temp.t2();
select pg_temp.act_as(pg_temp.p(16), pg_temp.t2());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', 'Monvelo is not enabled for this tenant',
                 'a tenant without Monvelo gets no portfolio');
reset role;

select is(has_function_privilege('anon', 'public.get_monvelo_portfolio(integer)', 'execute'), false, 'anon cannot call it');

select * from finish();
rollback;
