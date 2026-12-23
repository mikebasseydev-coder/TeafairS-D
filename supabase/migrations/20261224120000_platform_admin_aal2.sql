-- Platform super admin: two-factor sign-in and request audit (plan v3, Phase A,
-- user approval 2026-12-23).
--
-- 1. assert_platform_role refuses a PLATFORM_SUPER_ADMIN whose session has not
--    passed two-factor sign-in: the check is
--    (select auth.jwt()->>'aal') = 'aal2'
--    'aal' is Supabase Auth's own Authenticator Assurance Level claim; the
--    auth-verify-claims hook spreads GoTrue's claims, so it is never dropped.
--    MONVELO_OPERATOR and MONVELO_FINANCE are unchanged: the plan is the super
--    admin's site, and those roles have no two-factor sign-in yet. Tenant
--    roles (assert_tenant_role) never need aal2.
-- 2. audit_logs.actor_aal: the session's assurance level, stamped on insert
--    when the row's actor is the caller (null for cron, webhook and system
--    rows). Harmless to the tenant staff who read audit_logs.
-- 3. audit_log_requests: for an audit row whose actor is platform staff, the
--    client IP and user agent the admin server reported (x-tfa-client-ip,
--    x-tfa-user-agent, else user-agent) and x-forwarded-for, as reported, not
--    proof. A separate table because ZSMs and TMs read audit_logs tenant-wide
--    and must never see a platform admin's IP. RLS on, no policy; service_role
--    may read; nothing writes it but the trigger; append-only.
--
-- The plan named "one audit helper used by the six platform RPCs". A trigger
-- on audit_logs does that job for every audit row the six write (and any
-- future one) without recreating their bodies.

-- ── 1. the aal2 rule ────────────────────────────────────────────────────
create or replace function public.assert_platform_role(p_roles public.platform_role_enum[])
returns uuid
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_role public.platform_role_enum;
begin
  if v_uid is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  perform public.assert_sign_in_ok();
  select p.platform_role into v_role from public.profiles p where p.id = v_uid;
  if v_role is null or p_roles is null or not (v_role = any (p_roles)) then
    raise exception 'not permitted for this platform role' using errcode = '42501';
  end if;
  if v_role = 'PLATFORM_SUPER_ADMIN'
     and not coalesce((select auth.jwt()->>'aal') = 'aal2', false) then
    raise exception 'two-factor sign-in required' using errcode = '42501';
  end if;
  return v_uid;
end;
$$;

-- ── 2. actor_aal ────────────────────────────────────────────────────────
alter table public.audit_logs
  add column actor_aal text check (actor_aal in ('aal1', 'aal2'));

comment on column public.audit_logs.actor_aal is
  'The session''s assurance level (aal1 or aal2) when the actor is the caller; null for cron, webhook and system rows.';

create function public.audit_logs_stamp_aal()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_aal text := (select auth.jwt()->>'aal');
begin
  if new.actor_aal is null
     and new.actor_id is not null
     and new.actor_id = (select auth.uid())
     and v_aal in ('aal1', 'aal2') then
    new.actor_aal := v_aal;
  end if;
  return new;
end;
$$;
revoke all on function public.audit_logs_stamp_aal() from public, anon, authenticated, service_role;

create trigger audit_logs_stamp_aal
  before insert on public.audit_logs
  for each row execute function public.audit_logs_stamp_aal();

-- ── 3. audit_log_requests ───────────────────────────────────────────────
create table public.audit_log_requests (
  -- no foreign key onto audit_logs: one would make TRUNCATE audit_logs fail with
  -- 0A000 before its own append-only trigger (002 pins P0001). The only writer is
  -- the trigger below, which uses the new row's own id.
  audit_log_id   bigint primary key,
  actor_id       uuid not null references public.profiles (id) on delete restrict,
  actor_aal      text check (actor_aal in ('aal1', 'aal2')),
  client_ip      text check (char_length(client_ip) <= 64),
  user_agent     text check (char_length(user_agent) <= 400),
  forwarded_for  text check (char_length(forwarded_for) <= 200),
  created_at     timestamptz not null default now()
);
alter table public.audit_log_requests enable row level security;
create index idx_audit_log_requests_actor on public.audit_log_requests (actor_id, created_at desc);

revoke all on public.audit_log_requests from public, anon, authenticated, service_role;
grant select on public.audit_log_requests to service_role;

create trigger audit_log_requests_no_update_delete
  before update or delete on public.audit_log_requests
  for each row execute function public.forbid_mutation();
create trigger audit_log_requests_no_truncate
  before truncate on public.audit_log_requests
  for each statement execute function public.forbid_mutation();

comment on table public.audit_log_requests is
  'Request details (as reported by the admin server) for audit rows written by platform staff. No API role but service_role reads it; append-only.';

create function public.audit_logs_platform_request()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_headers jsonb;
begin
  if new.actor_id is null or new.actor_id is distinct from (select auth.uid()) then
    return null;
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = new.actor_id and p.platform_role is not null) then
    return null;
  end if;
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then
    v_headers := null;
  end;
  insert into public.audit_log_requests (audit_log_id, actor_id, actor_aal, client_ip, user_agent, forwarded_for)
  values (new.id, new.actor_id, new.actor_aal,
          left(nullif(btrim(v_headers ->> 'x-tfa-client-ip'), ''), 64),
          left(nullif(btrim(coalesce(v_headers ->> 'x-tfa-user-agent', v_headers ->> 'user-agent')), ''), 400),
          left(nullif(btrim(v_headers ->> 'x-forwarded-for'), ''), 200));
  return null;
end;
$$;
revoke all on function public.audit_logs_platform_request() from public, anon, authenticated, service_role;

create trigger audit_logs_platform_request
  after insert on public.audit_logs
  for each row execute function public.audit_logs_platform_request();
