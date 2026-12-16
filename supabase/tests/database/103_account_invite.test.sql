-- G1 (user ruling 2026-12-16): begin_account_invite, step 1 of the
-- account-invite gateway. On the inviter's JWT it decides the inviter's live
-- role and scope, refuses the roles never created there, keeps the
-- per-inviter rate, says whether an account is needed, and stores no address.
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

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
  $$ select ('a1000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.m(n integer) returns uuid language sql immutable as
  $$ select ('a1080000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.k(n integer) returns uuid language sql immutable as
  $$ select ('a1090000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.t() returns uuid language sql immutable as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p() returns uuid language sql immutable as $$ select 'a1020000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.q() returns uuid language sql immutable as $$ select 'a1020000-0000-4000-8000-000000000002'::uuid $$;
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.u(integer), pg_temp.m(integer),
  pg_temp.k(integer), pg_temp.t(), pg_temp.p(), pg_temp.q() to authenticated;

-- TEAFAIR: zone Ekiti (ZSM 1) with territory P, zone Ondo (ZSM 9) with
-- territory Q. CSM 2, TM 5 (P), DSM 3 (P, reports to TM 5), DSA 4 (P, reports
-- to DSM 3), TENANT_ADMIN 6. 7 has a confirmed email and no membership; 8 an
-- unconfirmed one. 10 and 11 are the ZSM's and the CSM's rate fixtures.
set local session_replication_role = replica;
insert into auth.users (id, email, email_confirmed_at)
select pg_temp.u(n), 'g1-' || n || '@rtm.local', case when n = 8 then null else now() end from generate_series(1, 9) n;
insert into public.profiles (id, full_name, email)
select pg_temp.u(n), 'Person ' || n, 'g1-' || n || '@rtm.local' from generate_series(1, 9) n
on conflict (id) do nothing;
insert into public.zones (id, tenant_id, zone_name, state_code, zsm_id) values
  ('a1010000-0000-4000-8000-000000000001', pg_temp.t(), 'Ekiti', 'EK', pg_temp.u(1)),
  ('a1010000-0000-4000-8000-000000000002', pg_temp.t(), 'Ondo', 'ON', pg_temp.u(9));
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  (pg_temp.p(), pg_temp.t(), 'a1010000-0000-4000-8000-000000000001', 'Ado P'),
  (pg_temp.q(), pg_temp.t(), 'a1010000-0000-4000-8000-000000000002', 'Akure Q');
insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, status, is_primary, reports_to_id) values
  (pg_temp.m(1), pg_temp.t(), pg_temp.u(1), 'ZSM', null, 'ACTIVE', true, null),
  (pg_temp.m(9), pg_temp.t(), pg_temp.u(9), 'ZSM', null, 'ACTIVE', true, null),
  (pg_temp.m(2), pg_temp.t(), pg_temp.u(2), 'CLIENT_SERVICE_MANAGER', null, 'ACTIVE', true, null),
  (pg_temp.m(5), pg_temp.t(), pg_temp.u(5), 'TM', pg_temp.p(), 'ACTIVE', true, null),
  (pg_temp.m(3), pg_temp.t(), pg_temp.u(3), 'DSM', pg_temp.p(), 'ACTIVE', true, pg_temp.m(5)),
  (pg_temp.m(4), pg_temp.t(), pg_temp.u(4), 'DSA', pg_temp.p(), 'ACTIVE', true, pg_temp.m(3)),
  (pg_temp.m(6), pg_temp.t(), pg_temp.u(6), 'TENANT_ADMIN', null, 'ACTIVE', true, null);
insert into public.operational_states (state_code, app_enabled) values ('EK', true)
  on conflict (state_code) do update set app_enabled = true;
insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
values (pg_temp.t(), 'EK', true, false, gen_random_uuid())
  on conflict (tenant_id, state_code) do update set app_enabled = true;
set local session_replication_role = origin;
create temp table got (k text primary key, v jsonb);
grant all on got to authenticated;
create function pg_temp.g(p_k text) returns jsonb language sql as $$ select v from got where k = p_k $$;
grant execute on function pg_temp.g(text) to authenticated;

-- ── a ZSM, a new email ──────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(1), pg_temp.t());
insert into got select 'new', public.begin_account_invite(pg_temp.k(1), '  New.Rep@Example.com ', 'tenant_invite', 'DSA', pg_temp.p());
select is((pg_temp.g('new') ->> 'account_needed')::boolean, true, 'a new email needs an account');
select is((pg_temp.g('new') ->> 'invite_key')::uuid, md5(pg_temp.k(1)::text || ':account-invite')::uuid,
  'the invite key is derived from the request key');
select is(public.begin_account_invite(pg_temp.k(1), 'new.rep@example.com', 'TENANT_INVITE', 'DSA', pg_temp.p()),
  pg_temp.g('new'), 'a replay returns the first reply');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(1), 'new.rep@example.com', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  'TF002', null, 'the same key for another request is TF002');
