-- EMERGENCY REVERT of the aal2 rule in migration 20261224120000_platform_admin_aal2.
-- Use only if the production PLATFORM_SUPER_ADMIN is locked out and the factor
-- reset in docs/runbooks/platform-admin-mfa.md is not possible.
--
-- This file is NOT a migration. To apply it, copy it into a new migration
-- (supabase/migrations/<timestamp>_revert_platform_admin_aal2.sql) so local and
-- remote history stay in step, then push it with approval. It restores
-- assert_platform_role exactly as 20261214120000_auth_passwords_b8a left it.
-- The audit additions (audit_logs.actor_aal, audit_log_requests and their
-- triggers) are harmless and stay.
--
-- Tested locally 2026-12-24: inside a transaction, after this file a
-- PLATFORM_SUPER_ADMIN at aal1 passes assert_platform_role again.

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
  return v_uid;
end;
$$;
