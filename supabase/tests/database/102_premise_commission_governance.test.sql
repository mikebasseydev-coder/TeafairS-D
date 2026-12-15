-- B9 follow-up (user rulings 2026-12-15): premise commission rates start at
-- 500 / 150 / 50 bps and change only through
-- apply_governed_commission_rate_change, run by the tenant's Client Service
-- Manager with six references of 10+ characters; the record is append-only;
-- tenant_settings refuses any other change of a rate. (The per-order
-- snapshot is checked in 101, on real premise orders.)
begin;
create extension if not exists pgtap with schema extensions;

select plan(27);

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
  $$ select ('c0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('c0090000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.k(integer), pg_temp.t()
  to authenticated;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;

-- TEAFAIR: 1 CSM · 2 TENANT_ADMIN · 3 ZSM · 4 FINANCE_OFFICER · 5 DSA
set local session_replication_role = replica;
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'c102-' || n || '@rtm.local', now() from generate_series(1, 5) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Governor ' || n, 'c102-' || n || '@rtm.local' from generate_series(1, 5) n
on conflict (id) do nothing;
insert into public.tenant_users (tenant_id, profile_id, role, status, is_primary) values
  (pg_temp.t(), pg_temp.u(1), 'CLIENT_SERVICE_MANAGER', 'ACTIVE', true),
  (pg_temp.t(), pg_temp.u(2), 'TENANT_ADMIN', 'ACTIVE', true),
  (pg_temp.t(), pg_temp.u(3), 'ZSM', 'ACTIVE', true),
  (pg_temp.t(), pg_temp.u(4), 'FINANCE_OFFICER', 'ACTIVE', true);
set local session_replication_role = origin;

-- ── the initial rates ───────────────────────────────────────────────────
select is((select array_agg(column_default::text order by column_name) from information_schema.columns
            where table_schema = 'public' and table_name = 'tenant_settings'
              and column_name in ('premise_retailer_commission_bps', 'dsa_commission_bps', 'dsm_commission_bps')),
  array['150', '50', '500']::text[], 'a new tenant starts at DSA 150, DSM 50, retailer 500 bps');
select is((select array[premise_retailer_commission_bps, dsa_commission_bps, dsm_commission_bps]
             from public.tenant_settings where tenant_id = pg_temp.t()),
  array[500, 150, 50], 'TEAFAIR''s rates: 5.0%, 1.5%, 0.5%');
select is((select count(*)::integer from public.tenant_settings
            where (premise_retailer_commission_bps, dsa_commission_bps, dsm_commission_bps) <> (500, 150, 50)), 0,
  'every tenant has the initial rates');

-- ── the lock ─────────────────────────────────────────────────────────────
select throws_ok($$ update public.tenant_settings set dsa_commission_bps = 900 where tenant_id = pg_temp.t() $$,
  '42501', 'commission rates change only through a governed decision (apply_governed_commission_rate_change)',
  'a direct update of a rate is refused, even as the owner of the table');
select lives_ok($$ update public.tenant_settings set web_transport_fare = web_transport_fare where tenant_id = pg_temp.t() $$,
  'other settings still change');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ update public.tenant_settings set dsa_commission_bps = 900 where tenant_id = pg_temp.t() $$,
  '42501', null, 'the TENANT_ADMIN has no table write');

-- ── who applies ──────────────────────────────────────────────────────────
create function pg_temp.apply(p_key integer, p_r integer, p_d integer, p_m integer, p_ref text default 'MTG-2026-12-15-01')
returns jsonb language sql as $$
  select public.apply_governed_commission_rate_change(pg_temp.k(p_key), p_r, p_d, p_m, p_ref,
    'Quarterly review: retailer 6%, DSA 2%, DSM 0.5% from 2027-01-01.', 'Chidinma Okafor (CSM)',
    'Tunde Bakare, Head of Sales', 'ZSM-APPROVAL-LA-0042', 'LETTER-TEAFAIR-2026-118')
$$;
grant execute on function pg_temp.apply(integer, integer, integer, integer, text) to authenticated;
select throws_ok($$ select pg_temp.apply(1, 600, 200, 50) $$, '42501', null, 'the TENANT_ADMIN never changes a rate');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok($$ select pg_temp.apply(2, 600, 200, 50) $$, '42501', null, 'nor does the ZSM');
select pg_temp.act(pg_temp.u(4), pg_temp.t());
select throws_ok($$ select pg_temp.apply(3, 600, 200, 50) $$, '42501', null, 'nor Finance');
select pg_temp.act(pg_temp.u(1), pg_temp.t());

-- ── what the CSM must give ──────────────────────────────────────────────
select throws_ok($$ select pg_temp.apply(4, 600, 200, 50, 'MTG-1') $$,
  'P0001', 'the meeting reference must be at least 10 characters', 'a short meeting reference is refused');
