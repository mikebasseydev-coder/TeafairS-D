-- Spec B slice B6 (user go-ahead 2026-12-05): the manager's Account screen
-- and Action Inbox for the ZSM, TM and ASA, opened from the header's Account
-- button (no sixth tab).
--
-- get_manager_account()        RTM: who I am in the active tenant, my scope
--                              and its footprint, my unread count. Counts and
--                              names of places only: no phone, no shop, no
--                              Monvelo table (A6 §15, pgTAP 045).
-- get_monvelo_pending_decisions()  Monvelo: one count for the strip. ZSA/ASA:
--                              holds they decide; ZSM: holds they decide and
--                              holds they only watch; TM: requests awaiting
--                              their approval. Never an agent, shop or lender.
-- get_my_inbox(p_limit)        the caller's notifications in the active tenant
--                              (tenant-null rows belong to no tenant screen),
--                              newest first, with a category and a safe
--                              subset of the payload (references, expiry).
-- mark_notifications_read(key, ids)  read_at for my rows in the active tenant;
--                              null ids = all. Like A4's mark_chat_read it
--                              writes no audit row: reading is not an event
--                              a tenant-wide audit reader should see.
-- update_my_display_name(key, name)  the one personal field the app edits;
--                              role, scope and limits stay read-only. Audited.
-- DELIVERY_LOCKED              a delivery code locked until a ZSM resends
--                              (A5 R6: 10 lifetime failures) notifies the
--                              covering ZSM(s) and the territory's TM. A
--                              trigger, so mark_order_delivered is unchanged.
-- Realtime                     notifications joins the publication; RLS
--                              (notifications_select_recipient) limits each
--                              event to its recipient. The app treats an event
--                              as a nudge to read again, never as data.

-- ── get_manager_account ─────────────────────────────────────────────────
create function public.get_manager_account()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(array['ZSM', 'TM', 'ASA']::public.tenant_role_enum[]);
  v_tenant  public.tenants;
  v_person  public.profiles;
  v_kind    text;
  v_zones   uuid[] := '{}';
  v_terr    uuid[] := '{}';
  v_labels  jsonb := '[]'::jsonb;
  v_team    jsonb;
begin
  select * into v_tenant from public.tenants where id = v_me.tenant_id;
  select * into v_person from public.profiles where id = v_me.profile_id;

  if v_me.role = 'ZSM' then
    v_kind := 'zones';
    select coalesce(array_agg(z order by z), '{}') into v_zones
      from public.zsm_zone_ids(v_me.tenant_id, v_me.profile_id) z;
    select coalesce(array_agg(t.id order by t.id), '{}') into v_terr
      from public.territories t where t.tenant_id = v_me.tenant_id and t.zone_id = any (v_zones);
    select coalesce(jsonb_agg(z.zone_name order by z.zone_name), '[]'::jsonb) into v_labels
      from public.zones z where z.tenant_id = v_me.tenant_id and z.id = any (v_zones);
  elsif v_me.role = 'TM' then
    v_kind := 'territory';
    v_terr := array_remove(array[v_me.territory_id], null);
    select coalesce(jsonb_agg(t.territory_name), '[]'::jsonb) into v_labels
      from public.territories t where t.tenant_id = v_me.tenant_id and t.id = v_me.territory_id;
  else -- ASA: the area, whose shops are its territory's (B4c)
    v_kind := 'area';
    select coalesce(array_agg(a.territory_id), '{}'),
           coalesce(jsonb_agg(a.area_name || ', ' || t.territory_name), '[]'::jsonb)
      into v_terr, v_labels
      from public.areas a
      join public.territories t on t.tenant_id = a.tenant_id and t.id = a.territory_id
     where a.tenant_id = v_me.tenant_id and a.id = v_me.area_id;
  end if;

  -- the team: other members in scope (ZSM: their zones; TM: the territory;
  -- ASA: the people who report to them)
  select jsonb_build_object('active', count(*) filter (where tu.status = 'ACTIVE'),
                            'invited', count(*) filter (where tu.status = 'INVITED'))
    into v_team
    from public.tenant_users tu
   where tu.tenant_id = v_me.tenant_id and tu.id <> v_me.id
     and tu.status in ('ACTIVE', 'INVITED')
     and tu.role not in ('RETAIL_SHOP_OWNER', 'POS_AGENT', 'CLIENT_SERVICE_MANAGER', 'TENANT_ADMIN')
     and case v_me.role
           when 'ZSM' then tu.zone_id = any (v_zones) or tu.territory_id = any (v_terr)
           when 'TM' then tu.territory_id = any (v_terr)
           else tu.reports_to_id = v_me.id
         end;

  return jsonb_build_object(
    'role', v_me.role,
    'tenant', jsonb_build_object('name', v_tenant.name, 'code', v_tenant.code),
    -- the caller's own name and sign-in email; never a phone number
    'person', jsonb_build_object('full_name', v_person.full_name, 'email', v_person.email),
    'member_since', v_me.created_at,
    'scope', jsonb_build_object('kind', v_kind, 'labels', v_labels, 'territories', coalesce(array_length(v_terr, 1), 0)),
    'footprint', jsonb_build_object(
      'shops', (select count(*) from public.tenant_shop_coverage c
                 where c.tenant_id = v_me.tenant_id and c.territory_id = any (v_terr)),
      'pos_agents', (select count(*) from public.tenant_users tu
                      where tu.tenant_id = v_me.tenant_id and tu.role = 'POS_AGENT' and tu.status = 'ACTIVE'
                        and tu.territory_id = any (v_terr)),
      'team', v_team),
    'inbox', jsonb_build_object(
      'unread', (select count(*) from public.notifications n
                  where n.user_id = v_me.profile_id and n.tenant_id = v_me.tenant_id and n.read_at is null)));
