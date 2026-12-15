# TeafairWeb + Vercel: Phase 1 plan

**Date:** 2026-12-15 · **Status:** plan, awaiting the repository and Vercel access (step 0)
**Order (user, 2026-12-15):** Phase 1 TeafairWeb + Vercel → Phase 2 Infobip WhatsApp → Phase 3 Slice B10 Paystack.
**Scope of Phase 1:** inspect, then list the gaps. **No fixes are made until the gap list is reviewed.**

## 0. Blocker: the TeafairWeb repository is not reachable from this workspace

- TeafairWeb is "its own repository" (Spec B §2). It is not on this machine:
  `C:\Users\Master\dev` holds only `TeafairS-D`, and
  `C:\Users\Master\Desktop\Program Files\Teafair` is an older copy of this repository (no web app, no `vercel.json`).
- `github.com/mikebasseydev-coder/Teafairweb` and `.../TeafairWeb` answer "not found" to an unauthenticated
  `git ls-remote`, so the repository is private, under another name, or under another owner. `gh` is not installed.
- **Needed from the user:**
  1. the repository URL (or a local path), cloned beside this one, e.g. `C:\Users\Master\dev\TeafairWeb`;
  2. Vercel access: either `vercel login` on this machine (then `vercel link` and `vercel env ls`, which show names, not values),
     or screenshots of the project's Settings → General (framework, build, output, Node version), Git (production branch),
     Domains, and Environment Variables (names and their environments only; **never paste values**).

## 1. What TeafairWeb must match (the backend contract, from this repository)

### 1.1 Two surfaces (Spec B §2)

| Surface | Who | Talks to |
|---|---|---|
| Storefront | anonymous buyers | the public Edge Function gateways only (no table reads, no RPC with a user JWT) |
| Admin portal | platform administrators, CSMs, logistics managers, finance officers, tenant admins | `authenticated` RPCs through PostgREST with the admin's own JWT; RLS `SELECT` reads |

The admin portal owns: `provision_tenant`; `appoint_client_service_manager`, `appoint_zone_manager`, `create_zone`,
`set_zone_zsm`; `invite_tenant_user`, `upsert_territory`, `upsert_area`, `upsert_zone`; contact reports and their hard copies
(`contact-report-upload`); `upsert_catalogue_product`, `upsert_tenant_skus` (CSV, 1–500 rows, one array);
`post_opening_stock` and the stock RPCs; brand terms, Monvelo settings and fees; tenant support tickets (A7);
the governed commission change `apply_governed_commission_rate_change` (CSM, citing a FEES decision).

### 1.2 Public gateways the storefront calls (`verify_jwt = false`)

`storefront-catalogue`, `storefront-locations`, `storefront-refund-policy`, `checkout-phone-verify-start`,
`checkout-phone-verify-confirm`, `web-checkout`, `web-order-status`, `support-ticket-open`, `support-ticket-read`,
`support-ticket-message`, `support-ticket-attachment`.

- Checkout sends `accept_refund_policy: true`, `policy_version_tag` and a `phone_verification_token` (start → confirm → checkout;
  single use, 30 minutes). Turnstile on checkout, phone verification and ticket open.
- Web prices are retail, **no discounts**; the cart shows `transport_fare`; the POS commission is server-side only.
- The ticket page accepts `?ref=TK-XXXXXX` and pre-fills it; the buyer still types the secret.

### 1.3 Supabase-side settings that name TeafairWeb's URLs

| Setting | Where | Must equal |
|---|---|---|
| `WEB_ALLOWED_ORIGINS` | function secret | the production origin (and staging), exact; CORS for the public gateways |
| `WEB_CHECKOUT_CALLBACK_URL` | function secret | `<prod origin>/checkout/complete` (or the real route) |
| `WEB_SUPPORT_TICKET_URL` | function secret | `<prod origin>/support/ticket` (or the real route) |
| `AUTH_SITE_URL`, `AUTH_EMAIL_REDIRECT_URLS` | function secrets | the origin; `/reset-password` exists on it |
| Site URL and redirect URLs | Auth dashboard | exact URLs, **no wildcards** (auth hardening) |

