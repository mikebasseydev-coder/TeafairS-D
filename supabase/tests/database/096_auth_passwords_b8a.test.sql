-- 20261214120000 (B8a, user 2026-12-11): staff sign in with a password; only
-- third-party retail personas (shop owners, POS agents, Monvelo partner
-- members) sign in by emailed code. The access-token hook strips a staff
-- session that did not start with a password, and the assert helpers refuse
-- such a token. The B4a manager scope moves from DSA to DSM.
begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

insert into public.tenants (id, name, code) values
  ('10000000-0000-0000-0000-000000000001', 'Password Test', 'TFPWD');
insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001', 'Lagos', 'LA');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('40000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '30000000-0000-0000-0000-000000000001', 'Ikeja');

-- 01 TM · 02 shop owner (membership) · 03 POS agent · 04 Monvelo partner
-- member only · 05 owns a shop, no membership · 06 TM who also owns a shop
-- · 07 PLATFORM_SUPER_ADMIN · 08 INVITED DSA · 09 DISABLED TM, ACTIVE shop owner
-- · 10 DSM (reports to 01) · 11 DSA (reports to 10) · 12 no access
insert into auth.users (id, email, email_confirmed_at)
select ('20000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid,
       'pwd' || n || '@example.com', now()
  from generate_series(1, 12) n;
update public.profiles set platform_role = 'PLATFORM_SUPER_ADMIN' where id = '20000000-0000-0000-0000-000000000007';

insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, status, is_primary) values
  ('50000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000001', 'TM', '40000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000002', 'RETAIL_SHOP_OWNER', null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000003', 'POS_AGENT', '40000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000006', 'TM', '40000000-0000-0000-0000-000000000001', null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000009', 'RETAIL_SHOP_OWNER', null, null, 'ACTIVE', true),
  ('50000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000010', 'DSM', '40000000-0000-0000-0000-000000000001',
   '50000000-0000-0000-0000-000000000001', 'ACTIVE', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, status, is_primary) values
  ('50000000-0000-0000-0000-000000000008', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000008', 'DSA', '40000000-0000-0000-0000-000000000001',
   '50000000-0000-0000-0000-000000000010', 'INVITED', false),
  ('50000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000001',
   '20000000-0000-0000-0000-000000000011', 'DSA', '40000000-0000-0000-0000-000000000001',
   '50000000-0000-0000-0000-000000000010', 'ACTIVE', true);

-- 09's TM membership is DISABLED: it no longer makes them staff. A second
-- tenant keeps (tenant, profile) unique.
insert into public.tenants (id, name, code) values
  ('10000000-0000-0000-0000-000000000002', 'Password Test Two', 'TFPW2');
insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('30000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002', 'Lagos', 'LA');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('40000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000002',
   '30000000-0000-0000-0000-000000000002', 'Ikeja');
insert into public.tenant_users (tenant_id, profile_id, role, territory_id, status) values
  ('10000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000009', 'TM',
   '40000000-0000-0000-0000-000000000002', 'DISABLED');

insert into public.monvelo_agents (id, business_name, pos_network, network_agent_id, contact_phone, location, address_text,
  settlement_account_number, settlement_account_last4, settlement_bank_code, settlement_account_name, network_kyc_reference,
  recruited_by, status) values
  ('80000000-0000-0000-0000-000000000001', 'Password POS', 'OPAY', 'OP-PWD-1', '+2348031110096',
   extensions.st_setsrid(extensions.st_makepoint(3.35, 6.60), 4326)::extensions.geography, 'a',
   '0123456789', '6789', '058', 'Password POS', 'K96', '20000000-0000-0000-0000-000000000001', 'ACTIVE');
insert into public.monvelo_agent_members (agent_id, profile_id) values
  ('80000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000004');
