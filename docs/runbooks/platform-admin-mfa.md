# Runbook: platform super admin two-factor sign-in

Owner: the Supabase organisation owner. Written 2026-12-24 with migration
`20261224120000_platform_admin_aal2` (plan v3, Phase A). Phase 1 has **one**
named `PLATFORM_SUPER_ADMIN` (user decision 2026-12-23); this runbook is the
recovery path in place of a second admin.

## The rule

- `assert_platform_role` refuses a `PLATFORM_SUPER_ADMIN` unless
  `(select auth.jwt()->>'aal') = 'aal2'`, that is, the session completed a
  TOTP challenge. Error: 42501 "two-factor sign-in required".
- `MONVELO_OPERATOR`, `MONVELO_FINANCE` and every tenant role are unaffected.
- Supabase TOTP has no backup codes. The protection against a lost phone is
  **two factors on two separate devices** (`max_enrolled_factors = 10`), and,
  failing that, this runbook.

## Preconditions (before the migration reaches production, plan step D6)

1. The Supabase organisation owner's own supabase.com account has two-factor
   sign-in on. That account is the break-glass key: it controls the dashboard,
   the SQL editor and the secret keys.
2. TOTP enrol and verify are on in the dashboard (Authentication, Multi-Factor),
   matching `supabase/config.toml` (`[auth.mfa.totp]`).
3. The production super admin exists, has enrolled two TOTP factors on two
   devices, and has completed one `aal2` sign-in on `admin.teafairweb.com`.
4. A manual backup, because the Free plan has no automated backups or
   point-in-time recovery: `pnpm exec supabase db dump --remote -f <file>` and
   `pnpm exec supabase db dump --remote --data-only -f <file>` (CLI 3.4.0,
   pinned; `--remote` targets the linked project), stored off the laptop and
   never committed.

If any precondition fails, do not push the migration.

## A lost or broken authenticator (one factor left)

The admin signs in with the remaining factor, removes the lost factor on the
admin site, and enrols a new one. Nothing else is needed.

## Every factor lost (locked out)

1. The organisation owner removes the super admin's factors with the Auth Admin
   API, from a trusted machine, with the secret key read from the environment
   and never printed or saved to a file:
   `supabase.auth.admin.mfa.listFactors({ userId })`, then
   `supabase.auth.admin.mfa.deleteFactor({ id, userId })` for each factor.
   If the dashboard's user page offers the factor's delete action, that works
   too.
2. The super admin signs in with their password (now `aal1`). The admin site
   allows `aal1` only on its enrolment screen.
3. They enrol two new factors on two devices and prove an `aal2` sign-in.
4. Record the incident: who, when, which factors were removed, and why.

## The aal2 rule itself is the problem (last resort)

Use this only if factor removal is impossible, for example Supabase Auth's MFA
endpoints are failing.

1. Copy `docs/runbooks/platform-admin-aal2-revert.sql` into a new migration
   `supabase/migrations/<timestamp>_revert_platform_admin_aal2.sql`. It restores
   `assert_platform_role` exactly as it was before; the audit additions stay.
2. Test locally: `supabase db reset && supabase test db`. Test 105 then fails on
   its `aal1` refusals, which is expected; mark them in the same commit.
3. Push the revert migration (an outward step that needs written approval).
4. Fix the cause, then re-apply the rule in a later migration and restore 105.

Never edit or delete the applied migration, and never use
`supabase migration repair` to hide it: history moves forward only.

## Checks after any recovery

- An `aal1` session of the super admin is refused by every platform RPC.
- An `aal2` session works.
- `audit_logs` shows the actions with `actor_aal = 'aal2'`.
- `audit_log_requests` holds the reported IP and user agent. Only
  `service_role` reads it: the SQL editor or a trusted script, never the app.