Consequence: Vercel **preview** URLs (`*.vercel.app`) are not allowed origins and cannot complete a password reset. Previews
either point at a staging Supabase project with its own exact list, or are storefront-read-only.

## 2. Step 1: inspect the TeafairWeb project and its Vercel deployment

- [ ] Framework and version (Next.js App/Pages router, Vite, …), package manager and lockfile, Node version (`engines`,
      `.nvmrc`, Vercel setting) — they must agree.
- [ ] `vercel.json`: rewrites, redirects, headers (CSP, `X-Frame-Options`, HSTS), `regions` (the Vercel region nearest
      to the Supabase region), functions and cron entries.
- [ ] Build command, output directory, install command; whether the build needs a variable that only exists locally.
- [ ] Environment variables per environment (Production / Preview / Development): names only. Flag any secret under
      `NEXT_PUBLIC_` / `VITE_` (Ruling 46 rule 3), any `SUPABASE_SERVICE_ROLE_KEY` / `sb_secret_` on Vercel, and a Preview
      environment pointing at the production Supabase project.
- [ ] Supabase client setup: one browser client with the **publishable** key, `@supabase/ssr` cookies if server-rendered,
      no service-role client anywhere a request can reach.
- [ ] Custom domain(s), `www` redirect, TLS; does the domain match `WEB_ALLOWED_ORIGINS` and the Auth site URL?
- [ ] Git alignment: Vercel's production branch vs the GitHub default branch; which branch is deployed now; are previews
      built for every PR; is the deployed commit on the default branch.
- [ ] Any Next.js API routes or middleware that proxy Supabase (see 3.8).

## 3. Step 2: alignment with the shared backend

### 3.1 Which backend each Vercel environment points at — **the largest known risk**

The Supabase remote (`vwmjyfjdwrohfizljxrq`) has only the 29 migrations through A1/A2 and six functions (2026-10-15).
This repository's branch has 156 migrations and 42 functions (D1, A3–A8, B4–B9). A TeafairWeb built against the local contracts fails
on the remote (missing RPCs, missing gateways); one built against the remote uses names that the next push renames.
Decide, per Vercel environment, which Supabase project and which migration level it targets, and record it.

### 3.2 Renamed and changed contracts to grep for

| Old (remote today) | New (this branch) |
|---|---|
| `fintech_partners`, `fintech_terminals`, `agent_codes`, `commission_records` | `web_pos_partners`, `web_pos_venues`, `web_referral_codes`, `web_commissions` |
| `upsert_agent_code`, `set_terminal_venue` | `upsert_web_referral_code` (returns `referral_code_id`), `set_web_pos_venue` (returns `venue_id`) |
| `FINTECH_AGENT` | `POS_AGENT` |
| `p_phone_number` on `invite_tenant_user`, `appoint_zone_manager`, `appoint_client_service_manager`, `add_monvelo_member` | `p_contact` (a confirmed email or phone) |
| `upsert_zone` creates zones | zones come from `create_zone` (platform admin); a ZSM edits only the boundary |
| checkout without consent fields | A5 fields required (1.2) |
| link discounts | refused; `discount` always 0 |

### 3.3 Generated database types

- [ ] Is there a `database.types.ts`? Generated from which project and when?
- [ ] Regenerate from the local stack at this branch (`supabase gen types typescript --local`) and diff; every compile
      error is a contract drift to list.

### 3.4 Writes and tenancy (Spec A §9)

- [ ] No `.insert/.update/.upsert/.delete` on a table; every write is an RPC with a client-generated `p_idempotency_key`
      created once per attempt (not per retry).
- [ ] No `tenant_id` / `p_tenant_id` sent, except `set_active_tenant` and the platform-admin RPCs that name a tenant
      (`appoint_zone_manager`, `create_zone`, `appoint_client_service_manager`).
- [ ] Error handling follows §3.5 (P0001 → 422 copy, 42501 → 403, 23505/TF001/TF002 → 409, 40001/55P03 → retry).

### 3.5 Personal data and phone numbers