select pg_temp.reset();
select is((select row(r.kind, r.role::text, r.account_needed, r.inviter_id, r.contact_digest)::text
             from public.account_invite_requests r where r.idempotency_key = pg_temp.k(1)),
  row('TENANT_INVITE', 'DSA', true, pg_temp.u(1),
      encode(extensions.digest('new.rep@example.com', 'sha256'), 'hex'))::text,
  'the request is logged with a digest of the address, never the address');
select is((select count(*)::int from public.audit_logs a
            where a.operation = 'begin_account_invite' and (a.after::text ilike '%example.com%' or a.before::text ilike '%example.com%')),
  0, 'the audit row carries no address');
select is((select count(*)::int from public.idempotency_logs l
            where l.key = pg_temp.k(1) and l.response::text ilike '%example.com%'), 0, 'nor does the stored reply');

-- ── existing, unconfirmed and phone contacts ────────────────────────────
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select is((public.begin_account_invite(pg_temp.k(2), 'g1-7@rtm.local', 'TENANT_INVITE', 'TM', pg_temp.p()) ->> 'account_needed')::boolean,
  false, 'a confirmed account needs none');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(3), 'g1-8@rtm.local', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  'P0001', 'that email belongs to an account that is not confirmed; ask Teafair support', 'an unconfirmed account is refused');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(4), '+2348011112222', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  'P0001', 'a new account needs an email address', 'a phone with no account cannot make one');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(5), 'not-an-email@', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  'P0001', 'enter a valid email address or phone number', 'a malformed email');

-- ── the roles never created here ────────────────────────────────────────
select throws_ok($$ select public.begin_account_invite(pg_temp.k(6), 'x1@example.com', 'TENANT_INVITE', 'TENANT_ADMIN') $$,
  '42501', null, 'a ZSM cannot create a TENANT_ADMIN');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(7), 'x1@example.com', 'TENANT_INVITE', 'ZSM') $$,
  '42501', null, 'nor a ZSM');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(8), 'x1@example.com', 'TENANT_INVITE', 'CLIENT_SERVICE_MANAGER') $$,
  '42501', null, 'nor a CSM');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(9), 'x1@example.com', 'TENANT_INVITE', 'LOGISTICS_MANAGER') $$,
  '42501', 'a ZSM creates accounts for field and depot staff only', 'nor tenant-wide staff');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(10), 'x1@example.com', 'TENANT_INVITE', 'RETAIL_SHOP_OWNER', pg_temp.p()) $$,
  '42501', 'a ZSM creates accounts for field and depot staff only', 'nor a shop owner');
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(11), 'x1@example.com', 'TENANT_INVITE', 'TENANT_ADMIN') $$,
  '42501', 'tenant administrators, client service managers and zone managers are never created through an account invitation',
  'a CSM cannot create a TENANT_ADMIN here either');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(12), 'x1@example.com', 'TENANT_INVITE', 'DSA', pg_temp.p()) $$,
  '42501', 'a client service manager creates accounts for logistics managers and finance officers only', 'nor field staff');
select is((public.begin_account_invite(pg_temp.k(13), 'fin@example.com', 'TENANT_INVITE', 'FINANCE_OFFICER') ->> 'account_needed')::boolean,
  true, 'a CSM creates a finance officer''s account');

-- ── scope ───────────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(14), 'x2@example.com', 'TENANT_INVITE', 'TM', pg_temp.q()) $$,
  '42501', 'a ZSM invites into territories of their own zone only', 'another ZSM''s territory');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(15), 'x2@example.com', 'TENANT_INVITE', 'DSA') $$,
  'P0001', 'DSA requires a territory', 'a DSA needs a territory');
select pg_temp.act(pg_temp.u(6), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(16), 'x2@example.com', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  '42501', null, 'a TENANT_ADMIN is refused');
select pg_temp.act(pg_temp.u(5), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(17), 'x2@example.com', 'TENANT_INVITE', 'DSA', pg_temp.p()) $$,
  '42501', null, 'a TM is refused');

