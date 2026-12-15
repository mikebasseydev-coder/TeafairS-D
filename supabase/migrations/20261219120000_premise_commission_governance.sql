-- B9 follow-up (user rulings 2026-12-15): premise sales commission rates,
-- set once here and changed afterwards only through a governed decision.
--
--   1. Initial rates: PREMISE_RETAILER 500 bps (5.0%), DSA 150 bps (1.5%),
--      DSM 50 bps (0.5%), for every tenant and as the defaults of a new one.
--   2. The governance lock: the three rates on tenant_settings change only
--      inside apply_governed_commission_rate_change, which writes an
--      append-only commission_rate_changes row first, carrying the meeting
--      reference, the decision summary, the CSM's name, the tenant contact's
--      name, the ZSM's approval reference and the written instruction
--      reference (each at least 10 characters). Only the tenant's Client
--      Service Manager applies one (A6 §16: the TENANT_ADMIN is a read-only
--      login, and the ruling says the Admin never changes a rate; the
--      tenant's contact is named on the record). Any other update (a
--      TENANT_ADMIN, the service role, a migration) is refused. No screen
--      edits a rate.
--   3. The snapshot: each premise_sales_attributions row (one per premise
--      order) records the rates in force when the order was booked, next to
--      the amounts; neither ever changes afterwards, so a later rate change
--      never touches an order already booked.
--
-- Monvelo on a DSA-booked premise sale (ruling 1) is NOT here: Monvelo
-- finances an enrolled, consenting retail shop (A6), so a premise borrower
-- needs its own A6 addendum and slice (user, 2026-12-15).
--
-- Rules kept: SELECT-only RLS, an idempotency-keyed SECURITY DEFINER write,
-- no tenant id from a client, the audit trail.

-- ── 1. initial rates (before the lock exists) ──────────────────────────
alter table public.tenant_settings
  alter column premise_retailer_commission_bps set default 500,
  alter column dsa_commission_bps set default 150,
  alter column dsm_commission_bps set default 50;
update public.tenant_settings
   set premise_retailer_commission_bps = 500, dsa_commission_bps = 150, dsm_commission_bps = 50
 where tenant_id is not null;

-- ── 2. the governance record ────────────────────────────────────────────
create table public.commission_rate_changes (
  id                            uuid primary key default gen_random_uuid(),
  tenant_id                     uuid not null references public.tenants (id) on delete restrict,
  previous_premise_retailer_bps integer not null,
  previous_dsa_bps              integer not null,
  previous_dsm_bps              integer not null,
  premise_retailer_bps          integer not null check (premise_retailer_bps between 0 and 10000),
  dsa_bps                       integer not null check (dsa_bps between 0 and 10000),
  dsm_bps                       integer not null check (dsm_bps between 0 and 10000),
  meeting_reference             text not null check (length(btrim(meeting_reference)) between 10 and 200),
  decision_summary              text not null check (length(btrim(decision_summary)) between 10 and 2000),
  csm_name                      text not null check (length(btrim(csm_name)) between 10 and 200),
  tenant_contact_name           text not null check (length(btrim(tenant_contact_name)) between 10 and 200),
  zsm_approval_ref              text not null check (length(btrim(zsm_approval_ref)) between 10 and 200),
  written_instruction_ref       text not null check (length(btrim(written_instruction_ref)) between 10 and 200),
  applied_by                    uuid not null references public.profiles (id) on delete restrict,
  applied_by_role               public.tenant_role_enum not null,
  applied_txid                  bigint not null default txid_current(),
  created_at                    timestamptz not null default now(),
  constraint commission_rate_changes_changes check (
    (premise_retailer_bps, dsa_bps, dsm_bps) is distinct from
    (previous_premise_retailer_bps, previous_dsa_bps, previous_dsm_bps))
);
create index commission_rate_changes_tenant_idx on public.commission_rate_changes (tenant_id, created_at desc);
create index commission_rate_changes_applied_by_idx on public.commission_rate_changes (applied_by);
create index commission_rate_changes_txid_idx on public.commission_rate_changes (tenant_id, applied_txid);
alter table public.commission_rate_changes enable row level security;
create policy commission_rate_changes_select on public.commission_rate_changes
  for select to authenticated
  using (tenant_id in (select public.my_tenant_ids_with_role(
           array['TENANT_ADMIN', 'CLIENT_SERVICE_MANAGER', 'FINANCE_OFFICER', 'ZSM']::public.tenant_role_enum[])));
grant select on public.commission_rate_changes to authenticated;
comment on table public.commission_rate_changes is
  'Governed premise commission rate changes (2026-12-15): append-only; the only way the three rates on tenant_settings change.';

-- append-only, for every role (the record is the authority)
create function public.commission_rate_changes_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'a commission rate change is a permanent record' using errcode = '42501';
end;
$$;
create trigger commission_rate_changes_no_update before update or delete on public.commission_rate_changes
  for each row execute function public.commission_rate_changes_append_only();
