-- Plan v3 Phase A (20261224120000): a PLATFORM_SUPER_ADMIN acts only after
-- two-factor sign-in, (select auth.jwt()->>'aal') = 'aal2'; every audit row the
-- caller writes carries the session's aal; platform staff rows also get the
-- reported request details in audit_log_requests, which no tenant role reads.
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- 01 super admin · 02 ZSM appointee · 03 CSM appointee · 04 MONVELO_OPERATOR
-- · 05 ACTIVE ZSM of TEAFAIR
insert into auth.users (id, phone, phone_confirmed_at)
select ('2a000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, '23481050000' || lpad(n::text, 2, '0'), now()
from generate_series(1, 5) n;
update public.profiles set platform_role = 'PLATFORM_SUPER_ADMIN' where id = '2a000000-0000-0000-0000-000000000001';
update public.profiles set platform_role = 'MONVELO_OPERATOR'     where id = '2a000000-0000-0000-0000-000000000004';
insert into public.tenant_users (tenant_id, profile_id, role, territory_id, status, is_primary) values
  ('7eaf0000-0000-4000-8000-000000000001', '2a000000-0000-0000-0000-000000000005', 'ZSM', null, 'ACTIVE', true);

create function pg_temp.act_as(p_user uuid, p_tenant uuid, p_aal text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', (jsonb_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', jsonb_build_object('active_tenant_id', p_tenant))
           || case when p_aal is null then '{}'::jsonb else jsonb_build_object('aal', p_aal) end)::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid, text) to authenticated;