-- ── premise retailers ───────────────────────────────────────────────────
select pg_temp.act(pg_temp.u(4), pg_temp.t());
select is((public.begin_account_invite(pg_temp.k(18), 'kiosk@example.com', 'PREMISE_RETAILER') ->> 'account_needed')::boolean,
  true, 'a DSA starts a premise retailer''s account');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(19), 'x3@example.com', 'PREMISE_RETAILER', null, null, null, pg_temp.m(3)) $$,
  '42501', 'a DSA registers retailers for themselves', 'a DSA names no other DSA');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(20), 'x3@example.com', 'PREMISE_RETAILER', 'DSA') $$,
  'P0001', 'a premise registration creates a premise retailer only', 'a premise registration makes no other role');
select throws_ok($$ select public.begin_account_invite(pg_temp.k(21), 'x3@example.com', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  '42501', 'a DSA or DSM registers premise retailers only', 'a DSA invites no staff');
select pg_temp.act(pg_temp.u(3), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(22), 'x3@example.com', 'PREMISE_RETAILER') $$,
  'P0001', 'choose the DSA who will supervise this retailer', 'a DSM names the DSA');
select is((public.begin_account_invite(pg_temp.k(23), 'kiosk2@example.com', 'PREMISE_RETAILER', null, null, null, pg_temp.m(4))
             ->> 'account_needed')::boolean, true, 'a DSM for a DSA of its team');

-- ── the rate ────────────────────────────────────────────────────────────
select pg_temp.reset();
insert into public.account_invite_requests (tenant_id, inviter_member_id, inviter_id, idempotency_key, kind, role,
                                            contact_digest, account_needed, created_at)
select pg_temp.t(), pg_temp.m(1), pg_temp.u(1), gen_random_uuid(), 'TENANT_INVITE', 'TM', repeat('a', 64), true,
       now() - interval '5 minutes'
  from generate_series(1, 9);  -- with k(1), ten in the hour
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(24), 'x4@example.com', 'TENANT_INVITE', 'TM', pg_temp.p()) $$,
  'TF003', 'you have created the most new accounts allowed for now; try again later', 'the eleventh new account in an hour is TF003');
select is((public.begin_account_invite(pg_temp.k(25), 'g1-7@rtm.local', 'TENANT_INVITE', 'TM', pg_temp.p()) ->> 'account_needed')::boolean,
  false, 'an existing account is not counted and still goes through');
select pg_temp.reset();
insert into public.account_invite_requests (tenant_id, inviter_member_id, inviter_id, idempotency_key, kind, role,
                                            contact_digest, account_needed, created_at)
select pg_temp.t(), pg_temp.m(2), pg_temp.u(2), gen_random_uuid(), 'TENANT_INVITE', 'FINANCE_OFFICER', repeat('b', 64), true,
       now() - interval '3 hours'
  from generate_series(1, 29);  -- with k(13), thirty in the day
select pg_temp.act(pg_temp.u(2), pg_temp.t());
select throws_ok($$ select public.begin_account_invite(pg_temp.k(26), 'x5@example.com', 'TENANT_INVITE', 'LOGISTICS_MANAGER') $$,
  'TF003', null, 'the thirty-first in a day is TF003');

-- ── the whole path: the account, then the invite on the derived key ─────
select pg_temp.reset();
insert into auth.users (id, email, email_confirmed_at) values (pg_temp.u(20), 'new.rep@example.com', now());
select pg_temp.act(pg_temp.u(1), pg_temp.t());
insert into got select 'inv', public.invite_tenant_user((pg_temp.g('new') ->> 'invite_key')::uuid, 'new.rep@example.com',
                                                       'DSA', pg_temp.p(), pg_temp.m(3));
select is(pg_temp.g('inv') ->> 'status', 'INVITED', 'the new account is invited on the derived key');
select pg_temp.reset();
select is((select row(tu.profile_id, tu.role::text)::text from public.tenant_users tu
            where tu.id = (pg_temp.g('inv') ->> 'tenant_user_id')::uuid),
  row(pg_temp.u(20), 'DSA')::text, 'as the DSA the ZSM asked for');

-- ── no reader, no anonymous caller ──────────────────────────────────────
select pg_temp.act(pg_temp.u(1), pg_temp.t());
select throws_ok($$ select count(*) from public.account_invite_requests $$, '42501', null,
  'no API role reads the request log');
select pg_temp.reset();
select ok(not has_function_privilege('anon', 'public.begin_account_invite(uuid, text, text, public.tenant_role_enum, uuid, uuid, uuid)', 'execute'),
  'anon cannot call it');
select ok(not has_function_privilege('authenticated', 'public.account_invite_limits()', 'execute'),
  'the limits are internal');

select * from finish();
rollback;
