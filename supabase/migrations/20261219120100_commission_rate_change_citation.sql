-- Governed commission rates cite a filed decision (user rulings 2026-12-15, second
-- round). 20261219120000 took six free-text references; the user ruled that a
-- rate change must also cite a contact-report decision, so commission follows
-- the same documentation standard as every other tenant agreement (A6 §16.4):
-- a FEES decision a ZSM approved and whose signed hard copy is uploaded
-- (assert_citable_decision). The six references stay. The executor stays the
-- tenant's CLIENT_SERVICE_MANAGER only; the TENANT_ADMIN is read-only (A6 §16).
--
-- 049 now guards commission_rate_changes with the subject FEES, so no other
-- function can write the record without citing one.
--
-- Not deployed anywhere: 20261219120000 is local only, so the record is empty.

-- ── 1. the record names its decision ────────────────────────────────────
alter table public.commission_rate_changes add column decision_id uuid;
alter table public.commission_rate_changes alter column decision_id set not null;
alter table public.commission_rate_changes
  add constraint commission_rate_changes_decision_fk foreign key (tenant_id, decision_id)
  references public.contact_report_decisions (tenant_id, id) on delete restrict;
create index commission_rate_changes_decision_idx on public.commission_rate_changes (tenant_id, decision_id);
comment on column public.commission_rate_changes.decision_id is
  'The FEES contact-report decision this change applies (A6 §16.4; user ruling 2026-12-15).';

-- No API role writes the record: only apply_governed_commission_rate_change (definer).
revoke insert, update, delete, truncate on public.commission_rate_changes from anon, authenticated, service_role;

-- ── 2. the governed change cites the decision ───────────────────────────
drop function public.apply_governed_commission_rate_change(uuid, integer, integer, integer, text, text, text,
  text, text, text);

create function public.apply_governed_commission_rate_change(
  p_idempotency_key uuid,
  p_decision_id uuid,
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
    jsonb_build_object('decision_id', p_decision_id,
                       'premise_retailer_bps', p_premise_retailer_bps, 'dsa_bps', p_dsa_bps, 'dsm_bps', p_dsm_bps,
                       'meeting_reference', v_refs[1], 'decision_summary', v_refs[2], 'csm_name', v_refs[3],
                       'tenant_contact_name', v_refs[4], 'zsm_approval_ref', v_refs[5],
                       'written_instruction_ref', v_refs[6]));
  if v_prior is not null then
    return v_prior;
  end if;

  if p_decision_id is null then
    raise exception 'cite the contact-report decision on FEES' using errcode = 'P0001';
  end if;
  perform public.assert_citable_decision(v_me.tenant_id, p_decision_id, 'FEES');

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

  insert into public.commission_rate_changes (tenant_id, decision_id, previous_premise_retailer_bps, previous_dsa_bps,
                                              previous_dsm_bps, premise_retailer_bps, dsa_bps, dsm_bps,
                                              meeting_reference, decision_summary, csm_name, tenant_contact_name,
                                              zsm_approval_ref, written_instruction_ref, applied_by, applied_by_role)
  values (v_me.tenant_id, p_decision_id, v_set.premise_retailer_commission_bps, v_set.dsa_commission_bps,
          v_set.dsm_commission_bps, p_premise_retailer_bps, p_dsa_bps, p_dsm_bps, v_refs[1], v_refs[2], v_refs[3],
          v_refs[4], v_refs[5], v_refs[6], v_me.profile_id, v_me.role)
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
                       'change_id', v_change.id, 'decision_id', p_decision_id),
    p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, jsonb_build_object(
    'change_id', v_change.id, 'decision_id', p_decision_id, 'premise_retailer_bps', p_premise_retailer_bps,
    'dsa_bps', p_dsa_bps, 'dsm_bps', p_dsm_bps, 'applies_to', 'orders booked from now on'));
end;
$$;
revoke all on function public.apply_governed_commission_rate_change(uuid, uuid, integer, integer, integer, text, text,
  text, text, text, text) from public, anon;
grant execute on function public.apply_governed_commission_rate_change(uuid, uuid, integer, integer, integer, text,
  text, text, text, text, text) to authenticated;
