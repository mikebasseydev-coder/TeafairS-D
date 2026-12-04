-- Slice B5 (user go-ahead and rulings 2026-12-04): the chat reads behind the
-- app's composer and the offline queue's guarantees on the chat writes.
-- get_chat_inbox and get_chat_thread keep to the JWT tenant even for a
-- person in TEAFAIR and SUREACH (my_chat_channel_ids spans both), check the
-- live membership and the chat roles, and give names, never contacts. The
-- queue's server side: a replayed key returns the first answer and writes
-- once, a key reused for another body is TF002, a room in another tenant is
-- 42501 for the write as for the read.
begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

-- ── fixtures (as postgres) ──────────────────────────────────────────────
-- T1 = TEAFAIR, T2 = SUREACH (seeded)
-- T1: zone Ekiti (ZSM 01), territory Ikeja (TM 02, DSA 03, DSA 06), ZSA 04,
--     DISABLED TM 05 (territory Epe)
-- T2: zone Ekiti (ZSM 14), territory Ikeja B: 02 is also its TM (not primary)
create function pg_temp.t1() returns uuid language sql as $$ select '7eaf0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.t2() returns uuid language sql as $$ select '5eac0000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.p(n int) returns uuid language sql as $$ select ('23000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.tu(n int) returns uuid language sql as $$ select ('53000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.terr(n int) returns uuid language sql as $$ select ('43000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid $$;

insert into auth.users (id, phone, phone_confirmed_at, email, email_confirmed_at)
select pg_temp.p(n), '234830000' || lpad(n::text, 4, '0'), now(), 'b5-' || n || '@chat.test', now()
  from generate_series(1, 14) n;
update public.profiles set full_name = case id
  when pg_temp.p(1) then 'Zainab Zsm' when pg_temp.p(2) then 'Tunde Tm' when pg_temp.p(3) then 'Dayo Dsa'
  when pg_temp.p(6) then 'Ada Dsa' else 'Someone' end
 where id in (select pg_temp.p(n) from generate_series(1, 14) n);

insert into public.zones (id, tenant_id, zone_name, state_code) values
  ('33000000-0000-0000-0000-000000000001', pg_temp.t1(), 'Ekiti', 'EK'),
  ('33000000-0000-0000-0000-000000000011', pg_temp.t2(), 'Ekiti', 'EK');
insert into public.territories (id, tenant_id, zone_id, territory_name) values
  (pg_temp.terr(1),  pg_temp.t1(), '33000000-0000-0000-0000-000000000001', 'Ikeja'),
  (pg_temp.terr(2),  pg_temp.t1(), '33000000-0000-0000-0000-000000000001', 'Epe'),
  (pg_temp.terr(11), pg_temp.t2(), '33000000-0000-0000-0000-000000000011', 'Ikeja B');
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(1),  pg_temp.t1(), pg_temp.p(1),  'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(2),  pg_temp.t1(), pg_temp.p(2),  'TM',  null, pg_temp.terr(1), null, 'ACTIVE', true),
  (pg_temp.tu(5),  pg_temp.t1(), pg_temp.p(5),  'TM',  null, pg_temp.terr(2), null, 'DISABLED', true),
  (pg_temp.tu(14), pg_temp.t2(), pg_temp.p(14), 'ZSM', null, null, null, 'ACTIVE', true),
  (pg_temp.tu(12), pg_temp.t2(), pg_temp.p(2),  'TM',  null, pg_temp.terr(11), null, 'ACTIVE', false);
update public.zones set zsm_id = pg_temp.p(1)  where id = '33000000-0000-0000-0000-000000000001';
update public.zones set zsm_id = pg_temp.p(14) where id = '33000000-0000-0000-0000-000000000011';
insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, territory_id, reports_to_id, status, is_primary) values
  (pg_temp.tu(3), pg_temp.t1(), pg_temp.p(3), 'DSA', null, pg_temp.terr(1), pg_temp.tu(2), 'ACTIVE', true),
  (pg_temp.tu(6), pg_temp.t1(), pg_temp.p(6), 'DSA', null, pg_temp.terr(1), pg_temp.tu(2), 'ACTIVE', true),
  (pg_temp.tu(4), pg_temp.t1(), pg_temp.p(4), 'ZSA', '33000000-0000-0000-0000-000000000001', null, pg_temp.tu(1), 'ACTIVE', true);

create function pg_temp.room(p_tenant uuid, p_terr uuid) returns uuid language sql as $$
  select id from public.chat_channels where tenant_id = p_tenant and channel_type = 'TERRITORY' and territory_id = p_terr $$;
create function pg_temp.news(p_tenant uuid) returns uuid language sql as $$
  select id from public.chat_channels where tenant_id = p_tenant and channel_type = 'ANNOUNCEMENT' $$;

create function pg_temp.act_as(p_user uuid, p_tenant uuid) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object(
           'sub', p_user, 'role', 'authenticated',
           'app_metadata', json_build_object('active_tenant_id', p_tenant))::text, true);
