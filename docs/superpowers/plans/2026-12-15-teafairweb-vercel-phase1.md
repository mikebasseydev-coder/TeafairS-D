# TeafairWeb + Vercel: Phase 1 plan

**Date:** 2026-12-15 · **Status:** steps 1–3 done 2026-12-16 (inspection only); the gap register (§4) awaits the user's review. No fix applied, nothing deployed.
**Order (user, 2026-12-15):** Phase 1 TeafairWeb + Vercel → Phase 2 Infobip WhatsApp → Phase 3 Slice B10 Paystack.
**Scope of Phase 1:** inspect, then list the gaps. **No fixes are made until the gap list is reviewed.**

## 0. Access (resolved 2026-12-16)

- Repository `github.com/mikebasseydev-coder/teafairweb`, cloned at `C:\Users\Master\dev\teafairweb`.
- Vercel project `teafairweb` under the `Teafair` team, linked (`.vercel/`). The CLI runs as `npx vercel@69.2.0`
  (not installed globally). No variable value was printed: values were pulled to a scratch file, tested against
  patterns, and the file deleted. Supabase URL secrets were checked by comparing their SHA-256 digests.
- There is no PDF of this plan; this file is the plan.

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

## 4. Step 3: the gap register (2026-12-16)

### 4.1 What the inspection found

| Item | Finding |
|---|---|
| TeafairWeb code | **None.** GitHub has no commit (`git ls-remote` lists no ref). The clone holds only `.gitignore` (`.vercel`, `.env*`), `.env.local` (Vercel's `VERCEL_OIDC_TOKEN` only, ignored) and `.vercel/`. §2's build checks and §3.3–§3.9's code checks have nothing to inspect, so they become build requirements (4.3). |
| Vercel project | Vite preset; `pnpm install`, `pnpm build`, output `dist`; root `.`; Node 26.x (local 26.13.1); Git `mikebasseydev-coder/teafairweb`, production branch `main`. **No deployment.** |
| Vercel env | Production only: `VITE_SUPABASE_URL` (the production project, ok), `VITE_SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_`, ok), `VITE_SUPPORT_EMAIL` (`support@teafairweb.com`, ok), `VITE_APP_URL` (**`www.teafairweb.com`, no scheme**). No value holds `sb_secret_` or `service_role`. Preview and Development: none. |
| Domain | `teafairweb.com` is on **Vercel nameservers** (Namecheap is the registrar only); the apex → `www` 308 is a Vercel domain redirect. Both hosts answer 404 `DEPLOYMENT_NOT_FOUND`; Vercel sends HSTS `max-age=63072000`. DNS: ALIAS (apex, `*`) and CAA only: **no MX, SPF, DKIM or DMARC.** |
| Supabase remote | `vwmjyfjdwrohfizljxrq`, `eu-west-1`. **129 of 157 migrations applied** (through `20261125130000`, the onboarding PIN); **28 pending** (`20261127120000` admin provisioning … `20261220120000` G1). **36 of 43 functions deployed**; not deployed: `dashboard-read`, `restock-read`, `trade-order-dispatch`, `trade-delivery-code`, `trade-delivery-confirm`, `trade-pickup-ready`, `account-invite`. CLAUDE.md's "29 migrations, six functions" is stale. |
| Function secrets | `WEB_ALLOWED_ORIGINS` = `https://teafairweb.com,https://www.teafairweb.com` (ok). `WEB_CHECKOUT_CALLBACK_URL` = `https://teafairweb.com/checkout/complete` (apex). `AUTH_SITE_URL` matches neither origin. **Absent:** `WEB_SUPPORT_TICKET_URL`, `AUTH_EMAIL_FROM`, `SUPPORT_EMAIL_FROM`, `AUTH_EMAIL_REDIRECT_URLS`, `SENTRY_DSN`, `SEND_SMS_HOOK_SECRET` (parked), `WHATSAPP_ACCESS_TOKEN` (Phase 2). |

### 4.2 Gaps

