-- Slice B6 (user go-ahead 2026-12-05): the manager account and the Action
-- Inbox. get_manager_account (scope per role, footprint, unread, no phone),
-- get_monvelo_pending_decisions (counts per role), get_my_inbox (the active
-- tenant only, the caller only, safe payload), mark_notifications_read (own
-- rows only, idempotent), update_my_display_name (validation, audit), the
-- DELIVERY_LOCKED notice, realtime, grants and the domain boundary.
begin;
create extension if not exists pgtap with schema extensions;

select plan(49);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: 01 ZSM (Ekiti) · 03 TM (Ikeja) · 04 ASA (Ikeja/Allen) · 05 ASA (Opebi)
--     07 DSA (Ikeja) · 08 POS agent (Ikeja) · 09 invited ASA (Opebi)
-- T2: 14 ZSM; person 03 is also a T2 TM (the same person in two tenants)
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('b6000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('b6100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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
grant execute on function pg_temp.act(uuid, uuid), pg_temp.reset(), pg_temp.p(int), pg_temp.t1(), pg_temp.t2()
  to authenticated;

insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at)
select pg_temp.p(n), '234810066' || lpad(n::text, 4, '0'), now(), 'b6-' || n || '@rtm.local', now()
  from generate_series(1, 15) n;
update public.profiles set full_name = 'Person ' || right(id::text, 2) where id::text like 'b6000000-%';

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('b6200000-0000-4000-8000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('b6200000-0000-4000-8000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  ('b6300000-0000-4000-8000-000000000001', pg_temp.t1(), 'b6200000-0000-4000-8000-000000000001', 'Ikeja'),
  ('b6300000-0000-4000-8000-000000000002', pg_temp.t1(), 'b6200000-0000-4000-8000-000000000001', 'Ikorodu'),
  ('b6300000-0000-4000-8000-000000000011', pg_temp.t2(), 'b6200000-0000-4000-8000-000000000011', 'Ikeja B');
insert into public.areas (id, tenant_id, territory_id, area_name) values
  ('b6400000-0000-4000-8000-000000000001', pg_temp.t1(), 'b6300000-0000-4000-8000-000000000001', 'Allen'),
  ('b6400000-0000-4000-8000-000000000002', pg_temp.t1(), 'b6300000-0000-4000-8000-000000000001', 'Opebi');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1), pg_temp.t1(), pg_temp.p(1), 'ZSM', null, null, null, null, 'ACTIVE', true),
  (pg_temp.tu(3), pg_temp.t1(), pg_temp.p(3), 'TM', null, 'b6300000-0000-4000-8000-000000000001', null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(1) where id = 'b6200000-0000-4000-8000-000000000001';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(4), pg_temp.t1(), pg_temp.p(4), 'ASA', null, 'b6300000-0000-4000-8000-000000000001', 'b6400000-0000-4000-8000-000000000001', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(5), pg_temp.t1(), pg_temp.p(5), 'ASA', null, 'b6300000-0000-4000-8000-000000000001', 'b6400000-0000-4000-8000-000000000002', pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(7), pg_temp.t1(), pg_temp.p(7), 'DSA', null, 'b6300000-0000-4000-8000-000000000001', null, pg_temp.tu(3), 'ACTIVE', true),
  (pg_temp.tu(8), pg_temp.t1(), pg_temp.p(8), 'POS_AGENT', null, 'b6300000-0000-4000-8000-000000000001', null, null, 'ACTIVE', true),
  (pg_temp.tu(9), pg_temp.t1(), pg_temp.p(9), 'ASA', null, 'b6300000-0000-4000-8000-000000000001', 'b6400000-0000-4000-8000-000000000002', pg_temp.tu(3), 'INVITED', true);
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(14), pg_temp.t2(), pg_temp.p(14), 'ZSM', null, null, null, null, 'ACTIVE', true);
update public.zones set zsm_id = pg_temp.p(14) where id = 'b6200000-0000-4000-8000-000000000011';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, area_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(13), pg_temp.t2(), pg_temp.p(3), 'TM', null, 'b6300000-0000-4000-8000-000000000011', null, null, 'ACTIVE', false);

-- shops: two in Ikeja, one in Ikorodu (T1); one in T2
insert into public.retail_shops (id, shop_name, contact_phone, density_category, location) values
  ('b6500000-0000-4000-8000-000000000001', 'Secret Shop One', '+2348077766001', 'MARKET_SQUARE', pg_temp.pt(3.35, 6.60)),
  ('b6500000-0000-4000-8000-000000000002', 'Secret Shop Two', '+2348077766002', 'MARKET_SQUARE', pg_temp.pt(3.36, 6.61)),
  ('b6500000-0000-4000-8000-000000000003', 'Secret Shop Three', '+2348077766003', 'SUBURBAN', pg_temp.pt(3.50, 6.62)),
  ('b6500000-0000-4000-8000-000000000004', 'Secret Shop Four', '+2348077766004', 'SUBURBAN', pg_temp.pt(3.37, 6.63));
insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by) values
  (pg_temp.t1(), 'b6500000-0000-4000-8000-000000000001', 'b6300000-0000-4000-8000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), 'b6500000-0000-4000-8000-000000000002', 'b6300000-0000-4000-8000-000000000001', pg_temp.p(1)),
  (pg_temp.t1(), 'b6500000-0000-4000-8000-000000000003', 'b6300000-0000-4000-8000-000000000002', pg_temp.p(1)),
  (pg_temp.t2(), 'b6500000-0000-4000-8000-000000000004', 'b6300000-0000-4000-8000-000000000011', pg_temp.p(14));

-- notifications for person 03 (the TM): two unread in T1, one read in T1,
-- one in T2, one tenant-null; one unread for person 01 in T1
insert into public.notifications (id, tenant_id, user_id, kind, title, body, payload, read_at, created_at) values
  ('b6600000-0000-4000-8000-000000000001', pg_temp.t1(), pg_temp.p(3), 'MONVELO_HOLD', 'Monvelo claim held for you', 'Request MV-B6 held.',
   jsonb_build_object('hold_id', gen_random_uuid(), 'financing_reference', 'MV-B6AAAAAA', 'expires_at', now() + interval '10 minutes',
                      'customer_phone', '+2348099990001'), null, now() - interval '1 minute'),
  ('b6600000-0000-4000-8000-000000000002', pg_temp.t1(), pg_temp.p(3), 'SUPPORT_TICKET_ACTIVITY', 'New support message', 'Ticket TK-B6 needs a reply.',
   jsonb_build_object('ticket_id', gen_random_uuid(), 'public_reference', 'TK-B6AAAA'), null, now() - interval '2 minutes'),
  ('b6600000-0000-4000-8000-000000000003', pg_temp.t1(), pg_temp.p(3), 'WEB_ORDER_PAID', 'Web order paid', 'Order TF-B6 is paid.',
   jsonb_build_object('order_id', gen_random_uuid(), 'public_reference', 'TF-B6AAAA'), now(), now() - interval '3 minutes'),
  ('b6600000-0000-4000-8000-000000000004', pg_temp.t2(), pg_temp.p(3), 'CHAT_MESSAGE', 'New message', 'You have a new message.', '{}', null, now()),
  ('b6600000-0000-4000-8000-000000000005', null, pg_temp.p(3), 'MONVELO_HOLD_DECIDED', 'Hold decided', 'x', '{}', null, now()),
  ('b6600000-0000-4000-8000-000000000006', pg_temp.t1(), pg_temp.p(1), 'TENANT_INVITE', 'Invited', 'x', '{}', null, now());

-- a request awaiting the Ikeja TM's approval, and one in Ikorodu
set local session_replication_role = replica;
insert into public.monvelo_financings
  (tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal, outstanding,
   late_charge_amount, supply_date, approval_required, status) values
  (pg_temp.t1(), 'MV-B6AAAAA3', gen_random_uuid(), gen_random_uuid(), 'b6400000-0000-4000-8000-000000000001',
   'b6300000-0000-4000-8000-000000000001', pg_temp.p(4), 10000, 0, 0, current_date + 1, true, 'AWAITING_APPROVAL'),
  (pg_temp.t1(), 'MV-B6AAAAA4', gen_random_uuid(), gen_random_uuid(), 'b6400000-0000-4000-8000-000000000002',
   'b6300000-0000-4000-8000-000000000002', pg_temp.p(5), 10000, 0, 0, current_date + 1, true, 'AWAITING_APPROVAL');
set local session_replication_role = origin;

-- ── get_manager_account ─────────────────────────────────────────────────
select pg_temp.act(pg_temp.p(1), pg_temp.t1());
select is(public.get_manager_account() ->> 'role', 'ZSM', 'ZSM: role');
select is(public.get_manager_account() -> 'scope', '{"kind": "zones", "labels": ["Ekiti"], "territories": 2}'::jsonb,
  'ZSM: the zones they cover, by name, and their territories');
select is(public.get_manager_account() #>> '{footprint,shops}', '3', 'ZSM: every shop of their zone, not the other tenant''s');
select is(public.get_manager_account() #>> '{footprint,pos_agents}', '1', 'ZSM: the active POS agents of their zone');
select is(public.get_manager_account() #> '{footprint,team}', '{"active": 4, "invited": 1}'::jsonb,
  'ZSM: the team of their zone (TM, two ASAs, DSA active; one ASA invited), never POS agents or themselves');
select is(public.get_manager_account() -> 'tenant', jsonb_build_object('name', (select name from public.tenants where id = pg_temp.t1()), 'code', 'TEAFAIR'),
  'the active tenant by name and code');
select is(public.get_manager_account() #>> '{inbox,unread}', '1', 'ZSM: their own unread only');

select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select is(public.get_manager_account() -> 'scope', '{"kind": "territory", "labels": ["Ikeja"], "territories": 1}'::jsonb, 'TM: their territory');
select is(public.get_manager_account() #>> '{footprint,shops}', '2', 'TM: the shops of their territory');
select is(public.get_manager_account() #> '{footprint,team}', '{"active": 3, "invited": 1}'::jsonb,
  'TM: the members of their territory (two ASAs and the DSA active, one ASA invited)');
select is(public.get_manager_account() #>> '{inbox,unread}', '2', 'TM: unread in the active tenant only, tenant-null rows excluded');
select is(public.get_manager_account() -> 'person', '{"full_name": "Person 03", "email": "b6-3@rtm.local"}'::jsonb,
  'the person: their own name and email');
select ok(public.get_manager_account()::text !~ '2348100660' and public.get_manager_account()::text !~ '\+234',
  'no phone number anywhere in the reply');

select pg_temp.act(pg_temp.p(3), pg_temp.t2());
select is(public.get_manager_account() -> 'scope', '{"kind": "territory", "labels": ["Ikeja B"], "territories": 1}'::jsonb,
  'the same person in SUREACH sees SUREACH''s territory');
select is(public.get_manager_account() #>> '{footprint,shops}', '1', 'and SUREACH''s shops only');
select is(public.get_manager_account() #>> '{inbox,unread}', '1', 'and SUREACH''s unread only');

select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is(public.get_manager_account() -> 'scope', '{"kind": "area", "labels": ["Allen, Ikeja"], "territories": 1}'::jsonb,
  'ASA: their area and its territory');
select is(public.get_manager_account() #>> '{footprint,shops}', '2', 'ASA: the shops of their area''s territory');
select is(public.get_manager_account() #> '{footprint,team}', '{"active": 0, "invited": 0}'::jsonb,
  'ASA: only people who report to them (none)');

select pg_temp.act(pg_temp.p(7), pg_temp.t1());
select throws_ok('select public.get_manager_account()', '42501', null, 'a DSA has no manager account');
select pg_temp.act(pg_temp.p(1), pg_temp.t2());
select throws_ok('select public.get_manager_account()', '42501', null, 'no membership in the claimed tenant: refused');

-- ── get_monvelo_pending_decisions ───────────────────────────────────────
select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select is(public.get_monvelo_pending_decisions(), '{"kind": "approvals", "to_decide": 1, "watching": 0}'::jsonb,
  'TM: requests awaiting their approval in their territory only');
select pg_temp.act(pg_temp.p(4), pg_temp.t1());
select is(public.get_monvelo_pending_decisions(), '{"kind": "holds", "to_decide": 0, "watching": 0}'::jsonb, 'ASA: holds (none held)');
select pg_temp.act(pg_temp.p(1), pg_temp.t1());
select is(public.get_monvelo_pending_decisions() ->> 'kind', 'holds', 'ZSM: holds');
select pg_temp.act(pg_temp.p(7), pg_temp.t1());
select throws_ok('select public.get_monvelo_pending_decisions()', '42501', null, 'a DSA gets no Monvelo count');

-- ── get_my_inbox ────────────────────────────────────────────────────────
select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select is(jsonb_array_length(public.get_my_inbox() -> 'items'), 3, 'the inbox: my three T1 rows; not T2, not tenant-null, not another person''s');
select is((select jsonb_agg(i ->> 'category' order by i ->> 'id') from jsonb_array_elements(public.get_my_inbox() -> 'items') i),
  '["monvelo", "support", "delivery"]'::jsonb, 'each row has its category');
select is(public.get_my_inbox() #>> '{items,0,id}', 'b6600000-0000-4000-8000-000000000001', 'newest first');
select is(public.get_my_inbox() #>> '{items,0,reference}', 'MV-B6AAAAAA', 'a hold shows its financing reference');
select ok(public.get_my_inbox()::text !~ '2348099990001', 'a payload''s other keys (a phone) never leave the database');
select ok(not (public.get_my_inbox() #> '{items,0}' ? 'payload'), 'no raw payload');
select is(public.get_my_inbox() ->> 'unread', '2', 'the unread count');
select is(jsonb_array_length(public.get_my_inbox(1) -> 'items'), 1, 'the limit is honoured');
select is(jsonb_array_length(public.get_my_inbox(0) -> 'items'), 1, 'a limit below 1 is clamped to 1');

-- ── mark_notifications_read ─────────────────────────────────────────────
select is(public.mark_notifications_read('b6700000-0000-4000-8000-000000000001',
  array['b6600000-0000-4000-8000-000000000001', 'b6600000-0000-4000-8000-000000000006']::uuid[]) ->> 'marked', '1',
  'marks my row; another person''s id is skipped');
select is(public.mark_notifications_read('b6700000-0000-4000-8000-000000000001',
  array['b6600000-0000-4000-8000-000000000001', 'b6600000-0000-4000-8000-000000000006']::uuid[]) ->> 'marked', '1',
  'a replay returns the first answer');
select is(public.mark_notifications_read('b6700000-0000-4000-8000-000000000002') ->> 'marked', '1', 'all: the one left in T1');
select pg_temp.reset();
select is((select count(*)::int from public.notifications where user_id = pg_temp.p(3) and read_at is null), 2,
  'the T2 row and the tenant-null row stay unread');
select ok((select read_at is null from public.notifications where id = 'b6600000-0000-4000-8000-000000000006'),
  'another person''s row is untouched');

-- ── update_my_display_name ──────────────────────────────────────────────
select pg_temp.act(pg_temp.p(3), pg_temp.t1());
select is(public.update_my_display_name('b6700000-0000-4000-8000-000000000003', '  Ada   Obi ') ->> 'full_name', 'Ada Obi',
  'the name, trimmed and single-spaced');
select throws_ok($$select public.update_my_display_name('b6700000-0000-4000-8000-000000000004', 'Ada 0803')$$, 'P0001',
  'a name has no digits or @', 'no digits in a name');
select throws_ok($$select public.update_my_display_name('b6700000-0000-4000-8000-000000000005', 'A')$$, 'P0001',
  'a name is 2 to 80 characters', 'too short');
select pg_temp.reset();
select is((select full_name from public.profiles where id = pg_temp.p(3)), 'Ada Obi', 'stored on the profile');
select is((select count(*)::int from public.audit_logs where operation = 'update_my_display_name'
             and idempotency_key = 'b6700000-0000-4000-8000-000000000003'), 1, 'audited once');

-- ── DELIVERY_LOCKED ─────────────────────────────────────────────────────
set local session_replication_role = replica;
insert into public.orders (id, tenant_id, channel, teafair_agent_id, total_amount, status, payment_route, public_reference,
                           territory_id, fulfilment_warehouse_id, created_at, delivery_lga_id, policy_version_tag, policy_accepted_at)
values ('b6800000-0000-4000-8000-000000000001', pg_temp.t1(), 'ONLINE', pg_temp.p(7), 5000, 'IN_TRANSIT', 'PAYSTACK_WEB',
        'TF-B6X0CK', 'b6300000-0000-4000-8000-000000000001', gen_random_uuid(), now(), md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now());
insert into public.order_fulfilments (order_id, tenant_id, dispatched_by, delivery_pin_hash)
values ('b6800000-0000-4000-8000-000000000001', pg_temp.t1(), pg_temp.p(1), extensions.crypt('4821', extensions.gen_salt('bf')));
set local session_replication_role = origin;
update public.order_fulfilments set pin_lifetime_failures = 10, pin_zsm_lock = true
 where order_id = 'b6800000-0000-4000-8000-000000000001';
select is((select array_agg(user_id order by user_id) from public.notifications
            where kind = 'DELIVERY_LOCKED' and payload ->> 'public_reference' = 'TF-B6X0CK'),
  array[pg_temp.p(1), pg_temp.p(3)], 'a ZSM lock tells the covering ZSM and the territory''s TM');
update public.order_fulfilments set pin_failed_attempts = 1 where order_id = 'b6800000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.notifications where kind = 'DELIVERY_LOCKED' and payload ->> 'public_reference' = 'TF-B6X0CK'),
  2, 'once: a later update of a locked code sends nothing more');

-- ── grants, realtime, boundary ──────────────────────────────────────────
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications'),
  'notifications is published to realtime (RLS limits each event to its recipient)');
select ok(not has_function_privilege('anon', 'public.get_my_inbox(integer)', 'execute')
          and not has_function_privilege('authenticated', 'public.notification_category(text)', 'execute')
          and not has_function_privilege('authenticated', 'public.order_fulfilments_notify_zsm_lock()', 'execute'),
  'anon reads nothing; the helpers are internal');
select ok((select prosrc !~ 'monvelo_' from pg_proc where oid = 'public.get_manager_account()'::regprocedure),
  'the RTM account read touches no Monvelo table (A6 §15)');

select * from finish();
rollback;