select throws_ok($$ select public.apply_governed_commission_rate_change(pg_temp.k(5), 600, 200, 50, 'MTG-2026-12-15-01',
    'Quarterly review: retailer 6%.', 'Chidinma Okafor (CSM)', 'Tunde', 'ZSM-APPROVAL-LA-0042', 'LETTER-TEAFAIR-2026-118') $$,
  'P0001', 'the tenant contact''s name must be at least 10 characters', 'a short tenant contact is refused');
select throws_ok($$ select public.apply_governed_commission_rate_change(pg_temp.k(6), 600, 200, 50, 'MTG-2026-12-15-01',
    'Quarterly review: retailer 6%.', 'Chidinma Okafor (CSM)', 'Tunde Bakare, Head of Sales', '   ', 'LETTER-TEAFAIR-2026-118') $$,
  'P0001', 'the ZSM''s approval reference must be at least 10 characters', 'a blank ZSM approval is refused');
select throws_ok($$ select public.apply_governed_commission_rate_change(pg_temp.k(7), 600, 200, 50, 'MTG-2026-12-15-01',
    'Quarterly review: retailer 6%.', 'Chidinma Okafor (CSM)', 'Tunde Bakare, Head of Sales', 'ZSM-APPROVAL-LA-0042', null) $$,
  'P0001', 'the written instruction reference must be at least 10 characters', 'a missing written instruction is refused');
select throws_ok($$ select pg_temp.apply(8, 10001, 200, 50) $$, 'P0001', 'each rate is 0 to 10000 basis points',
  'a rate above 100% is refused');
select throws_ok($$ select pg_temp.apply(9, 500, 150, 50) $$, 'P0001', 'those are the rates in force already',
  'no change is no decision');
select is((select count(*)::integer from public.commission_rate_changes where tenant_id = pg_temp.t()), 0,
  'nothing recorded by a refusal');

-- ── the change ───────────────────────────────────────────────────────────
insert into got select 'c', pg_temp.apply(10, 600, 200, 50);
select is((select v ->> 'applies_to' from got where k = 'c'), 'orders booked from now on', 'applied');
insert into got select 'c2', pg_temp.apply(10, 600, 200, 50);
select is((select v -> 'change_id' from got where k = 'c2'), (select v -> 'change_id' from got where k = 'c'),
  'a replay returns the first answer');
select pg_temp.reset();
select is((select array[premise_retailer_commission_bps, dsa_commission_bps, dsm_commission_bps]
             from public.tenant_settings where tenant_id = pg_temp.t()),
  array[600, 200, 50], 'the new rates are in force');
select is((select row(c.previous_premise_retailer_bps, c.previous_dsa_bps, c.previous_dsm_bps, c.premise_retailer_bps,
                      c.dsa_bps, c.dsm_bps, c.meeting_reference, c.csm_name, c.tenant_contact_name, c.zsm_approval_ref,
                      c.written_instruction_ref, c.applied_by, c.applied_by_role)::text
             from public.commission_rate_changes c where c.tenant_id = pg_temp.t()),
  row(500, 150, 50, 600, 200, 50, 'MTG-2026-12-15-01', 'Chidinma Okafor (CSM)', 'Tunde Bakare, Head of Sales',
      'ZSM-APPROVAL-LA-0042', 'LETTER-TEAFAIR-2026-118', pg_temp.u(1), 'CLIENT_SERVICE_MANAGER')::text,
  'one record: before, after, the six references, the CSM');
select is((select count(*)::integer from public.audit_logs a
            where a.tenant_id = pg_temp.t() and a.operation = 'apply_governed_commission_rate_change'), 1, 'audited once');

-- ── the record is permanent ─────────────────────────────────────────────
select throws_ok($$ update public.commission_rate_changes set dsa_bps = 150 where tenant_id = pg_temp.t() $$,
  '42501', 'a commission rate change is a permanent record', 'never edited');
select throws_ok($$ delete from public.commission_rate_changes where tenant_id = pg_temp.t() $$,
  '42501', 'a commission rate change is a permanent record', 'never deleted');

-- ── who reads it ─────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select is((select count(*)::integer from public.commission_rate_changes), 1, 'the TENANT_ADMIN reads the record');
select pg_temp.act(pg_temp.u(4), pg_temp.t());
select is((select count(*)::integer from public.commission_rate_changes), 1, 'Finance reads it');
select pg_temp.reset();
select ok(not has_function_privilege('anon', 'public.apply_governed_commission_rate_change(uuid, integer, integer, integer, text, text, text, text, text, text)', 'execute'),
  'anon never calls it');
select ok(not has_function_privilege('authenticated', 'public.tenant_settings_commission_lock()', 'execute'),
  'the lock is not callable');

select * from finish();
rollback;
