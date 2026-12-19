-- B4b amendment (user go-ahead 2026-12-19): get_monvelo_portfolio for the ZSM.
-- A ZSM reads only the zones assigned to them (zones.zsm_id), never the §18.3
-- reach's uncovered zones, in the active tenant only, read-only;
-- a multi-zone ZSM gets the per-territory table of those zones only; no reply
-- carries a lender id (A6 §16.2.2); the financing column grant holds no lender
-- column; the agent exposure meter still refuses a ZSM (§20.2 decision 3).
begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH, T3 = LAGOSFMCG (seeded)
-- T1 zones: Z1 Ekiti (Ado, Ikere) and Z2 Ogun (Abeokuta): ZSM 01
--           Z3 Oyo (Ibadan): ZSM 02 · Z4 Ondo (Akure): ZSM 05, then DISABLED
--           03: an ACTIVE ZSM covering no zone · 07: TM of Ado
-- T2 zone:  Z5 Ekiti (Ado B): ZSM 01 again (one ZSM, several tenants)
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t3() returns uuid language sql as $$ select '99dd53e0-a4b2-5232-9be3-6f012c98b76c'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('21000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.z(n int) returns uuid language sql as $$ select ('31000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tr(n int) returns uuid language sql as $$ select ('41000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.ar(n int) returns uuid language sql as $$ select ('61000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
-- lenders (Monvelo agents): never in a reply
create function pg_temp.ag(n int) returns uuid language sql as $$ select ('a9100000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (id, phone, phone_confirmed_at)
select pg_temp.p(n), '234810000' || lpad(n::text, 4, '0'), now() from generate_series(1, 9) n;

insert into public.tenant_users (tenant_id, profile_id, role, zone_id, territory_id, area_id, status, is_primary) values
  (pg_temp.t1(), pg_temp.p(1), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(2), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(3), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.t1(), pg_temp.p(5), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.t2(), pg_temp.p(1), 'ZSM', null, null, null, 'ACTIVE', false);

insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  (pg_temp.z(1), pg_temp.t1(), 'Ekiti', 'EK', pg_temp.p(1)),
  (pg_temp.z(2), pg_temp.t1(), 'Ogun',  'OG', pg_temp.p(1)),
  (pg_temp.z(3), pg_temp.t1(), 'Oyo',   'OY', pg_temp.p(2)),
  (pg_temp.z(4), pg_temp.t1(), 'Ondo',  'ON', pg_temp.p(5)),
  (pg_temp.z(5), pg_temp.t2(), 'Ekiti', 'EK', pg_temp.p(1));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  (pg_temp.tr(1), pg_temp.t1(), pg_temp.z(1), 'Ado'),
  (pg_temp.tr(2), pg_temp.t1(), pg_temp.z(1), 'Ikere'),
  (pg_temp.tr(3), pg_temp.t1(), pg_temp.z(2), 'Abeokuta'),
  (pg_temp.tr(4), pg_temp.t1(), pg_temp.z(3), 'Ibadan'),
  (pg_temp.tr(6), pg_temp.t1(), pg_temp.z(4), 'Akure'),
  (pg_temp.tr(5), pg_temp.t2(), pg_temp.z(5), 'Ado B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  (pg_temp.ar(1), pg_temp.t1(), pg_temp.tr(1), 'Ado Central'),
  (pg_temp.ar(2), pg_temp.t1(), pg_temp.tr(2), 'Ikere Central'),
  (pg_temp.ar(3), pg_temp.t1(), pg_temp.tr(3), 'Kuto'),
  (pg_temp.ar(4), pg_temp.t1(), pg_temp.tr(4), 'Bodija'),
  (pg_temp.ar(6), pg_temp.t1(), pg_temp.tr(6), 'Oja Oba'),
  (pg_temp.ar(5), pg_temp.t2(), pg_temp.tr(5), 'Ado B Central');
insert into public.tenant_users (tenant_id, profile_id, role, territory_id, status, is_primary) values
  (pg_temp.t1(), pg_temp.p(7), 'TM', pg_temp.tr(1), 'ACTIVE', true);
-- 05 covered Ondo, then left: the zone keeps zsm_id, the membership is DISABLED
update public.tenant_users set status = 'DISABLED' where tenant_id = pg_temp.t1() and profile_id = pg_temp.p(5);

insert into public.monvelo_tenant_settings (tenant_id, enabled) values (pg_temp.t1(), true), (pg_temp.t2(), true)
on conflict (tenant_id) do update set enabled = true;

-- financings and pledges, written directly (triggers and keys off)
set local session_replication_role = replica;
insert into public.monvelo_financings
  (tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal, outstanding,
   late_charge_amount, supply_date, approval_required, status, funder_agent_id, funded_at, closed_at) values
  -- 01's zones: Ado 10000, Ikere min(15000, 20000), Abeokuta min(6000, 5000)
  (pg_temp.t1(), 'MV-ZSMAAAA2', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(1), pg_temp.tr(1), pg_temp.p(9), 10000, 0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(1), now(), null),
  (pg_temp.t1(), 'MV-ZSMAAAA3', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(2), pg_temp.tr(2), pg_temp.p(9), 20000, 15000, 0,    current_date, false, 'DELIVERED',                  pg_temp.ag(2), now(), null),
  (pg_temp.t1(), 'MV-ZSMAAAA4', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(3), pg_temp.tr(3), pg_temp.p(9), 5000,  6000,  1000, current_date, false, 'DEFAULTED_WITH_LATE_CHARGE', pg_temp.ag(1), now(), null),
  -- 02's zone (Oyo) and the uncovered-by-01 Ondo
  (pg_temp.t1(), 'MV-ZSMAAAA5', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(4), pg_temp.tr(4), pg_temp.p(9), 8000,  0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(3), now(), null),
  (pg_temp.t1(), 'MV-ZSMAAAA6', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(6), pg_temp.tr(6), pg_temp.p(9), 4444,  0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(4), now(), null),
  -- SUREACH, in 01's other tenant
  (pg_temp.t2(), 'MV-ZSMAAAA7', gen_random_uuid(), gen_random_uuid(), pg_temp.ar(5), pg_temp.tr(5), pg_temp.p(9), 9999,  0,     0,    current_date, false, 'FUNDED',                     pg_temp.ag(9), now(), null);
insert into public.monvelo_pledges (tenant_id, agent_id, area_id, supply_date, amount, remaining, pledged_by) values
  (pg_temp.t1(), pg_temp.ag(1), pg_temp.ar(1), public.monvelo_today(), 50000, 20000, pg_temp.p(9)),
  (pg_temp.t1(), pg_temp.ag(3), pg_temp.ar(4), public.monvelo_today(), 1000,  1000,  pg_temp.p(9));
set local session_replication_role = origin;

-- ── acting as a user, the way PostgREST does ────────────────────────────
create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid) to authenticated;
grant execute on function pg_temp.p(int), pg_temp.t1(), pg_temp.t2(), pg_temp.t3(), pg_temp.ag(int) to authenticated;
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

select pg_temp.read_as('zsm', 1, pg_temp.t1());
select pg_temp.read_as('zsm2', 2, pg_temp.t1());
select pg_temp.read_as('zsm_t2', 1, pg_temp.t2());
select pg_temp.read_as('tm', 7, pg_temp.t1());
create function pg_temp.g(p_who text) returns jsonb language sql as $$ select body from pg_temp.r where who = p_who $$;

-- ── the multi-zone ZSM: their zones, read-only ──────────────────────────
select is(pg_temp.g('zsm') -> 'scope', '{"kind":"zone","label":"Ekiti, Ogun"}'::jsonb, 'ZSM: scope kind zone, their zones by name');
select is(pg_temp.g('zsm') ->> 'role', 'ZSM', 'the reply names the role');
select is((pg_temp.g('zsm') ->> 'read_only')::boolean, true, 'the ZSM is read-only');
select is(pg_temp.g('zsm') #>> '{exposure,total}', '30000.00', 'ZSM: Ado 10000 + Ikere min(15000, 20000) + Abeokuta min(6000, 5000)');
select is((pg_temp.g('zsm') #>> '{exposure,financings}')::int, 3, 'three financings in their zones carry exposure');
select is(jsonb_path_query_array(pg_temp.g('zsm') -> 'territories', '$[*].name'), '["Ikere","Ado","Abeokuta"]'::jsonb,
          'the territory table holds the territories of both their zones, ranked by exposure');
select is((select array_agg(x::uuid order by x) from jsonb_array_elements_text(
            jsonb_path_query_array(pg_temp.g('zsm') -> 'territories', '$[*].territory_id')) x),
          array[pg_temp.tr(1), pg_temp.tr(2), pg_temp.tr(3)],
          'no territory outside their zones (Ibadan, Akure) is listed');
select is(pg_temp.g('zsm') -> 'overdue', '{"count":1,"outstanding":"6000.00","late_charges":"1000.00"}'::jsonb, 'overdue in their zones');
select is(pg_temp.g('zsm') -> 'pledged' -> 0 ->> 'pledged', '50000.00', 'pledges through their areas only (Bodija''s 1000 excluded)');
select is((pg_temp.g('zsm') #>> '{lenders,count}')::int, 2, 'two lenders carry exposure in their zones');
select is(pg_temp.g('zsm') #> '{lenders,shares}', '[{"rank":1,"share_bps":5000},{"rank":2,"share_bps":5000}]'::jsonb,
          'lenders as ranked shares, as for the TM');

-- ── another ZSM, another tenant ─────────────────────────────────────────
select is(pg_temp.g('zsm2') -> 'scope', '{"kind":"zone","label":"Oyo"}'::jsonb, 'a second ZSM sees their own zone');
select is(pg_temp.g('zsm2') #>> '{exposure,total}', '8000.00', 'the second ZSM sees Ibadan only');
select is(jsonb_path_query_array(pg_temp.g('zsm2') -> 'territories', '$[*].name'), '["Ibadan"]'::jsonb,
          'the second ZSM''s territory table is theirs alone');
select is(pg_temp.g('zsm_t2') #>> '{exposure,total}', '9999.00', 'the same ZSM in SUREACH sees SUREACH''s zone only (active tenant)');
select is(pg_temp.g('zsm')::text ~ '(9999|4444|8000)', false,
          'TEAFAIR''s reply holds nothing of SUREACH, of Oyo or of the uncovered Ondo');

-- ── never a lender, shop or contact ─────────────────────────────────────
select is((select count(*)::int from pg_temp.r
            where body::text ~* ('a9100000|agent_id|funder|claimed_by|business|partner|shop|phone|email|2348100')),
          0, 'no lender id, lender name, shop or contact in any reply (A6 §16.2.2, NDPA)');
select is(has_column_privilege('authenticated', 'public.monvelo_financings', 'funder_agent_id', 'select'), false,
          'the financing column grant holds no funder_agent_id');
select is(has_column_privilege('authenticated', 'public.monvelo_financings', 'claimed_by_agent_id', 'select'), false,
          'the financing column grant holds no claimed_by_agent_id');

-- ── the TM is unchanged ─────────────────────────────────────────────────
select is(pg_temp.g('tm') -> 'scope', '{"kind":"territory","label":"Ado"}'::jsonb, 'TM: still their territory');
select is(pg_temp.g('tm') #>> '{exposure,total}', '10000.00', 'TM: Ado only');

-- ── refusals ────────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', 'you cover no zone', 'a ZSM covering no zone is refused');
select pg_temp.act_as(pg_temp.p(5), pg_temp.t1());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'a DISABLED ZSM still named on a zone is refused (live membership)');
select pg_temp.act_as(pg_temp.p(1), pg_temp.t3());
select throws_ok($$select public.get_monvelo_portfolio(30)$$, '42501', null, 'a claim to a tenant the ZSM is not in is refused');
select pg_temp.act_as(pg_temp.p(1), pg_temp.t1());
select throws_ok($$select * from public.get_monvelo_agent_exposure()$$, '42501', null,
                 'the agent exposure meter still refuses a ZSM (A6 §20.2 decision 3)');
reset role;

select is(has_function_privilege('anon', 'public.get_monvelo_portfolio(integer)', 'execute'), false, 'anon cannot call it');

select * from finish();
rollback;