- [ ] No `select('*')` on `payments`, `tenant_users`, `retail_shops`, `otp_challenges` (column grants: `*` fails or leaks).
- [ ] No read of `retail_shops.contact_phone` or `otp_challenges.destination_phone` (out of the `authenticated` grant).
- [ ] Buyer contacts only from `order_contacts` (the ZSM and the order's TM); never on order lists.
- [ ] No phone, BVN, account number or email rendered where the role is not entitled; nothing personal in URLs, analytics
      events or client logs (Vercel Analytics, Sentry browser SDK scrubbing).

### 3.6 Auth and roles

- [ ] Every web persona is a **password** person (B8a): platform roles and every tenant role except shop owner and POS agent.
      Sign-in uses `signInWithPassword`. An emailed-code sign-in is refused with 403, and a session that did not start with a
      password carries no tenant (`password_setup_required`). A first or forgotten password uses the recovery email
      (code + link to `/reset-password`).
- [ ] The UI reads roles from the JWT for display only; the database decides. TENANT_ADMIN is read-only except A7 tickets:
      every write control is hidden for it.
- [ ] Who invites (`invite_tenant_user`): the ZSM (TM, ASM, DSM, DSA, ZSA, ASA, POS agent, STOCKIST in their zones) and the
      CSM (LOGISTICS_MANAGER, TENANT_ADMIN, FINANCE_OFFICER). Only a platform administrator appoints a ZSM or a CSM.
      The DSA registers premise retailers in the app.

### 3.7 The account-creation gap (found 2026-12-15, affects the app too)

`invite_tenant_user`, `register_premise_retailer` and the appoint RPCs call `resolve_verified_account`, which needs an
**existing** `auth.users` row with a confirmed email (or phone). Self-sign-up is off (`enable_signup = false`). Nothing in
this repository creates that account outside the seed. So a person who has never had a Teafair account cannot be invited or
registered. Check whether TeafairWeb creates accounts (and how). If it does so with the service-role key in a Vercel
function, that breaks Ruling 46 rule 2. Proposed fix, needing a ruling: a reviewed Edge Function (e.g. `account-invite`) that
checks the caller's JWT and role, creates the account with `email_confirm` through the Admin API, then runs the invite RPC
**on the caller's JWT**. It would be listed in `service-role-guard`.

### 3.8 Proxies and client IP

If the storefront calls the gateways through its own API routes, Supabase sees Vercel's address. That breaks the per-IP
throttles and the consent IP (R19). Prefer direct browser calls to the public gateways. If a proxy is kept, it must forward
the real client IP in the header `client-ip.ts` trusts.

### 3.9 Security headers and the R46 scan

- [ ] Port `secret-scoping` (Ruling 46 rule 3) to the TeafairWeb repository and CI.
- [ ] CSP allowing only the Supabase project, Turnstile and Paystack origins.

## 4. Step 3: the gap register (filled after steps 1–2)

| # | Severity | Area | Finding | Evidence (file:line / Vercel setting) | Proposed fix |
|---|---|---|---|---|---|
| G1 | High | backend | Account creation for first-time invitees (3.7) | `resolve_verified_account`; `enable_signup = false` | ruling + `account-invite` gateway |
| G2 | High | deploy | Remote at A1/A2 vs branch at B9 (3.1) | CLAUDE.md remote state | per-environment target decision |
| … | | | | | |

Severity: **High** = security, data exposure or a broken money/auth path; **Medium** = broken feature or deploy drift;
**Low** = hygiene.

## 5. Exit criteria for Phase 1

- The repository is cloned, builds locally against the local stack, and its type check passes against freshly generated types.
- The gap register is complete and reviewed by the user, and each High has an agreed fix.
- Each Vercel environment is mapped to its Supabase project, its origins are listed for `WEB_ALLOWED_ORIGINS` and the Auth
  redirect URLs, and there is no secret in a public variable.
- Fixes are planned as their own slice. Nothing is deployed to Vercel or the Supabase remote until explicitly asked.

## 6. After Phase 1 (outline only)

- **Phase 2, Infobip WhatsApp:** a new adapter behind `_shared/messaging/router.ts` (replacing Meta Cloud API calls), the
  `teafair_otp` and delivery-code templates approved on Infobip, Redis rate limits unchanged, secrets as function secrets only.
- **Phase 3, Slice B10 Paystack:** the app's bank transfer through Paystack, opening the B8c payment gate
  (`trade_payment_cleared` already accepts a SUCCESS non-Monvelo payment).