$$;
grant execute on function pg_temp.act_as(uuid, uuid), pg_temp.p(int), pg_temp.t1(), pg_temp.t2(),
  pg_temp.terr(int), pg_temp.room(uuid, uuid), pg_temp.news(uuid) to authenticated;
-- the ids, read as postgres (the helpers above read chat_channels as the caller, under RLS)
create table pg_temp.ids as
  select pg_temp.room(pg_temp.t1(), pg_temp.terr(1)) as ikeja,
         pg_temp.room(pg_temp.t2(), pg_temp.terr(11)) as ikeja_b,
         pg_temp.news(pg_temp.t1()) as news1;
grant select on pg_temp.ids to authenticated;
create table pg_temp.r (k text primary key, v jsonb);
grant all on pg_temp.r to authenticated;

-- ── a message to read: Dayo (DSA) posts in Ikeja ───────────────────────
select pg_temp.act_as(pg_temp.p(3), pg_temp.t1());
select ok(public.post_chat_message('b5000000-0000-4000-8000-000000000001', (select ikeja from pg_temp.ids), 'Stock came in at Allen') ? 'message_id',
          'a DSA posts in their territory room');

-- ── the inbox keeps to the active tenant ───────────────────────────────
select pg_temp.act_as(pg_temp.p(2), pg_temp.t1());
insert into pg_temp.r values ('tm-t1', public.get_chat_inbox());
select ok((select count(*) from public.my_chat_channel_ids() c join public.chat_channels ch on ch.id = c
            where ch.tenant_id = pg_temp.t2()) > 0,
          'the gap B5 closes: my_chat_channel_ids() reaches SUREACH rooms for a TEAFAIR session');
select is((select count(*)::int from jsonb_array_elements((select v from pg_temp.r where k = 'tm-t1') -> 'channels') c
            where (c ->> 'channel_id')::uuid in (select id from public.chat_channels where tenant_id = pg_temp.t2())),
          0, 'the inbox lists no SUREACH room while TEAFAIR is active');
select ok((select v from pg_temp.r where k = 'tm-t1') -> 'channels' @> '[{"title":"Ikeja territory","kind":"TERRITORY"}]'
          and (select v from pg_temp.r where k = 'tm-t1') -> 'channels' @> '[{"title":"Ekiti zone","kind":"ZONE"}]'
          and (select v from pg_temp.r where k = 'tm-t1') -> 'channels' @> '[{"title":"Announcements","kind":"ANNOUNCEMENT"}]',
          'the TM sees their territory room, their zone room and the announcements, by name');
select is((select (c ->> 'unread')::int from jsonb_array_elements((select v from pg_temp.r where k = 'tm-t1') -> 'channels') c
            where c ->> 'title' = 'Ikeja territory'), 1, 'one unread message in Ikeja');
select is((select (c ->> 'can_post')::boolean from jsonb_array_elements((select v from pg_temp.r where k = 'tm-t1') -> 'channels') c
            where c ->> 'kind' = 'ANNOUNCEMENT'), false, 'a TM may not post announcements');
select is((select c ->> 'title' from jsonb_array_elements((select v from pg_temp.r where k = 'tm-t1') -> 'channels') c limit 1),
          'Ikeja territory', 'the room with the newest message comes first');
select ok((select v::text from pg_temp.r where k = 'tm-t1') !~ '2348300|@chat\.test',
          'no phone number or email in the inbox');

select pg_temp.act_as(pg_temp.p(2), pg_temp.t2());
insert into pg_temp.r values ('tm-t2', public.get_chat_inbox());
select ok((select v from pg_temp.r where k = 'tm-t2') -> 'channels' @> '[{"title":"Ikeja B territory"}]', 'switched to SUREACH: the SUREACH room');
select is((select count(*)::int from jsonb_array_elements((select v from pg_temp.r where k = 'tm-t2') -> 'channels') c
            where (c ->> 'channel_id')::uuid in (select id from public.chat_channels where tenant_id = pg_temp.t1())),
          0, 'and no TEAFAIR room');