end;
$$;
revoke all on function public.get_manager_account() from public, anon, authenticated, service_role;
grant execute on function public.get_manager_account() to authenticated;
comment on function public.get_manager_account() is
  'B6: the manager account (ZSM, TM, ASA) in the active tenant: identity, scope, footprint counts, unread. No phone; no Monvelo table.';

-- ── get_monvelo_pending_decisions ───────────────────────────────────────
create function public.get_monvelo_pending_decisions()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me public.tenant_users := public.assert_tenant_role(array['ZSA', 'ASA', 'ZSM', 'TM']::public.tenant_role_enum[]);
  v_decide integer;
  v_watch  integer;
begin
  if v_me.role = 'TM' then
    select count(*)::int into v_decide
      from public.monvelo_financings f
     where f.tenant_id = v_me.tenant_id and f.territory_id = v_me.territory_id
       and f.status = 'AWAITING_APPROVAL';
    return jsonb_build_object('kind', 'approvals', 'to_decide', v_decide, 'watching', 0);
  end if;
  -- the holds the caller may see (deciders plus the ZSMs in reach, R78 bars applied)
  select count(*) filter (where h.can_decide)::int,
         count(*) filter (where not h.can_decide)::int
    into v_decide, v_watch
    from public.list_monvelo_claim_holds() h
   where h.status = 'HELD' and h.expires_at > now();
  return jsonb_build_object('kind', 'holds', 'to_decide', v_decide, 'watching', v_watch);
end;
$$;
revoke all on function public.get_monvelo_pending_decisions() from public, anon, authenticated, service_role;
grant execute on function public.get_monvelo_pending_decisions() to authenticated;
comment on function public.get_monvelo_pending_decisions() is
  'B6: one count for the account strip. Holds the caller decides or watches (ZSA, ASA, ZSM); requests awaiting the TM''s approval. Counts only.';

-- ── the inbox ───────────────────────────────────────────────────────────
-- A kind's category, for the icon and the filter. Unknown kinds are 'other'.
create function public.notification_category(p_kind text)
returns text
language sql
immutable
set search_path = public, pg_temp
as $$
  select case
           when p_kind like 'MONVELO_%' then 'monvelo'
           when p_kind in ('DELIVERY_LOCKED', 'WEB_ORDER_PAID', 'PICKUP_ESCALATED') then 'delivery'
           when p_kind in ('SUPPORT_TICKET_ACTIVITY', 'TENANT_TICKET_ACTIVITY', 'TENANT_TICKET_UPDATE') then 'support'
           when p_kind = 'CHAT_MESSAGE' then 'chat'
           when p_kind = 'TENANT_INVITE' then 'team'
           else 'other'
         end;
$$;
revoke all on function public.notification_category(text) from public, anon, authenticated, service_role;

create function public.get_my_inbox(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  return jsonb_build_object(
    'unread', (select count(*) from public.notifications n
                where n.user_id = v_me.profile_id and n.tenant_id = v_me.tenant_id and n.read_at is null),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id,
               'kind', x.kind,
               'category', public.notification_category(x.kind),
               'title', x.title,
               'body', x.body,
               'created_at', x.created_at,
               'read', x.read_at is not null,
               -- references and an expiry only: the rest of a payload (ids of
               -- people, roles, amounts) never leaves the database here
               'reference', coalesce(x.payload ->> 'public_reference', x.payload ->> 'financing_reference',
                                     x.payload ->> 'reference'),
               'expires_at', x.payload ->> 'expires_at')
             order by x.created_at desc, x.id)
        from (select n.* from public.notifications n
               where n.user_id = v_me.profile_id and n.tenant_id = v_me.tenant_id
               order by n.created_at desc, n.id
               limit v_limit) x), '[]'::jsonb));