create trigger commission_rate_changes_no_truncate before truncate on public.commission_rate_changes
  for each statement execute function public.commission_rate_changes_append_only();

-- ── 3. the lock on tenant_settings ─────────────────────────────────────
-- A rate may differ from the defaults only when this transaction recorded
-- the governed change that sets exactly those rates.
create function public.tenant_settings_commission_lock()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if tg_op = 'UPDATE'
     and (new.premise_retailer_commission_bps, new.dsa_commission_bps, new.dsm_commission_bps)
         is not distinct from (old.premise_retailer_commission_bps, old.dsa_commission_bps, old.dsm_commission_bps) then
    return new;
  end if;
  if tg_op = 'INSERT'
     and (new.premise_retailer_commission_bps, new.dsa_commission_bps, new.dsm_commission_bps)
         is not distinct from (500, 150, 50) then
    return new;
  end if;
  if exists (select 1 from public.commission_rate_changes c
              where c.tenant_id = new.tenant_id and c.applied_txid = txid_current()
                and (c.premise_retailer_bps, c.dsa_bps, c.dsm_bps)
                    = (new.premise_retailer_commission_bps, new.dsa_commission_bps, new.dsm_commission_bps)) then
    return new;
  end if;
  raise exception 'commission rates change only through a governed decision (apply_governed_commission_rate_change)'
    using errcode = '42501';
end;
$$;
create trigger tenant_settings_commission_lock before insert or update on public.tenant_settings
  for each row execute function public.tenant_settings_commission_lock();

-- ── 4. the snapshot on every premise order ─────────────────────────────
alter table public.premise_sales_attributions
  add column retailer_commission_bps integer not null default 0 check (retailer_commission_bps between 0 and 10000),
  add column dsa_commission_bps integer not null default 0 check (dsa_commission_bps between 0 and 10000),
  add column dsm_commission_bps integer not null default 0 check (dsm_commission_bps between 0 and 10000);
-- orders booked before this migration were attributed at 0 bps; the defaults record that

-- At booking: the tenant's rates now, and the amounts from them (the DSM's
-- share is 0 when the DSA has no DSM), whatever the caller computed.
create function public.premise_sales_attributions_snapshot()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_set public.tenant_settings;
begin
  select * into v_set from public.tenant_settings s where s.tenant_id = new.tenant_id;
  new.retailer_commission_bps := coalesce(v_set.premise_retailer_commission_bps, 0);
  new.dsa_commission_bps := coalesce(v_set.dsa_commission_bps, 0);
  new.dsm_commission_bps := case when new.dsm_id is null then 0 else coalesce(v_set.dsm_commission_bps, 0) end;
  new.retailer_commission := round(new.goods_value * new.retailer_commission_bps / 10000.0, 2);
  new.dsa_commission := round(new.goods_value * new.dsa_commission_bps / 10000.0, 2);
  new.dsm_commission := round(new.goods_value * new.dsm_commission_bps / 10000.0, 2);
  return new;
end;
$$;
create trigger premise_sales_attributions_snapshot before insert on public.premise_sales_attributions
  for each row execute function public.premise_sales_attributions_snapshot();

-- After booking: the rates, the amounts and the value never move (only the
-- status and its time: PENDING, EARNED, VOID).
create function public.premise_sales_attributions_frozen()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if (new.retailer_commission_bps, new.dsa_commission_bps, new.dsm_commission_bps,
      new.retailer_commission, new.dsa_commission, new.dsm_commission, new.goods_value, new.units)
     is distinct from
     (old.retailer_commission_bps, old.dsa_commission_bps, old.dsm_commission_bps,
      old.retailer_commission, old.dsa_commission, old.dsm_commission, old.goods_value, old.units) then
    raise exception 'an order''s commission is fixed when it is booked' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger premise_sales_attributions_frozen before update on public.premise_sales_attributions
  for each row execute function public.premise_sales_attributions_frozen();

