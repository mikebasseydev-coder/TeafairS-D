-- G1 (user ruling 2026-12-16): accounts for first-time invitees.
--
-- invite_tenant_user and register_premise_retailer need an existing auth.users
-- row with a confirmed email (resolve_verified_account), and self sign-up is
-- off, so a person who never had a Teafair account could not be invited. The
-- reviewed Edge Function `account-invite` closes the gap:
--
--   1. begin_account_invite (this migration), on the inviter's JWT: the
--      inviter's live role and scope, the roles this path may never create,
--      the per-inviter rate, and whether an account is needed. It records
--      the request (no address: a SHA-256 digest only) and returns the key
--      the gateway uses for step 3.
--   2. only if an account is needed: the gateway creates it through the Auth
--      Admin API with email_confirm = true and no password (the secret key's
--      only use in that function; listed in service-role-guard).
--   3. invite_tenant_user or register_premise_retailer, unchanged, on the
--      inviter's JWT. They still decide every rule themselves.
--
-- Never created here: TENANT_ADMIN, CLIENT_SERVICE_MANAGER, ZSM (and every
-- platform role, which is not a tenant role at all). Those stay with the
-- platform administrator and an account that already exists.

-- ── 1. the request log (no API reader) ──────────────────────────────────
create table public.account_invite_requests (
  id                uuid primary key default gen_random_uuid(),
  tenant_id         uuid not null references public.tenants (id) on delete restrict,
  inviter_member_id uuid not null,
  inviter_id        uuid not null references public.profiles (id) on delete restrict,
  idempotency_key   uuid not null unique,
  kind              text not null check (kind in ('TENANT_INVITE', 'PREMISE_RETAILER')),
  role              public.tenant_role_enum not null,
  contact_digest    text not null check (contact_digest ~ '^[0-9a-f]{64}$'),
  account_needed    boolean not null,
  created_at        timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, inviter_member_id) references public.tenant_users (tenant_id, id) on delete restrict
);
create index account_invite_requests_inviter_recent
  on public.account_invite_requests (inviter_id, created_at)
  where account_needed;
create index account_invite_requests_tenant_member
  on public.account_invite_requests (tenant_id, inviter_member_id);
alter table public.account_invite_requests enable row level security;
-- no policy: no API role reads it; audit rows carry the facts
revoke all on public.account_invite_requests from public, anon, authenticated, service_role;

-- ── 2. the limits (one place; a migration changes them) ─────────────────
create function public.account_invite_limits()
returns jsonb
language sql
immutable
set search_path = public, pg_temp
as $$ select jsonb_build_object('per_hour', 10, 'per_day', 30) $$;
revoke all on function public.account_invite_limits() from public, anon, authenticated, service_role;