insert into public.retail_shops (id, shop_name, contact_phone, owner_id, density_category, location) values
  ('90000000-0000-0000-0000-000000000005', 'Owner Five', '+2348000000965', '20000000-0000-0000-0000-000000000005',
   'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.3515, 6.6018), 4326)),
  ('90000000-0000-0000-0000-000000000006', 'Owner Six', '+2348000000966', '20000000-0000-0000-0000-000000000006',
   'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.3516, 6.6019), 4326));

create function pg_temp.m(n integer) returns text language sql as $$
  select public.auth_sign_in_method(('20000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid);
$$;
create function pg_temp.c(n integer, methods text[]) returns jsonb language sql as $$
  select public.access_token_claims(('20000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, methods);
$$;

-- ── who signs in how (1-11) ─────────────────────────────────────────────
select is(pg_temp.m(1), 'PASSWORD', 'a TM signs in with a password');
select is(pg_temp.m(2), 'CODE', 'a shop owner (membership) signs in by code');
select is(pg_temp.m(3), 'CODE', 'a POS agent signs in by code');
select is(pg_temp.m(4), 'CODE', 'a Monvelo partner member signs in by code');
select is(pg_temp.m(5), 'CODE', 'a registered shop owner with no membership signs in by code');
select is(pg_temp.m(6), 'PASSWORD', 'a TM who also owns a shop: the password wins');
select is(pg_temp.m(7), 'PASSWORD', 'a platform administrator signs in with a password');
select is(pg_temp.m(8), 'PASSWORD', 'an INVITED DSA already needs a password');
select is(pg_temp.m(9), 'CODE', 'a DISABLED staff membership no longer counts');
select is(pg_temp.m(10), 'PASSWORD', 'a DSM signs in with a password');
select is(public.auth_email_context('20000000-0000-0000-0000-000000000001') ->> 'method', 'PASSWORD',
  'the Send Email hook reads the method (it refuses a sign-in code to PASSWORD)');

-- ── the access-token claims (12-22) ─────────────────────────────────────
select is(pg_temp.c(1, array['password']) ->> 'tenant_role', 'TM', 'a TM signed in with a password gets the tenant');
select is(pg_temp.c(1, array['otp']) ->> 'password_setup_required', 'true', 'a TM signed in by code is owed a password');
select is(pg_temp.c(1, array['otp']) ->> 'active_tenant_id', null, '... and gets no tenant');
select is(pg_temp.c(1, array['otp']) -> 'tenant_ids', '[]'::jsonb, '... and no tenant list');
select is(pg_temp.c(1, array['recovery']) ->> 'password_setup_required', 'true',
  'a reset session alone is not a password sign-in');
select is(pg_temp.c(1, '{}'::text[]) ->> 'password_setup_required', 'true', 'no method at all: stripped');
select is(pg_temp.c(1, null) ->> 'tenant_role', 'TM', 'called without methods (older callers), nothing is checked');
select is(pg_temp.c(2, array['otp']) ->> 'tenant_role', 'RETAIL_SHOP_OWNER', 'a shop owner signed in by code keeps the tenant');
select is(pg_temp.c(7, array['otp']) ->> 'platform_role', null, 'a platform role signed in by code gets no platform claim');
select is(pg_temp.c(7, array['password']) ->> 'platform_role', 'PLATFORM_SUPER_ADMIN', 'by password it does');
select is(pg_temp.c(6, array['otp']) ->> 'password_setup_required', 'true', 'staff who also own a shop: stripped by code');

-- ── a token owed a password acts on nothing (23-28) ─────────────────────
select set_config('role', 'authenticated', true),
       set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000001', 'role', 'authenticated',
         'app_metadata', json_build_object('active_tenant_id', '10000000-0000-0000-0000-000000000001',
                                           'password_setup_required', true))::text, true);
select throws_ok($$select public.get_field_manager_dashboard('today')$$, '42501', 'sign in with your password first',
  'a stripped token is refused even if it names a tenant (assert_tenant_role)');
select throws_ok($$select public.get_my_pin_status()$$, '42501', null, 'the PIN status is closed to it');

select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000008', 'role', 'authenticated',
         'app_metadata', json_build_object('password_setup_required', true))::text, true);
select throws_ok($$select public.accept_tenant_invitation('aaaaaaaa-0000-0000-0000-000000000961',
                     '50000000-0000-0000-0000-000000000008')$$,
  '42501', 'sign in with your password first', 'an invitation cannot be accepted before the password');

select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000007', 'role', 'authenticated',
         'app_metadata', json_build_object('password_setup_required', true))::text, true);
select throws_ok($$select public.provision_tenant('aaaaaaaa-0000-0000-0000-000000000963', 'Stripped Co')$$,
  '42501', 'sign in with your password first', 'a platform role is refused without the password (assert_platform_role)');

-- the same people, signed in with a password
select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000008', 'role', 'authenticated')::text, true);
select lives_ok($$select public.accept_tenant_invitation('aaaaaaaa-0000-0000-0000-000000000962',
                    '50000000-0000-0000-0000-000000000008')$$,
  'with a password session the DSA accepts the invitation');
select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000007', 'role', 'authenticated',
         'aal', 'aal2')::text, true);  -- 105: and after two-factor sign-in
select lives_ok($$select public.provision_tenant('aaaaaaaa-0000-0000-0000-000000000964', 'Password Co')$$,
  'with a password session the platform role is accepted');

-- ── DSM is the Direct Sales Manager; the DSA has no dashboard (29-32) ────
select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000010', 'role', 'authenticated',
         'app_metadata', json_build_object('active_tenant_id', '10000000-0000-0000-0000-000000000001'))::text, true);
select is(public.get_field_manager_dashboard('today') ->> 'role', 'DSM', 'the DSM reads the field-manager dashboard');
select is(public.get_field_manager_dashboard('today') #>> '{scope,kind}', 'team', 'the DSM''s scope is their team');
select is(public.get_field_manager_dashboard('today') #>> '{team,active_by_role,DSA}', '2',
  'the DSM''s team is the DSAs reporting to them (the accepted invitation included)');
select set_config('request.jwt.claims', json_build_object(
         'sub', '20000000-0000-0000-0000-000000000011', 'role', 'authenticated',
         'app_metadata', json_build_object('active_tenant_id', '10000000-0000-0000-0000-000000000001'))::text, true);
select throws_ok($$select public.get_field_manager_dashboard('today')$$, '42501', null,
  'the DSA (Direct Sales Agent) has no manager dashboard');
reset role;

-- ── grants (33-36) ──────────────────────────────────────────────────────
select ok(not has_function_privilege('authenticated', 'public.auth_sign_in_method(uuid)', 'execute')
      and not has_function_privilege('service_role', 'public.auth_sign_in_method(uuid)', 'execute'),
  'auth_sign_in_method is internal');
select ok(has_function_privilege('service_role', 'public.access_token_claims(uuid, text[])', 'execute')
      and not has_function_privilege('authenticated', 'public.access_token_claims(uuid, text[])', 'execute'),
  'only the hook (service_role) computes claims');
select ok(not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = 'access_token_claims'
                         and pg_get_function_identity_arguments(p.oid) = 'p_user_id uuid'),
  'the one-argument claims function is gone, so the hook cannot skip the method');
select ok(not has_function_privilege('anon', 'public.assert_sign_in_ok()', 'execute'), 'anon has no assert_sign_in_ok');

select * from finish();
rollback;