-- ── 5. the governed change ──────────────────────────────────────────────
-- The tenant's Client Service Manager records a decision already taken (the
-- meeting, the tenant contact, the ZSM's approval, the written instruction);
-- the rates apply to orders booked from then on. Never the TENANT_ADMIN.
create function public.apply_governed_commission_rate_change(
  p_idempotency_key uuid,
  p_premise_retailer_bps integer,
  p_dsa_bps integer,
  p_dsm_bps integer,
  p_meeting_reference text,
  p_decision_summary text,
  p_csm_name text,
  p_tenant_contact_name text,
  p_zsm_approval_ref text,
  p_written_instruction_ref text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_me     public.tenant_users := public.assert_tenant_role(
             array['CLIENT_SERVICE_MANAGER']::public.tenant_role_enum[]);
  v_prior  jsonb;
  v_set    public.tenant_settings;
  v_change public.commission_rate_changes;
  v_refs   text[] := array[btrim(coalesce(p_meeting_reference, '')), btrim(coalesce(p_decision_summary, '')),
                           btrim(coalesce(p_csm_name, '')), btrim(coalesce(p_tenant_contact_name, '')),
                           btrim(coalesce(p_zsm_approval_ref, '')), btrim(coalesce(p_written_instruction_ref, ''))];
  v_words  text[] := array['the meeting reference', 'the decision summary', 'the CSM''s name',
                           'the tenant contact''s name', 'the ZSM''s approval reference',
                           'the written instruction reference'];
  i        integer;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, 'apply_governed_commission_rate_change',
    jsonb_build_object('premise_retailer_bps', p_premise_retailer_bps, 'dsa_bps', p_dsa_bps, 'dsm_bps', p_dsm_bps,
                       'meeting_reference', v_refs[1], 'decision_summary', v_refs[2], 'csm_name', v_refs[3],
                       'tenant_contact_name', v_refs[4], 'zsm_approval_ref', v_refs[5],
                       'written_instruction_ref', v_refs[6]));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_premise_retailer_bps is null or p_dsa_bps is null or p_dsm_bps is null
     or p_premise_retailer_bps not between 0 and 10000 or p_dsa_bps not between 0 and 10000
     or p_dsm_bps not between 0 and 10000 then
    raise exception 'each rate is 0 to 10000 basis points' using errcode = 'P0001';
  end if;
  for i in 1 .. 6 loop
    if length(v_refs[i]) < 10 then
      raise exception '% must be at least 10 characters', v_words[i] using errcode = 'P0001';
    end if;
  end loop;
  if length(v_refs[2]) > 2000 or length(v_refs[1]) > 200 or length(v_refs[3]) > 200 or length(v_refs[4]) > 200
     or length(v_refs[5]) > 200 or length(v_refs[6]) > 200 then
    raise exception 'a reference is at most 200 characters, the summary 2000' using errcode = 'P0001';
  end if;

  select * into v_set from public.tenant_settings s where s.tenant_id = v_me.tenant_id for update;
  if v_set.tenant_id is null then
    raise exception 'this tenant has no settings yet' using errcode = 'P0001';
  end if;
  if (p_premise_retailer_bps, p_dsa_bps, p_dsm_bps)
     = (v_set.premise_retailer_commission_bps, v_set.dsa_commission_bps, v_set.dsm_commission_bps) then
    raise exception 'those are the rates in force already' using errcode = 'P0001';
  end if;

  insert into public.commission_rate_changes (tenant_id, previous_premise_retailer_bps, previous_dsa_bps,
                                              previous_dsm_bps, premise_retailer_bps, dsa_bps, dsm_bps,
                                              meeting_reference, decision_summary, csm_name, tenant_contact_name,
                                              zsm_approval_ref, written_instruction_ref, applied_by, applied_by_role)
  values (v_me.tenant_id, v_set.premise_retailer_commission_bps, v_set.dsa_commission_bps, v_set.dsm_commission_bps,
          p_premise_retailer_bps, p_dsa_bps, p_dsm_bps, v_refs[1], v_refs[2], v_refs[3], v_refs[4], v_refs[5],
          v_refs[6], v_me.profile_id, v_me.role)
  returning * into v_change;
  update public.tenant_settings
     set premise_retailer_commission_bps = p_premise_retailer_bps, dsa_commission_bps = p_dsa_bps,
         dsm_commission_bps = p_dsm_bps
   where tenant_id = v_me.tenant_id;

  perform public.write_audit(v_me.tenant_id, 'apply_governed_commission_rate_change', 'tenant_settings',
    v_me.tenant_id::text,
    jsonb_build_object('premise_retailer_bps', v_set.premise_retailer_commission_bps,
                       'dsa_bps', v_set.dsa_commission_bps, 'dsm_bps', v_set.dsm_commission_bps),
    jsonb_build_object('premise_retailer_bps', p_premise_retailer_bps, 'dsa_bps', p_dsa_bps, 'dsm_bps', p_dsm_bps,
                       'change_id', v_change.id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'change_id', v_change.id, 'premise_retailer_bps', p_premise_retailer_bps, 'dsa_bps', p_dsa_bps,
    'dsm_bps', p_dsm_bps, 'applies_to', 'orders booked from now on'));
end;
$$;
revoke all on function public.apply_governed_commission_rate_change(uuid, integer, integer, integer, text, text, text,
  text, text, text) from public, anon;
grant execute on function public.apply_governed_commission_rate_change(uuid, integer, integer, integer, text, text,
  text, text, text, text) to authenticated;

-- the helper triggers are not callable
revoke all on function public.commission_rate_changes_append_only() from public, anon, authenticated;
revoke all on function public.tenant_settings_commission_lock() from public, anon, authenticated;
revoke all on function public.premise_sales_attributions_snapshot() from public, anon, authenticated;
revoke all on function public.premise_sales_attributions_frozen() from public, anon, authenticated;