-- ── the thread ──────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(2), pg_temp.t1());
insert into pg_temp.r values ('thread', public.get_chat_thread((select ikeja from pg_temp.ids)));
select is(jsonb_array_length((select v from pg_temp.r where k = 'thread') -> 'messages'), 1, 'the thread holds the message');
select is((select v from pg_temp.r where k = 'thread') #>> '{messages,0,sender}', 'Dayo Dsa', 'with the sender''s name');
select is((select v from pg_temp.r where k = 'thread') #>> '{messages,0,body}', 'Stock came in at Allen', 'and the body');
select is(((select v from pg_temp.r where k = 'thread') #>> '{messages,0,mine}')::boolean, false, 'not the reader''s own');
select is((select v from pg_temp.r where k = 'thread') ->> 'can_post', 'true', 'the TM may post in Ikeja');
select ok((select v::text from pg_temp.r where k = 'thread') !~ '2348300|@chat\.test|23000000-',
          'no phone, email or profile id in the thread');
select throws_ok(format('select public.get_chat_thread(%L)', (select ikeja_b from pg_temp.ids)), '42501', 'channel not found',
                 'the SUREACH room is refused while TEAFAIR is active, though the TM belongs there too');
select throws_ok(format('select public.post_chat_message(%L, %L, %L)', 'b5000000-0000-4000-8000-000000000009',
                        (select ikeja_b from pg_temp.ids), 'wrong tenant'), '42501', 'channel not found',
                 'and so is a queued post to it');

-- ── the queue's server guarantees ──────────────────────────────────────
select is(public.post_chat_message('b5000000-0000-4000-8000-000000000002', (select ikeja from pg_temp.ids), 'Sent twice?'),
          public.post_chat_message('b5000000-0000-4000-8000-000000000002', (select ikeja from pg_temp.ids), 'Sent twice?'),
          'a resent key returns the first answer');
select is((select count(*)::int from public.chat_messages where body = 'Sent twice?'), 1, 'and writes one message');
select throws_ok($$select public.post_chat_message('b5000000-0000-4000-8000-000000000002', (select ikeja from pg_temp.ids), 'edited')$$,
                 'TF002', null, 'the same key with another body is TF002 (edit and resend takes a new key)');
select is(public.mark_chat_read('b5000000-0000-4000-8000-000000000003', (select ikeja from pg_temp.ids), now()),
          public.mark_chat_read('b5000000-0000-4000-8000-000000000003', (select ikeja from pg_temp.ids), now()),
          'a resent mark-read returns the first answer');
insert into pg_temp.r values ('tm-read', public.get_chat_inbox());
select is((select (c ->> 'unread')::int from jsonb_array_elements((select v from pg_temp.r where k = 'tm-read') -> 'channels') c
            where c ->> 'title' = 'Ikeja territory'), 0, 'read: nothing unread');
insert into pg_temp.r values ('thread2', public.get_chat_thread((select ikeja from pg_temp.ids), 1));
select is(jsonb_array_length((select v from pg_temp.r where k = 'thread2') -> 'messages'), 1, 'a limit of 1 gives one message');
select is((select v from pg_temp.r where k = 'thread2') #>> '{messages,0,body}', 'Sent twice?', 'the newest');
select is(((select v from pg_temp.r where k = 'thread2') #>> '{messages,0,mine}')::boolean, true, 'the reader''s own');
select is(jsonb_array_length(public.get_chat_thread((select ikeja from pg_temp.ids), 0) -> 'messages'), 1, 'a limit of 0 is read as 1');
select is(jsonb_array_length(public.get_chat_thread((select ikeja from pg_temp.ids), 5000) -> 'messages'), 2, 'a huge limit is capped (two exist)');

-- a moderator hid the first message: no body
reset role;
update public.chat_messages set hidden_at = now(), hidden_by = pg_temp.p(1), body = '[removed]' where body = 'Stock came in at Allen';
select pg_temp.act_as(pg_temp.p(2), pg_temp.t1());
select ok((public.get_chat_thread((select ikeja from pg_temp.ids)) -> 'messages' -> 0) @> '{"hidden": true, "body": null}',
          'a hidden message has no body');

-- ── who may read ────────────────────────────────────────────────────────
select pg_temp.act_as(pg_temp.p(1), pg_temp.t1());
select is((select (c ->> 'can_post')::boolean from jsonb_array_elements(public.get_chat_inbox() -> 'channels') c
            where c ->> 'kind' = 'ANNOUNCEMENT'), true, 'the ZSM may post announcements');
select pg_temp.act_as(pg_temp.p(4), pg_temp.t1());
select throws_ok($$select public.get_chat_inbox()$$, '42501', null, 'a ZSA has no chat');
select pg_temp.act_as(pg_temp.p(5), pg_temp.t1());
select throws_ok($$select public.get_chat_inbox()$$, '42501', null, 'a DISABLED TM is refused (live membership)');
select pg_temp.act_as(pg_temp.p(3), pg_temp.t2());
select throws_ok(format('select public.get_chat_thread(%L)', (select ikeja from pg_temp.ids)), '42501', null,
                 'a claim to a tenant one is not in is refused');

-- ── grants and shape ────────────────────────────────────────────────────
reset role;
select ok(has_function_privilege('authenticated', 'public.get_chat_inbox()', 'execute')
          and has_function_privilege('authenticated', 'public.get_chat_thread(uuid, integer)', 'execute'), 'the app may call both');
select ok(not has_function_privilege('anon', 'public.get_chat_inbox()', 'execute')
          and not has_function_privilege('anon', 'public.get_chat_thread(uuid, integer)', 'execute'), 'anon may not');
select ok((select bool_and(prosecdef and proconfig @> array['search_path=public, pg_temp']) from pg_proc
            where oid in ('public.get_chat_inbox()'::regprocedure, 'public.get_chat_thread(uuid, integer)'::regprocedure)),
          'SECURITY DEFINER with a pinned search_path');

select * from finish();
rollback;
