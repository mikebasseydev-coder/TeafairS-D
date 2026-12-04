-- Slice B5 (user go-ahead and rulings 2026-12-04): the team chat reads for
-- the app's chat composer and the offline queue.
--
-- Why new reads: my_chat_channel_ids() (A4) spans every tenant the caller
-- belongs to, so the RLS on chat_channels and chat_messages, and
-- list_my_chat_channels(), show a person in TEAFAIR and SUREACH both
-- tenants' rooms whichever tenant is active. The app reads chat only
-- through these two, which keep to the JWT tenant (Spec A §9: claims
-- propose, the live membership decides).
--
--   get_chat_inbox()         the caller's rooms in the active tenant: kind,
--                            a title (territory, zone, "Announcements" or
--                            the other person's name), whether they may
--                            post, the last message time, unread (<= 100).
--   get_chat_thread(c, n)    the newest n (1 to 100, default 50) messages
--                            of one room, oldest first: who wrote it (a
--                            name, never a phone or an email), whether it is
--                            mine, the body (null once a moderator hid it).
--
-- Both: assert_tenant_role over the chat roles (ZSM, TM, ASM, DSM, DSA),
-- which is assert_live_membership() with a role check: the JWT tenant, the
-- ACTIVE membership read live, 42501 otherwise. A room outside the active
-- tenant, or not the caller's, is 42501 "channel not found", the same words
-- post_chat_message uses, so a refusal says nothing about another tenant.
-- Reads: no idempotency key (pgTAP 004 exempts them).

create function public.get_chat_inbox()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(
         array['ZSM', 'TM', 'ASM', 'DSM', 'DSA']::public.tenant_role_enum[]);
begin
  return jsonb_build_object(
    'channels', coalesce((
      select jsonb_agg(x.j order by x.last_at desc nulls last, x.title, x.id)
        from (
          select c.id, c.last_message_at as last_at,
                 case c.channel_type
                   when 'ANNOUNCEMENT' then 'Announcements'
                   when 'ZONE'         then z.zone_name || ' zone'
                   when 'TERRITORY'    then t.territory_name || ' territory'
                   else coalesce(nullif(btrim(p.full_name), ''), 'A colleague')
                 end as title,
                 jsonb_build_object(
                   'channel_id', c.id,
                   'kind', c.channel_type,
                   'title', case c.channel_type
                              when 'ANNOUNCEMENT' then 'Announcements'
                              when 'ZONE'         then z.zone_name || ' zone'
                              when 'TERRITORY'    then t.territory_name || ' territory'
                              else coalesce(nullif(btrim(p.full_name), ''), 'A colleague')
                            end,
                   'can_post', not (c.channel_type = 'ANNOUNCEMENT' and v_me.role <> 'ZSM'),
                   'last_message_at', c.last_message_at,
                   'unread', (
                     select count(*) from (
                       select 1 from public.chat_messages m
                        where m.channel_id = c.id
                          and m.sender_id <> v_me.profile_id
                          and m.created_at > coalesce(rs.last_read_at, '-infinity'::timestamptz)
                        limit 100) u)) as j
            from public.chat_channels c
            left join public.zones z
              on c.channel_type = 'ZONE' and z.tenant_id = c.tenant_id and z.id = c.zone_id
            left join public.territories t
              on c.channel_type = 'TERRITORY' and t.tenant_id = c.tenant_id and t.id = c.territory_id
            left join public.profiles p
              on c.channel_type = 'DIRECT'
             and p.id = case when c.direct_low_id = v_me.profile_id then c.direct_high_id else c.direct_low_id end
            left join public.chat_read_state rs
              on rs.tenant_id = c.tenant_id and rs.channel_id = c.id and rs.profile_id = v_me.profile_id
           where c.tenant_id = v_me.tenant_id
             and c.id in (select public.my_chat_channel_ids())
        ) x), '[]'::jsonb));
end;
$$;
revoke all on function public.get_chat_inbox() from public, anon, authenticated, service_role;
grant execute on function public.get_chat_inbox() to authenticated;

create function public.get_chat_thread(p_channel_id uuid, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(
            array['ZSM', 'TM', 'ASM', 'DSM', 'DSA']::public.tenant_role_enum[]);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_ch    public.chat_channels;
  v_read  timestamptz;
begin
  select c.* into v_ch from public.chat_channels c
   where c.id = p_channel_id
     and c.tenant_id = v_me.tenant_id
     and c.id in (select public.my_chat_channel_ids());
  if not found then
    raise exception 'channel not found' using errcode = '42501';
  end if;

  select rs.last_read_at into v_read from public.chat_read_state rs
   where rs.tenant_id = v_ch.tenant_id and rs.channel_id = v_ch.id and rs.profile_id = v_me.profile_id;

  return jsonb_build_object(
    'channel_id', v_ch.id,
    'can_post', not (v_ch.channel_type = 'ANNOUNCEMENT' and v_me.role <> 'ZSM'),
    'read_up_to', v_read,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id,
               'mine', m.sender_id = v_me.profile_id,
               'sender', coalesce(nullif(btrim(p.full_name), ''), 'A colleague'),
               'body', case when m.hidden_at is null then m.body end,
               'hidden', m.hidden_at is not null,
               'created_at', m.created_at)
             order by m.created_at, m.id)
        from (select * from public.chat_messages
               where channel_id = v_ch.id
               order by created_at desc, id desc
               limit v_limit) m
        join public.profiles p on p.id = m.sender_id), '[]'::jsonb));
end;
$$;
revoke all on function public.get_chat_thread(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function public.get_chat_thread(uuid, integer) to authenticated;