create function pg_temp.k(n int) returns uuid language sql as $$
  select ('e1050000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
grant execute on function pg_temp.k(int) to authenticated;
create function pg_temp.su() returns uuid language sql as $$ select '2a000000-0000-0000-0000-000000000001'::uuid $$;
grant execute on function pg_temp.su() to authenticated;

-- ── the rule, verbatim ──────────────────────────────────────────────────
select ok(pg_get_functiondef('public.assert_platform_role(public.platform_role_enum[])'::regprocedure)
            like '%(select auth.jwt()->>''aal'') = ''aal2''%',
  'assert_platform_role checks (select auth.jwt()->>''aal'') = ''aal2'' verbatim');

-- ── aal1 and no aal: every platform RPC refuses ─────────────────────────
select pg_temp.act_as(pg_temp.su(), null, 'aal1');
select throws_ok($$select public.provision_tenant(pg_temp.k(1), 'Aal One Foods')$$,
  '42501', 'two-factor sign-in required', 'aal1: provision_tenant is refused');
select throws_ok($$select public.create_zone(pg_temp.k(2), '7eaf0000-0000-4000-8000-000000000001', 'OG')$$,
  '42501', 'two-factor sign-in required', 'aal1: create_zone is refused');
select throws_ok($$select public.appoint_zone_manager(pg_temp.k(3), '7eaf0000-0000-4000-8000-000000000001', '2348105000002')$$,
  '42501', 'two-factor sign-in required', 'aal1: appoint_zone_manager is refused');
select throws_ok($$select public.appoint_client_service_manager(pg_temp.k(4), '7eaf0000-0000-4000-8000-000000000001', '2348105000003')$$,
  '42501', 'two-factor sign-in required', 'aal1: appoint_client_service_manager is refused');
select throws_ok($$select public.set_zone_zsm(pg_temp.k(5), gen_random_uuid(), null)$$,
  '42501', 'two-factor sign-in required', 'aal1: set_zone_zsm is refused');
select throws_ok($$select public.set_state_operational(pg_temp.k(6), 'OG', false, false, 'aal one test')$$,
  '42501', 'two-factor sign-in required', 'aal1: set_state_operational is refused');
select pg_temp.act_as(pg_temp.su(), null, null);
select throws_ok($$select public.provision_tenant(pg_temp.k(7), 'No Aal Foods')$$,
  '42501', 'two-factor sign-in required', 'a token without aal is refused');
select pg_temp.act_as(pg_temp.su(), null, 'aal3');
select throws_ok($$select public.provision_tenant(pg_temp.k(8), 'Odd Aal Foods')$$,
  '42501', 'two-factor sign-in required', 'any aal other than aal2 is refused');
reset role;
select is((select count(*)::int from public.audit_logs where actor_id = pg_temp.su()), 0,
  'the refused calls wrote no audit row');

-- ── aal2: all six succeed, with the request details reported ────────────
select set_config('request.headers',
  '{"x-tfa-client-ip":"203.0.113.7","x-tfa-user-agent":"tfa-admin-test/1.0","x-forwarded-for":"198.51.100.9","user-agent":"node"}', true);
select pg_temp.act_as(pg_temp.su(), null, 'aal2');
create temp table t_new (tenant_id uuid, zone_id uuid) on commit drop;
grant all on t_new to authenticated;
insert into t_new (tenant_id)
  select (public.provision_tenant(pg_temp.k(11), 'Aal Two Foods') ->> 'tenant_id')::uuid;
select isnt((select tenant_id from t_new), null, 'aal2: provision_tenant creates the tenant');
update t_new set zone_id = (public.create_zone(pg_temp.k(12), (select tenant_id from t_new), 'OG') ->> 'zone_id')::uuid;
select isnt((select zone_id from t_new), null, 'aal2: create_zone creates the zone');
select is(public.appoint_zone_manager(pg_temp.k(13), (select tenant_id from t_new), '2348105000002') ->> 'status',
  'INVITED', 'aal2: appoint_zone_manager appoints');
select is(public.appoint_client_service_manager(pg_temp.k(14), (select tenant_id from t_new), '2348105000003') ->> 'status',
  'INVITED', 'aal2: appoint_client_service_manager appoints');
select lives_ok($$select public.set_zone_zsm(pg_temp.k(15), (select zone_id from t_new), null)$$,
  'aal2: set_zone_zsm runs');
select is(public.set_state_operational(pg_temp.k(16), 'OG', false, false, 'aal two test') ->> 'app_enabled',
  'false', 'aal2: set_state_operational runs');
reset role;

select results_eq(
  $$select operation, count(*)::int from public.audit_logs
     where actor_id = pg_temp.su() and idempotency_key in (pg_temp.k(11), pg_temp.k(12), pg_temp.k(13),
                                                           pg_temp.k(14), pg_temp.k(15), pg_temp.k(16))
     group by operation order by operation$$,
  $$values ('appoint_client_service_manager', 1), ('appoint_zone_manager', 1), ('create_zone', 1),
           ('provision_tenant', 1), ('set_state_operational', 1), ('set_zone_zsm', 1)$$,
  'each of the six platform RPCs writes exactly one audit row');
select is((select count(*)::int from public.audit_logs
            where actor_id = pg_temp.su() and actor_aal is distinct from 'aal2'), 0,
  'every audit row of the super admin carries aal2');
select is((select count(*)::int from public.audit_log_requests r
             join public.audit_logs a on a.id = r.audit_log_id
            where a.actor_id = pg_temp.su()), 6,
  'each of those audit rows has its request row');
select is((select count(*)::int from public.audit_log_requests
            where actor_id = pg_temp.su() and actor_aal = 'aal2' and client_ip = '203.0.113.7'
              and user_agent = 'tfa-admin-test/1.0' and forwarded_for = '198.51.100.9'), 6,
  'the request rows hold the reported IP, user agent and forwarded-for, and the aal');

-- ── others are unchanged ────────────────────────────────────────────────
select set_config('request.jwt.claims', jsonb_build_object('sub', '2a000000-0000-0000-0000-000000000004',
  'role', 'authenticated', 'aal', 'aal1')::text, true);
select is(public.assert_platform_role(array['MONVELO_OPERATOR']::public.platform_role_enum[]),
  '2a000000-0000-0000-0000-000000000004'::uuid, 'a MONVELO_OPERATOR at aal1 still passes');
select set_config('request.jwt.claims', jsonb_build_object('sub', '2a000000-0000-0000-0000-000000000005',
  'role', 'authenticated', 'aal', 'aal1',
  'app_metadata', jsonb_build_object('active_tenant_id', '7eaf0000-0000-4000-8000-000000000001'))::text, true);
select is((public.assert_tenant_role(array['ZSM']::public.tenant_role_enum[])).role::text, 'ZSM',
  'a tenant role at aal1 still passes assert_tenant_role');
select set_config('request.jwt.claims', jsonb_build_object('sub', '2a000000-0000-0000-0000-000000000005',
  'role', 'authenticated',
  'app_metadata', jsonb_build_object('active_tenant_id', '7eaf0000-0000-4000-8000-000000000001'))::text, true);
select is((public.assert_tenant_role(array['ZSM']::public.tenant_role_enum[])).role::text, 'ZSM',
  'a tenant role with no aal claim still passes');
select throws_ok($$select public.assert_platform_role(array['PLATFORM_SUPER_ADMIN']::public.platform_role_enum[])$$,
  '42501', 'not permitted for this platform role', 'a ZSM is still no platform admin');

-- a tenant member's own audit row: aal stamped, no request row
select pg_temp.act_as('2a000000-0000-0000-0000-000000000005', '7eaf0000-0000-4000-8000-000000000001', 'aal1');
select lives_ok($$select public.update_my_display_name(pg_temp.k(21), 'Aal Test Zsm')$$,
  'a ZSM renames themselves');
reset role;
select is((select actor_aal from public.audit_logs
            where actor_id = '2a000000-0000-0000-0000-000000000005' and idempotency_key = pg_temp.k(21)),
  'aal1', 'a tenant member''s audit row carries their aal');
select is((select count(*)::int from public.audit_log_requests
            where actor_id = '2a000000-0000-0000-0000-000000000005'), 0,
  'a tenant member gets no request row');

-- a system row (no session): no aal, no request row
select set_config('request.jwt.claims', '', true);
insert into public.audit_logs (actor_id, operation, entity_type, entity_id, source)
values (pg_temp.su(), 'aal_test_system_row', 'profiles', pg_temp.su()::text, 'SYSTEM');
select is((select actor_aal from public.audit_logs where operation = 'aal_test_system_row'), null,
  'a system row has no aal');
select is((select count(*)::int from public.audit_log_requests r join public.audit_logs a on a.id = r.audit_log_id
            where a.operation = 'aal_test_system_row'), 0, 'a system row has no request row');

-- a caller cannot pass someone else's actor off as theirs
select pg_temp.act_as('2a000000-0000-0000-0000-000000000005', '7eaf0000-0000-4000-8000-000000000001', 'aal2');
reset role;
insert into public.audit_logs (actor_id, operation, entity_type, entity_id, source)
values (pg_temp.su(), 'aal_test_foreign_actor', 'profiles', pg_temp.su()::text, 'USER');
select is((select actor_aal from public.audit_logs where operation = 'aal_test_foreign_actor'), null,
  'aal is stamped only when the actor is the caller');
select set_config('request.jwt.claims', '', true);

-- ── audit_log_requests: locked and append-only ──────────────────────────
select ok(not has_table_privilege('authenticated', 'public.audit_log_requests', 'select')
          and not has_table_privilege('anon', 'public.audit_log_requests', 'select'),
  'authenticated and anon cannot read audit_log_requests');
select ok(has_table_privilege('service_role', 'public.audit_log_requests', 'select')
          and not has_table_privilege('service_role', 'public.audit_log_requests', 'insert')
          and not has_table_privilege('service_role', 'public.audit_log_requests', 'update')
          and not has_table_privilege('service_role', 'public.audit_log_requests', 'delete'),
  'service_role may only read audit_log_requests');
select ok((select relrowsecurity from pg_class where oid = 'public.audit_log_requests'::regclass)
          and not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'audit_log_requests'),
  'audit_log_requests has RLS on and no policy');
select pg_temp.act_as('2a000000-0000-0000-0000-000000000005', '7eaf0000-0000-4000-8000-000000000001', 'aal2');
select throws_ok($$select count(*) from public.audit_log_requests$$,
  '42501', null, 'a ZSM reading audit_log_requests is denied');
reset role;
select throws_ok($$update public.audit_log_requests set client_ip = '0.0.0.0'$$,
  'P0001', null, 'an update is refused even for the owner');
select throws_ok($$delete from public.audit_log_requests$$,
  'P0001', null, 'a delete is refused even for the owner');
select ok(not has_function_privilege('authenticated', 'public.audit_logs_platform_request()', 'execute')
          and not has_function_privilege('authenticated', 'public.audit_logs_stamp_aal()', 'execute'),
  'the trigger functions are not callable');

select * from finish();
rollback;