| # | Sev | Area | Finding | Evidence | Proposed fix |
|---|---|---|---|---|---|
| G1 | High | backend | No account for a first-time invitee | `resolve_verified_account`; sign-up off | **Done** in `2646336`: `account-invite` (local, not deployed) |
| G2 | High | deploy | **Done 2026-12-16** (157/157, 43/43 ACTIVE). The remote lacked the 28 migrations the admin portal needs: `provision_tenant`, `upsert_tenant_skus`, `post_opening_stock` (`20261127120000`), B8a password sign-in, B8b–B9, G1. A portal built on this branch fails on the remote. | `supabase migration list` | Push the 28 in order with each section's deploy notes (`supabase/CLAUDE.md`), deploy the 7 functions, redeploy `auth-verify-claims` and `send-auth-email` (B8a). A separate, approved step. |
| G3 | High | repo | No TeafairWeb code, and with the Git link **the first push to `main` is a production deploy** | empty remote; production branch `main` | Build on a feature branch behind Preview protection; merge to `main` only once 4.3 holds |
| G4 | High | email | `support@teafairweb.com` cannot receive (no MX); Resend cannot send as `teafairweb.com` (no SPF/DKIM); `AUTH_EMAIL_FROM` and `SUPPORT_EMAIL_FROM` are absent, so codes go from Resend's sandbox sender, which delivers only to the Resend account's own address: **real invitees get no sign-in or reset code** | `vercel dns ls`; secrets list | MX for the mailbox provider, Resend's SPF and DKIM, and DMARC, in **Vercel DNS**; verify the domain in Resend; set `AUTH_EMAIL_FROM` and `SUPPORT_EMAIL_FROM` |
| G5 | High | auth | `AUTH_SITE_URL` is neither teafairweb origin: recovery links and the redirect allow-list will not land on `https://www.teafairweb.com/reset-password` | digest check | `AUTH_SITE_URL=https://www.teafairweb.com`; the Auth dashboard's Site URL and exact redirect URLs (`/`, `/reset-password`), no wildcards (not readable by the CLI: check by hand) |
| G6 | High | storefront | No Turnstile site key on Vercel; checkout, phone verification and ticket open all require Turnstile | `vercel env ls` | `VITE_TURNSTILE_SITE_KEY` (public), the pair of `TURNSTILE_SECRET_KEY` |
| G7 | Medium | Vercel env | `VITE_APP_URL` has no scheme: an absolute URL built from it (`redirectTo`, canonical, OG) becomes relative | pattern check | `https://www.teafairweb.com` |
| G8 | Medium | Vercel env | No Preview or Development variables: previews build with no backend, and Preview URLs are not allowed origins | `vercel env ls` | Preview → a staging Supabase project with its own exact origins, or Preview off; **never** the production project for Preview |
| G9 | Medium | email | `WEB_SUPPORT_TICKET_URL` absent: A7's buyer ticket emails (deployed) defer every 5 minutes, for ever | secrets list | `https://www.teafairweb.com/support/ticket` once the route exists |
| G10 | Medium | payments | The Paystack callback is on the apex: an extra 308 hop and a host other than the app's | digest check | `https://www.teafairweb.com/checkout/complete` |
| G11 | Medium | legal | The operator identity for every public page ("Operated by Teafair Ventures", CAC address, `+234` phone, `support@teafairweb.com`) exists nowhere; the Privacy Policy (NDPA 2023: controller; processors Supabase and Upstash in eu-west-1, Resend, Paystack, Sentry when on) and the A5 refund text need counsel | no repo | The user supplies the CAC address and phone; counsel's texts; the refund text ships as a new policy version (R20) |
| G12 | Medium | headers | No `vercel.json`: no CSP or security headers; SPA routes 404 on reload | no repo | SPA rewrite to `/index.html`; CSP `default-src 'self'`, `connect-src` the project origin, Turnstile and Paystack only; `frame-ancestors 'none'`; `Referrer-Policy`, `Permissions-Policy`, `X-Content-Type-Options` |
| G13 | Medium | storage | The app bundles product images (`image_key` → `assets/products/*.webp`); the web has none, and every bucket is private | B7 notes | Ruling: copy the images into the web build, or one public `catalogue-images` bucket. Never cache a signed URL at the CDN; no Vercel image optimisation over private objects |
| G14 | Low | docs | **Done 2026-12-16** with G2. CLAUDE.md's remote state was stale | 4.1 | Corrected with G2's push |
| G15 | Low | ops | `SENTRY_DSN` absent: function errors go unreported | secrets list | Set it with `SENTRY_ENVIRONMENT=production`. **Closed 2026-12-25:** the owner set `SENTRY_DSN` (their own Sentry account) |
| G16 | Low | region | `iad1` is Vercel's Sandbox region, not a function region; the SPA is served from the edge | `project inspect` | If serverless functions are ever added, pin them to `dub1` (near `eu-west-1`) |

### 4.3 Build requirements for the TeafairWeb code (from §3; nothing to inspect yet)

1. Vite SPA on `pnpm`, with `packageManager` and `engines.node` 26 pinned; `pnpm build` → `dist`.
2. One browser client on `VITE_SUPABASE_PUBLISHABLE_KEY`; no `sb_secret_` or service role anywhere; `secret-scoping`
   (R46 rule 3) ported into its CI.
3. Storefront: the public gateways only, called **directly from the browser** (no proxy, so `client-ip.ts` sees the
   buyer); A5 consent fields and phone verification; no discounts; `transport_fare` shown; `?ref=TK-XXXXXX` pre-filled.
4. Admin portal: password sign-in only (B8a) with `/reset-password`; roles from the JWT for display only; TENANT_ADMIN
   read-only except A7 tickets; invitations through `account-invite`; every write an RPC with a `p_idempotency_key`
   made once per attempt; no tenant id except the platform-admin RPCs; the §3.5 error map.
5. Data: types generated **after** G2's push; the new names (`web_pos_*`, `POS_AGENT`, `p_contact`, `create_zone`); no
   `select('*')` on `payments`, `tenant_users`, `retail_shops`, `otp_challenges`; buyer contacts only through
   `order_contacts`; nothing personal in URLs, analytics or logs.
6. Branding: "Teafair Ventures" on every public page; `teafair-rtm` only internally.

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