end;
$$;
revoke all on function public.get_my_inbox(integer) from public, anon, authenticated, service_role;
grant execute on function public.get_my_inbox(integer) to authenticated;
comment on function public.get_my_inbox(integer) is
  'B6: the caller''s notifications in the active tenant, newest first (1..100): category, fixed copy, reference and expiry only.';

create function public.mark_notifications_read(p_idempotency_key uuid, p_ids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(null);
  v_prior jsonb;
  v_n     integer;
begin
  if p_ids is not null and cardinality(p_ids) > 200 then
    raise exception 'mark at most 200 notifications at once' using errcode = '22023';
  end if;
  v_prior := public.idempotency_begin(p_idempotency_key, 'mark_notifications_read',
    jsonb_build_object('ids', p_ids));
  if v_prior is not null then
    return v_prior;
  end if;
  -- only my own unread rows in the active tenant; anyone else's id is skipped silently
  with done as (
    update public.notifications n set read_at = now()
     where n.user_id = v_me.profile_id and n.tenant_id = v_me.tenant_id and n.read_at is null
       and (p_ids is null or n.id = any (p_ids))
    returning 1)
  select count(*)::int into v_n from done;
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object('marked', v_n));
end;
$$;
revoke all on function public.mark_notifications_read(uuid, uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.mark_notifications_read(uuid, uuid[]) to authenticated;

-- ── update_my_display_name ──────────────────────────────────────────────
create function public.update_my_display_name(p_idempotency_key uuid, p_full_name text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(null);
  v_prior  jsonb;
  v_name   text := regexp_replace(btrim(coalesce(p_full_name, '')), '\s+', ' ', 'g');
  v_before text;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'update_my_display_name',
    jsonb_build_object('full_name', v_name));
  if v_prior is not null then
    return v_prior;
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 80 then
    raise exception 'a name is 2 to 80 characters' using errcode = 'P0001';
  end if;
  -- a display name is a name: no address and no phone number in it
  if v_name ~ '@' or v_name ~ '[0-9]' then
    raise exception 'a name has no digits or @' using errcode = 'P0001';
  end if;
  select full_name into v_before from public.profiles where id = v_me.profile_id for update;
  if v_before is distinct from v_name then
    update public.profiles set full_name = v_name where id = v_me.profile_id;
    perform public.write_audit(v_me.tenant_id, 'update_my_display_name', 'profiles', v_me.profile_id::text,
      jsonb_build_object('full_name', v_before), jsonb_build_object('full_name', v_name), p_idempotency_key);
  end if;
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object('full_name', v_name));
end;
$$;
revoke all on function public.update_my_display_name(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.update_my_display_name(uuid, text) to authenticated;

-- ── DELIVERY_LOCKED ─────────────────────────────────────────────────────
-- Fires once, when the code locks for a ZSM (A5 R6). Recipients: the ZSM
-- covering the order's zone, else every ACTIVE ZSM of the tenant (as A3's
-- routing), and the territory's ACTIVE TM. Fixed copy and the reference.
create function public.order_fulfilments_notify_zsm_lock()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders;
  v_zone  public.zones;
begin
  select * into v_order from public.orders where tenant_id = new.tenant_id and id = new.order_id;
  select z.* into v_zone from public.territories t
    join public.zones z on z.tenant_id = t.tenant_id and z.id = t.zone_id
   where t.tenant_id = v_order.tenant_id and t.id = v_order.territory_id;

  insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
  select v_order.tenant_id, r.profile_id, 'DELIVERY_LOCKED', 'Delivery code locked',
         'Order ' || v_order.public_reference || ' needs a ZSM to resend its delivery code.',
         jsonb_build_object('order_id', v_order.id, 'public_reference', v_order.public_reference)
    from (select tu.profile_id from public.tenant_users tu
           where tu.tenant_id = v_order.tenant_id and tu.role = 'ZSM' and tu.status = 'ACTIVE'
             and (tu.profile_id = v_zone.zsm_id
                  or not exists (select 1 from public.tenant_users c
                                  where c.tenant_id = v_order.tenant_id and c.role = 'ZSM' and c.status = 'ACTIVE'
                                    and c.profile_id = v_zone.zsm_id))
          union
          select tu.profile_id from public.tenant_users tu
           where tu.tenant_id = v_order.tenant_id and tu.role = 'TM' and tu.status = 'ACTIVE'
             and tu.territory_id = v_order.territory_id) r;
  return new;
end;
$$;
revoke all on function public.order_fulfilments_notify_zsm_lock() from public, anon, authenticated, service_role;

create trigger order_fulfilments_zsm_lock_notice
  after update of pin_zsm_lock on public.order_fulfilments
  for each row when (new.pin_zsm_lock and not old.pin_zsm_lock)
  execute function public.order_fulfilments_notify_zsm_lock();

-- ── realtime ────────────────────────────────────────────────────────────
alter publication supabase_realtime add table public.notifications;