-- ── 3. begin_account_invite ─────────────────────────────────────────────
create function public.begin_account_invite(
  p_idempotency_key uuid,
  p_contact         text,
  p_kind            text,
  p_role            public.tenant_role_enum default null,
  p_territory_id    uuid default null,
  p_area_id         uuid default null,
  p_dsa_member_id   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me      public.tenant_users := public.assert_tenant_role(
    array['ZSM', 'CLIENT_SERVICE_MANAGER', 'DSA', 'DSM']::public.tenant_role_enum[]);
  v_kind    text := upper(btrim(coalesce(p_kind, '')));
  v_role    public.tenant_role_enum := p_role;
  v_req     jsonb;
  v_prior   jsonb;
  v_dsa     public.tenant_users;
  v_user    record;
  v_needed  boolean;
  v_limits  jsonb := public.account_invite_limits();
  v_hour    int;
  v_day     int;
  v_digest  text;
  v_row     public.account_invite_requests;
  v_reply   jsonb;
begin
  if v_kind not in ('TENANT_INVITE', 'PREMISE_RETAILER') then
    raise exception 'choose an invitation or a premise retailer registration' using errcode = 'P0001';
  end if;
  if v_kind = 'PREMISE_RETAILER' then
    if v_role is not null and v_role <> 'PREMISE_RETAILER' then
      raise exception 'a premise registration creates a premise retailer only' using errcode = 'P0001';
    end if;
    v_role := 'PREMISE_RETAILER';
  end if;

  v_req := public.auth_contact_request(p_contact);
  v_prior := public.idempotency_begin(p_idempotency_key, 'begin_account_invite',
    v_req || jsonb_build_object('kind', v_kind, 'role', v_role, 'territory_id', p_territory_id,
                                'area_id', p_area_id, 'dsa_member_id', p_dsa_member_id));
  if v_prior is not null then
    return v_prior;
  end if;

  -- the roles this path never creates, whoever asks
  if v_role in ('TENANT_ADMIN', 'CLIENT_SERVICE_MANAGER', 'ZSM') then
    raise exception 'tenant administrators, client service managers and zone managers are never created through an account invitation'
      using errcode = '42501';
  end if;

  if v_kind = 'TENANT_INVITE' then
    if v_role is null then
      raise exception 'choose the role' using errcode = 'P0001';
    end if;
    if v_me.role = 'CLIENT_SERVICE_MANAGER' then
      if v_role not in ('LOGISTICS_MANAGER', 'FINANCE_OFFICER') then
        raise exception 'a client service manager creates accounts for logistics managers and finance officers only'
          using errcode = '42501';
      end if;
    elsif v_me.role = 'ZSM' then
      if v_role not in ('TM', 'ASM', 'DSM', 'DSA', 'ZSA', 'ASA', 'POS_AGENT', 'STOCKIST') then
        raise exception 'a ZSM creates accounts for field and depot staff only' using errcode = '42501';
      end if;
      if v_role in ('TM', 'ASM', 'DSM', 'DSA', 'ASA', 'POS_AGENT', 'STOCKIST') and p_territory_id is null then
        raise exception '% requires a territory', v_role using errcode = 'P0001';
      end if;
      if p_territory_id is not null and not exists (
        select 1 from public.territories t
        where t.id = p_territory_id and t.tenant_id = v_me.tenant_id
          and t.zone_id in (select public.zsm_reach_zone_ids(v_me.tenant_id, v_me.profile_id))
      ) then
        raise exception 'a ZSM invites into territories of their own zone only' using errcode = '42501';
      end if;
    else
      raise exception 'a DSA or DSM registers premise retailers only' using errcode = '42501';
    end if;
  else
    if v_me.role not in ('DSA', 'DSM') then
      raise exception 'only a DSA or DSM registers premise retailers' using errcode = '42501';
    end if;
    v_dsa := public.premise_acting_dsa(v_me, p_dsa_member_id);
    perform public.assert_state_app_operational(v_me.tenant_id, v_dsa.territory_id);
  end if;

  -- is an account needed? (GoTrue's own record; nothing a client wrote)
  if v_req ? 'email' then
    select u.id, u.email_confirmed_at, u.is_sso_user into v_user
      from auth.users u where u.email = v_req ->> 'email';
    if v_user.id is null then
      v_needed := true;
    elsif v_user.is_sso_user or v_user.email_confirmed_at is null then
      raise exception 'that email belongs to an account that is not confirmed; ask Teafair support'
        using errcode = 'P0001';
    else
      v_needed := false;
    end if;
  else
    if not exists (select 1 from public.profiles p join auth.users u on u.id = p.id
                    where p.phone_number = v_req ->> 'phone_number' and u.phone_confirmed_at is not null) then
      raise exception 'a new account needs an email address' using errcode = 'P0001';
    end if;
    v_needed := false;
  end if;

  if v_needed then
    -- one inviter at a time, so two concurrent calls cannot both pass the count
    perform pg_advisory_xact_lock(hashtextextended('account_invite:' || v_me.profile_id::text, 0));
    select count(*) filter (where r.created_at > now() - interval '1 hour'),
           count(*)
      into v_hour, v_day
      from public.account_invite_requests r
     where r.inviter_id = v_me.profile_id and r.account_needed
       and r.created_at > now() - interval '1 day';
    if v_hour >= (v_limits ->> 'per_hour')::int or v_day >= (v_limits ->> 'per_day')::int then
      raise exception 'you have created the most new accounts allowed for now; try again later'
        using errcode = 'TF003',
              detail = jsonb_build_object('per_hour', v_limits -> 'per_hour', 'per_day', v_limits -> 'per_day')::text;
    end if;
  end if;

  v_digest := encode(extensions.digest(coalesce(v_req ->> 'email', v_req ->> 'phone_number'), 'sha256'), 'hex');
  insert into public.account_invite_requests (tenant_id, inviter_member_id, inviter_id, idempotency_key, kind,
                                              role, contact_digest, account_needed)
  values (v_me.tenant_id, v_me.id, v_me.profile_id, p_idempotency_key, v_kind, v_role, v_digest, v_needed)
  returning * into v_row;

  perform public.write_audit(v_me.tenant_id, 'begin_account_invite', 'account_invite_requests', v_row.id::text,
    null, jsonb_build_object('kind', v_kind, 'role', v_role, 'account_needed', v_needed,
                             'territory_id', p_territory_id, 'dsa_member_id', p_dsa_member_id),
    p_idempotency_key);

  -- the key for step 3: stable across retries of the same request
  v_reply := jsonb_build_object(
    'request_id', v_row.id,
    'account_needed', v_needed,
    'invite_key', md5(p_idempotency_key::text || ':account-invite')::uuid);
  return public.idempotency_complete(p_idempotency_key, v_reply);
end;
$$;
revoke all on function public.begin_account_invite(uuid, text, text, public.tenant_role_enum, uuid, uuid, uuid) from public, anon;
grant execute on function public.begin_account_invite(uuid, text, text, public.tenant_role_enum, uuid, uuid, uuid) to authenticated;

comment on function public.begin_account_invite(uuid, text, text, public.tenant_role_enum, uuid, uuid, uuid) is
  'G1: step 1 of account-invite. The inviter''s live role and scope, the roles never created here, the per-inviter rate (TF003), and whether an account is needed. No address is stored or returned.';
