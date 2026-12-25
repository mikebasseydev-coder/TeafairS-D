# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Project

Teafair is a **multi-tenant Route-to-Market (RTM) and embedded-liquidity
platform** for African FMCG supply chains. Several brand owners (Nestlé,
Unilever, …) run their own distribution networks on one Supabase deployment,
over a shared registry of retail shops. **Teafair is itself a tenant**
(`TEAFAIR`), selling its own house brands.

Third-party POS agents (Moniepoint, OPay, PalmPay) act as liquidity nodes that
replace high-interest street credit for shop owners. **Paystack is the
exclusive collection engine** and splits each partner's commission natively
through Subaccounts.

## The governing document

**`docs/superpowers/specs/2026-10-05-multi-tenant-rtm-foundation-design.md`
(Spec A) is the authority.** Read its §2 locked decisions before changing
anything structural. The August and September 2026 specs and plans it
superseded have been removed; git history still holds them.

Spec A is the first of four (§12): B app shell, C RTM core, D money and
integrations. Its implementation runs in four phases (§14).

## Repository state

**Git and deploy status are separate (verified 2026-11-19).** Everything below,
A6 to A8 included, is on `main` and synced to GitHub `origin/main`. In the
table, "built locally, not pushed" means **not deployed to the Supabase
remote**; it says nothing about GitHub. The remote's own state is under
Commands below.

| Path | Status |
|---|---|
| `supabase/` | **Phases 1–3 done**: 126 migrations, 4040 pgTAP assertions in 78 files, 36 Edge Functions, 441 Deno unit and security tests (local `main`, 2026-11-08); addenda A1 (web storefront) and A2 (buyer contact privacy) pushed to the remote on 2026-10-15; Spec D1 (web money loop), addendum A3 (web chat and ticketing), addendum A4 (internal staff messaging) and addendum A5 (refund policy, WhatsApp-verified checkout, fulfilment, support photos) and per-tenant sale categories with NAFDAC numbers break-bulk wholesale packs and Teafairweb retail pricing (no discounts, transport fare, POS agent commission), Sentry observability, and auth hardening with the Send SMS (WhatsApp) and Send Email (Resend) hooks, A6 Monvelo Step 1 and the A6 §15 domain separation (`web_*` and `monvelo_*` names; the `fintech_*` names are gone), and A6 Step 1c (CSM, contact reports, zero-backdoor citations) and Step 2 (supply days, pledges, trade orders, stock reservation, operational states, financings, claims, the tenant ledger) built locally, not pushed; A6 Step 3 (funding over Paystack bank transfer with the payer binding, dispatch, the shop owner's delivery and repayment codes, the late charge, the money sweep, Monvelo refunds) built locally, not pushed; the A6 §19.4 addition (the open exposure cap (₦1,000,000 since the A6 §21 tenfold scaling of 2026-11-03; it was ₦100,000), REFUND_DUE freeing room at once, the pledge restored when the refund is confirmed, the lender reconciliation summary for agents, ZSAs and ASAs) built locally, not pushed; the A6 §20 market-maker allowance (a claim blocked only by the exposure cap is held 15 minutes; since A6 §22 (2026-11-03) the zone's ZSA or the area's ASA decides, the ZSM oversees read-only and decides only when no field agent is eligible; never the raiser nor a member of the agent; up to ₦3,000,000 without seeing the agent) built locally, not pushed; the agent exposure meter `get_monvelo_agent_exposure(p_agent_id uuid default null)` (members and Monvelo staff only, 42501 for everyone else; A6 §21.3) built locally, not pushed; the two deferred Step 1c/2 minors (claims, hold allows and TM approvals refuse an ended supply day live; ZSM nomination reads scoped to their zones) built locally, not pushed; addendum A7 (tenant support tickets for TENANT_ADMIN to the CSM or the MONVELO_OPERATOR pool, and buyer and tenant ticket emails through `email_outbox` and the `email-outbox-send` cron function) on `main` (the feature branch is gone), not deployed; addendum A8 (Monvelo cover: GIT at dispatch for the tenant, stock cover at delivery for the funding agent by the shop's own verified policy or an auto-policy paid from the agent's rebate, loss claims and `CLOSED_BY_CLAIM`, the declarations outbox, `monvelo-insurance-declare`, `monvelo-insurance-webhook`, `monvelo-cover-upload`; MOCK and MANUAL insurers only) **merged into `main`** (2026-11-08, `f3d15b0`) and on GitHub, not deployed to the Supabase remote; rulings and deferred findings archived at `docs/superpowers/archive/2026-11-07-addendum-a8-monvelo-cover-ledger.md`; admin provisioning and batch loads (`provision_tenant`, `upsert_tenant_skus`, `post_opening_stock`; migration `20261127120000`, pgTAP 084; 2026-11-27) on `feat/auth-email-first`, not deployed. See `supabase/CLAUDE.md` |
| `docs/superpowers/specs/2026-10-05-…` | Spec A — the authority |
| `docs/superpowers/specs/2026-10-15-web-…` | Addendum A1 to Spec A — web storefront, agent codes, terminal venues |
| `docs/superpowers/specs/2026-10-15-buyer-…` | Addendum A2 to Spec A — buyer contact privacy |
| `docs/superpowers/specs/2026-10-21-addendum-a3-…` | Addendum A3 to Spec A — web chat and ticketing |
| `docs/superpowers/specs/2026-10-21-addendum-a4-…` | Addendum A4 to Spec A — internal staff messaging |
| `docs/superpowers/specs/2026-10-23-addendum-a5-…` | Addendum A5 to Spec A — refund policy, WhatsApp-verified checkout, fulfilment and delivery code, support photos (built locally, not pushed) |
| `docs/superpowers/specs/2026-10-28-addendum-a6-…` | Addendum A6 to Spec A — Monvelo (B2B trade financing) and §15 domain separation (built locally, not pushed); §16–§18 (Step 1c and Step 2: CSM, TENANT_ADMIN, LOGISTICS_MANAGER, contact reports, the tenant ledger, stock, operational states, financings and claims) built locally, not pushed; plan at `docs/superpowers/plans/2026-10-29-monvelo-step1c-step2.md`; §19 (Step 3 calls: funding, delivery, repayment) built locally, not pushed; plan at `docs/superpowers/plans/2026-10-31-monvelo-step3-funding-repayment.md`; §20 (the market-maker allowance) built locally, not pushed; plan at `docs/superpowers/plans/2026-11-02-monvelo-market-maker-allowance.md`; §21 (the limits scaled to ₦1,000,000 and ₦3,000,000; §21.3 the agent exposure meter RPC) built locally, not pushed; §22 (field agents decide holds) built locally, not pushed; §23 (2026-11-27: ZSA/ASA field scope and dashboard, TM oversight, platform partner codes and kinds, the 200 m radius, pairing, the 15:00 Lagos cutoff for next-day supply, the owner's codes by email) built locally, not pushed |
| `docs/superpowers/specs/2026-11-05-addendum-a7-…` | Addendum A7 to Spec A — tenant support tickets and ticket emails (built locally, not pushed); plan at `docs/superpowers/plans/2026-11-05-addendum-a7-tenant-support-and-ticket-emails.md` |
| `docs/superpowers/specs/2026-11-07-addendum-a8-…` | Addendum A8 to Spec A — Monvelo cover (merged into local `main` 2026-11-08, not pushed; §15 pre-underwriter policy and onboarding terms); plan at `docs/superpowers/plans/2026-11-07-addendum-a8-monvelo-cover.md` |
| `docs/spec-b-client.md` | **Spec B — the client, approved 2026-11-27**: the TeafairWeb / Teafair RTM boundary, store tiers, the RPC and gateway map, write path, offline queue, auth and PIN, slices B1–B4 with Playwright checks |
| client app | **slices B1 (scaffold, tokens, shared UI, gallery), B2 (email sign-in, invitations, the PIN, the persisted theme; device-checked on Android 2026-11-29), B3 (the role shells, header, tenant switcher), B4a (field-manager dashboard), B4b (live Monvelo dashboards), B4c (the ZSA/ASA Today home; migration `20261205120000`, pgTAP 089) and B4d (the shop owner's Restock home and the `restock-read` gateway; migration `20261206120000`, pgTAP 090) and B5 (the offline queue in `src/shared/network/queue/`, Needs attention, team chat; migration `20261207120000`, pgTAP 091) and B5b (Deliveries with a queued dispatch and online-only delivery codes, the agent's Fund, tenant-scoped realtime for chat and tickets; migration `20261208120000`, pgTAP 092) and B6 (the manager Account and Action Inbox for the ZSM, TM and ASA from the header's Account button; migration `20261209120000`, pgTAP 093) and B7 (the PureRigin trade catalogue and field checkout: ZSA/ASA order through the queue with cash, transfer or Monvelo; migration `20261210120000`, pgTAP 094; amended 2026-12-08: shop owners order for their own shop from Restock, Monvelo for every shop with onboarding on demand at checkout, the cart and shop sheet above the keyboard; migration `20261211120000`, pgTAP 095; 2026-12-09: the Monvelo consent step first (migration `20261212120000`), an offline cold start keeps the session and a 12-hour PIN unlock; 2026-12-10: the queue drains on reconnect, and the checkout read says when consent is on file (migration `20261213120000`); the server's reachability (`src/shared/network/reachability.ts`): a read or write that reaches the server again wakes the queue and the live reads, a network failure backs off 30 s at most; B8a (2026-12-11): staff sign in with a password, shop owners and POS agents with the emailed code, a reset code sets a first or forgotten password, the B4a direct-sales dashboard moved from the DSA to the DSM (Direct Sales Manager; no district geography); migration `20261214120000`, pgTAP 096; signed off on the Redmi 2026-12-12) and B8b (2026-12-12: the STOCKIST's Today, Orders, Stock and Account tabs; cash and transfer trade orders routed to the territory's depot; confirm, refuse, and dispatch with the owner's emailed 6-digit code; "Call shop" through the audited `get_active_delivery_contact`; Payout & verification for every field and fulfilment persona, where the raw BVN and account number live only in `agent_payout_profiles`, which no API role but `service_role` reads; shop phones out of the `authenticated` grant; migrations `20261215120000`-`20261215120200`, pgTAP 097 and 098, the `trade-*` gateways) and B8c (2026-12-13: the logistics manager's Central/Regional warehouse workspace in `src/features/warehouse/` (shared with the STOCKIST's depot), the FINANCE_OFFICER role and Transfers tab in `src/features/finance/`, the BANK_TRANSFER settlement paid before dispatch behind Finance's clearance, cash and transfer on delivery only where a stockist delivers; migrations `20261216120000`-`20261216120100`, pgTAP 099) and B8d (2026-12-14: stockist depots as SLA-governed consignment centres; customers pay Teafair directly, so new trade orders are bank transfer or Monvelo; a depot ships only what Finance cleared and the LM released; the SLA handling fee on each verified delivery; the LM's and TENANT_ADMIN's live Stockists view and the daily Lagos close of business, signed off by the LM and read by Finance; realtime nudges through `trade_live_signals`; `src/features/consignment/`; migration `20261217120000`, pgTAP 100) and B9 (2026-12-14: the PREMISE_RETAILER (zero inventory, password and PIN, under a DSA, territories only) books bank-transfer-first orders by SHOP_PICKUP from a paired shop's shelf, STOCKIST_PICKUP or DIRECT_DISPATCH; the DSA (and DSM) registers and pairs retailers; the shop owner hands a pickup over with the collector's 6-digit code and only then earns 100% wholesale stock credit plus ₦100 a unit, redeemable on its own restock; `src/features/reseller/`, `src/features/dsa/`, `src/features/pickup/`, the `trade-pickup-ready` gateway; migrations `20261218120000`-`20261218120100`, pgTAP 101) and the B9 follow-up (2026-12-15: Book Order offline from the saved shelf (Redmi 1.7), a bounded session refresh after an accepted invitation (the B2 "No access yet" flash), governed premise commission rates 500/150/50 bps with a per-order snapshot, changed only by the CSM citing a FEES contact-report decision (migrations `20261219120000`-`20261219120100`, pgTAP 102), Account → Training guide & sandbox for every role (`src/features/training/`, client-only practice) and the persona onboarding video scripts in `docs/onboarding-scripts/`, generated from the same guides; Monvelo on DSA-booked premise sales was dropped 2026-12-15; its draft addendum is archived) and G1 (2026-12-16: the `account-invite` gateway creates a confirmed, passwordless account for a first-time invitee after `begin_account_invite` checks the inviter's role, scope and rate on their own JWT; never TENANT_ADMIN, CSM or ZSM; the DSA's registration uses it; migration `20261220120000`, pgTAP 103; Redmi 14C walkthrough passed 2026-12-16; `Screen` keeps auth and PIN fields above the keyboard at 360 dp) on `feat/auth-email-first`**; delivery photo proof waits (needs `expo-image-picker`); the INFORMAL_STOCKIST home is deferred (no such Teafair role). A feature-based `src/` (see "Frontend standards" below). `frontend/`, `apps/` and `docs/features/` were removed (§13) |

Phase 4 (client offline queue) needs the Spec B app shell.

## Architecture in one screen

```
Android app (React Native/Expo, MMKV offline queue)
  │ POST /functions/v1/<name>   Authorization: Bearer <user JWT>
  ▼
Edge Function gateway (Deno)    JWT, Zod, PIN, Paystack/KudiSMS/KYC IO
  │ forwards the caller's JWT — never the service-role key for user work
  ▼
Postgres SECURITY DEFINER RPC   the transaction: idempotency, live
                                membership + role check, writes, audit
```

Supabase only: Auth with a Custom Access Token Hook, Vault, Deno Edge
Functions, `pg_cron`, PostGIS, plus Upstash Redis (over HTTPS, from Edge
Functions only, disposable state only; see "Redis architecture and
guardrails"). **No Azure, no Prisma, no server of our own.**
Android only at launch; the Windows HQ client is deferred.

## Rules that hold everywhere (Spec A §9)

- **No direct client writes.** `authenticated` has `SELECT` only. Every
  mutation is a `SECURITY DEFINER` RPC.
- **Never accept `tenantId` from a client.** The tenant comes from the JWT
  (`public.jwt_tenant_id()`) and is re-verified **live** against
  `tenant_users`. Claims propose; the database decides.
- **Never call an RPC from a user-facing Edge Function with the service-role
  key.** Forward the caller's `Authorization` header.
- **Nothing in the `auth` schema.** Helpers live in `public` and read claims
  through `auth.jwt()`, never `current_setting('request.jwt.claim.*')`.
- Every `SECURITY DEFINER` function pins `SET search_path = public, pg_temp`.
- RLS policies are `FOR SELECT` only, using `(select auth.uid())` and
  `public.*` helpers — never a per-row correlated subquery.
- Every mutation takes a client-generated `p_idempotency_key uuid` first,
  generated at enqueue time, not send time.
- `bvn_nin_hash` lives only in `user_secure_profiles` (owner-only).
- Buyer contact details live only in `order_contacts` (the ZSM and the order's TM).
- `teafair_agent_id` is `NOT NULL` on `orders`, `payments`,
  `web_commissions`; nullable on `audit_logs` only for cron/webhook rows.
- Naming: the `fintech_liquidity_*` migration files keep their historical names; they hold OTP, the Paystack webhook and D1 money. The domains are `web_*` (storefront) and `monvelo_*`; web never touches Monvelo (A6 §15).
- Workflow statuses are `text` + `CHECK`; stable sets are enums.
- Money `NUMERIC(15,2)`, quantities `NUMERIC(14,3)`, timestamps `timestamptz`.
- `.env` / `.env*.local` are gitignored. Never hardcode Supabase URLs or keys.
- **Ruling 46 (service-role key standard)**, detailed in `supabase/CLAUDE.md`:
  (1) API keys are read only through `_shared/core/keys.ts`, which prefers the
  `sb_secret_` / `sb_publishable_` keys and falls back to the legacy keys.
  Every secret key has full `service_role` power: a key's name is for
  revocation, not scope. (2) Only reviewed system and public functions reach
  the secret key, each authenticating its caller first. No Monvelo gateway
  holds it, and the database still decides every write. (3) No secret is ever
  under `EXPO_PUBLIC_`, `NEXT_PUBLIC_` or `VITE_`, or in a client tree. The
  tests `service-role-guard`, `secret-scoping` and `keys` enforce all three.

## Redis architecture and guardrails (user decision 2026-12-02)

Redis is a disposable sidecar to PostgreSQL, never a second store. The code is
`supabase/functions/_shared/cache/redis.ts` (the only module that imports
`@upstash/redis`, pinned in `_shared/core/deps-redis.ts`); unit tests beside it run
in memory (`createMemoryRedisAdapter`), with no network and no Docker.

- **Transport.** Edge Functions only, over HTTPS with `@upstash/redis`
  (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`), so an isolate never
  opens a TCP socket. Production is Upstash. Locally,
  `docker-compose.redis.yml` runs `redis:7-alpine` (32 MB, `volatile-lru`, no
  persistence) behind `serverless-redis-http` on `127.0.0.1:8079`; the edge
  runtime reaches it at `host.docker.internal:8079`. `pnpm dev:redmi` starts or
  reuses it and writes the two variables into `.env.app.local`
  (`api-test-env.mjs --redis`). `pnpm redis:up` / `pnpm redis:down`. The API
  and Playwright envs drop every `UPSTASH_REDIS_*` value, so local runs never
  reach a real Upstash and run without Redis.
- **The app never talks to Redis.** No Redis URL or token in the client, in
  any client-prefixed variable, or in `src/`; the R46 `secret-scoping` test
  fails on any of them and on an import of the Redis module in a client tree.
- **Scope: ephemeral state only.** Orders, stock ledgers, payments,
  commissions, audit logs and every other record live in PostgreSQL under
  RLS. Geo and presence are out of scope.

  | Key | TTL | Use |
  |---|---|---|
  | `dash:{tenantId}:{userId}:{role}:{bucket}` | 60 s (`EX 60`, the maximum `setCachedJson` accepts) | dashboard KPI read cache (`dashboard-read`, B4a); the shop owner's buy again and invoices (`restock-read`, bucket `restock`, B4d) |
  | `dash:{tenantId}:idx` | 2 × the entry TTL | that tenant's cache keys, for invalidation without `SCAN` |
  | `idem:paystack:{reference}` | 24 h | `process-payment` charge.success lock (`SET NX EX`), live |
  | `idem:sync:{tenantId}:{batchId}` | 1 h | offline-sync batch lock (no sync endpoint yet) |
  | `rl:otp:email:{sha256 prefix}` | the window | sign-in code emails per address (`send-auth-email`, live) |
  | `rl:sms:phone:{sha256 prefix}` | the window | SMS per number before KudiSMS (the message router), live |

- **Keys are built by `redisKeys` only.** Builders validate every part (UUIDs
  for tenant, user and batch; an upper-case role; a short bucket) and throw
  otherwise. Every tenant-scoped key carries the tenant id, so TEAFAIR and
  SUREACH never share an entry. Emails and phone numbers are normalised and
  hashed (SHA-256 of `domain:value`, 16 hex characters) by the builder itself.
  No raw email, phone, PIN, code or JWT goes into a key or a value.
- **Invalidation** is a key deletion (`invalidateTenantDashboard(tenantId)`)
  from the mutation's own Edge Function after its RPC succeeds (approvals,
  order creation, stock adjustments, the Paystack webhook). Never from SQL: no
  database trigger or `pg_net` call writes to Redis. Nothing reads the cache
  yet (the dashboards are B4, on hold), so no function invalidates yet.
- **Locks are an optimisation; PostgreSQL decides.** A Redis lock only spares
  duplicate work; the database's unique constraints and idempotency keys stay
  the financial truth. A lock holds `processing` until
  `completeIdempotencyLock` marks it `done`; release it when the work fails
  (`releaseIdempotencyLock`), or a provider's retry waits out the TTL. The
  Paystack webhook (`process-payment`, charge.success only, after the
  signature and the replay window, before Verify): a duplicate of a settled
  reference is 200 `duplicate` (Paystack stops retrying), one still in flight
  is 409 `WEBHOOK_IN_PROGRESS` (Paystack retries later), a failure frees the
  lock. Refund events and `reconcile-funds` take no lock.
- **Failure rules.** Read cache (`getCachedJson`, `setCachedJson`,
  `invalidateTenantDashboard`): fail-open within 150 ms; a warning
  (`redis.degraded`, URL and token redacted), then the caller reads
  PostgreSQL. Locks and rate limits (`acquireIdempotencyLock`,
  `checkRateLimit`): `duplicate` maps to 409 and `allowed: false` to 429; on a
  Redis error or timeout (300 ms) they return `degraded` and let the request
  through. Unset or placeholder variables give the same fail-open client and
  one `redis.unconfigured` warning; a plain-http URL is accepted only for a
  local host.
- **Sign-in codes** (`send-auth-email`): after the access check, 5 codes per
  address per 15 minutes (`AUTH_EMAIL_OTP_RATE_LIMIT`, `<count>/<seconds>`),
  else the hook's 429 (the app shows its rate-limited copy). GoTrue's own 60 s
  per user still applies. `pnpm auth:otp --mint` skips the hook, so it never
  counts.
- **SMS** (`_shared/messaging/router.ts`, every caller of
  `messageRouterFromEnv`): 5 SMS per number per 15 minutes
  (`SMS_RATE_LIMIT`), counted only when the router falls back to SMS, never
  for WhatsApp. Past it KudiSMS is not called and the router throws
  `MessageRateLimitedError` (a `MessageDeliveryError`, so delivery codes
  stay "not sent"); `otp-issue` answers 429 `SMS_RATE_LIMITED`, the parked
  `send-auth-sms` the hook's 429.
- **Remote (set 2026-12-02, rotated 2026-12-25):** `UPSTASH_REDIS_REST_URL`
  and `UPSTASH_REDIS_REST_TOKEN` are function secrets on the production
  project, for an Upstash database in the owner's own account. Its name and
  region are in the Upstash console, never in the repo. Keys hold tenant and
  user ids and hashed identifiers, never a raw email, phone or code; a hashed
  address may still count as pseudonymous personal data under the NDPA. No
  local file or script holds these values: local runs use the sidecar only. The
  deployed functions predate this layer: Redis is used only once
  `send-auth-email`, `process-payment` and the router's callers
  (`otp-issue`, `order-dispatch`, `order-delivery-pin`,
  `checkout-phone-verify-start`, `send-auth-sms`) are redeployed from this
  code. Never print or commit the values; `supabase secrets list` shows
  digests only.
- Integration check against the sidecar:
  `deno test --node-modules-dir=none --allow-net --allow-env supabase/functions/_shared/cache/redis.integration.ts`
  (refuses any non-local URL).

## Frontend standards (Spec B; approved 2026-11-27)

Spec B (`docs/spec-b-client.md`) is **approved** (2026-11-27). Its slices
are built one at a time, each on the user's go-ahead. The rules below are recorded there; where the two differ,
`docs/spec-b-client.md` wins.

- **Stack:** React Native + Expo + TypeScript, NativeWind, feature-scoped
  Zustand stores, MMKV offline queue (Spec A §7). **`pnpm` only** for the app
  (`node-linker=hoisted` for Expo). The Supabase side stays Deno.
- **Targets:** iOS and Android (this amends Spec A §2 item 11, "Android
  only"), phones in portrait (~390–430 px) and tablets/foldables in portrait
  and landscape with multi-column layouts, through NativeWind `sm:`/`md:`/`lg:`
  and `react-native-safe-area-context` (notches, dynamic island, nav bars).
- **Layout:** `src/features/<feature>/` (components, screens, hooks, services,
  store) and `src/shared/` (`tokens/`, `storage/`, `network/`, `components/`).
  Features never import each other's internals; they share only through
  `src/shared/` or a feature's public barrel `index.ts`. Monvelo is its own
  feature and never shares a store or service with the web/storefront code
  (A6 §15). This replaces Spec A's flat `src/` (§12, §7.1 `src/store/`).
- **Write path (ruling 2026-11-25).** The app reads through RLS (`SELECT`
  only). It writes in one of two ways, both under the user's JWT and both
  through `src/shared/network/`:
  1. **an idempotency-keyed `SECURITY DEFINER` RPC** through PostgREST
     (`supabase.rpc`), `p_idempotency_key` first, for every write that has
     no gateway (most of them: invitations, PINs, tickets, chat, Monvelo,
     RTM);
  2. **an Edge Function** wherever a gateway exists for that operation: PIN
     checks (`requirePin`), WhatsApp codes, Paystack, Storage upload slots,
     and other external IO. Never call the RPC behind a gateway directly
     (A5: `order-delivery-confirm`, not `mark_order_delivered`).

  Both follow the §3.5 error contract, so the offline queue treats them
  alike. The app never writes to a table, never sends a `tenantId` (a
  membership is named by `tenant_users.id`; `set_active_tenant` is the one
  exception), and never holds a secret key (Rules above, Ruling 46). This
  replaces Spec A §3.4's gateway inventory, which is out of date.
- **Tokens:** `src/shared/tokens/` is the single source of the `FIGMA.md`
  `teafair-*` values and exports the NativeWind preset that
  `tailwind.config.js` consumes. No hex values and no stock palette classes
  (`emerald-500`, `slate-900`) in components.
- **Design workflow:** every screen follows `.claude/awards-mobile-workflow.md`
  (references, three concepts, the 8/10 critique loop).
- **References:** curated images in `.claude/references/<feature>/` (folder
  named after the `src/features/` directory, e.g. `rtm/`) and screenshots
  from `scripts/harvest-ui.js` in `.design-refs/` are both git-ignored. In
  `.claude/` only the workflow file is tracked; local settings, worktrees and
  locks stay ignored.

## Verification checklist (every slice)

```bash
pnpm typecheck && pnpm lint && pnpm test:deps && pnpm test:unit
~/.deno/bin/deno test --node-modules-dir=none --allow-env --allow-read supabase/functions/
supabase db reset && supabase test db && pnpm db:seed
pnpm export:web:local && pnpm test:app
```

`pnpm test:deps` (`scripts/check-deps.mjs`) fails on an import cycle, a
feature importing another feature (only the `auth`, `tenant` and `shell`
barrels are allowed), one component name in two features, an orphan file
under `src/`, and a feature with neither a `store/` nor a `// Stateless:`
line in its `index.ts`. Its own tests: `pnpm test:deps:self`.

## Commands

```bash
supabase start          # local stack (needs Docker Desktop running)
supabase db reset       # wipe local DB, replay every migration
supabase migration up   # apply only new migrations
supabase test db        # run all pgTAP tests — look for "Result: PASS"
```

**Device session (Android phone over USB, after `supabase start`):**

```bash
pnpm dev:redmi                      # adb reverse 8081/54321/8097, fake Resend,
                                    # the Redis sidecar, functions
                                    # (.env.app.local), Metro; then
                                    # warms the auth hooks and starts com.teafair.rtm
pnpm auth:otp [email]               # newest sign-in code (default redmi-tm@rtm.local),
                                    # copied; --mint mints one with no email,
                                    # --adb types it on the phone
```

- `dev:redmi` keeps the tunnels up: every 2 s it checks `adb reverse --list`
  and restores a lost one (`scripts/adb-tunnels.mjs`, tested by
  `node --test scripts/adb-tunnels.test.mjs`). Turning Airplane Mode off with
  USB tethering on re-enumerates the USB link and restarts adbd, which drops
  every tunnel. After a restore, reload the app for live reload; the
  "Disconnected from Metro" toast is hidden in `index.js`.
- `dev:redmi` needs the debug build installed once (`pnpm android`) and
  `.env.local` pointing at `http://127.0.0.1:54321`; it refuses a non-local
  URL. `ANDROID_SERIAL` picks a phone when several are attached. A fake
  Resend or Metro already on its port is reused. Re-run it after replugging
  the phone (the `adb reverse` tunnels drop).
- The functions are served with `supabase/functions/.env.app.local`
  (`scripts/api-test-env.mjs --app`), never `supabase/.env`, which only feeds
  `config.toml`. Without it the stack's default edge runtime has no Resend
  settings and the Send Email hook answers 500.
- `auth:otp --mint` uses the local admin API (`generate_link`). It skips the
  hook's access check, replaces any code already sent, and starts GoTrue's
  60 s resend window for that user. It refuses an address with no local
  account, because `generate_link` would create one.
- In a dev build on a local stack, the code screen has a "Fill code (dev)"
  button reading the fake Resend over the tunnel. Every email the local
  functions send (sign-in codes, the B8b delivery codes) is printed in the
  `dev:redmi` terminal with its code and listed, newest first, at
  `http://127.0.0.1:8097/emails` (`?to=` filters by any part of an address).
  The inbox is in memory: restarting the fake empties it. The code screen's
  dev button is required behind
  `__DEV__` (absent from release bundles) and renders only for a
  `127.0.0.1`/`localhost`/`10.0.2.2` Supabase URL.

Linked to remote project `vwmjyfjdwrohfizljxrq`. **G2 (2026-12-16):** the
**Supabase remote** has all 157 migrations (through `20261220120000`, G1) and
all 43 Edge Functions, every one deployed from `feat/auth-email-first` at
`5c89ef2` (production held 2 tenants and 1 profile, so every pre-push check
was empty). Still open: the Auth dashboard settings, `AUTH_EMAIL_FROM`,
`SUPPORT_EMAIL_FROM`, `WEB_SUPPORT_TICKET_URL`, a correct `AUTH_SITE_URL`
(gap register G4, G5, G9). G15 closed 2026-12-25: the owner set `SENTRY_DSN`
as a remote function secret, for a Sentry project in their own account (the
DSN lives only there). The hook fix `a17a77d` is not deployed. GitHub is separate:
`origin/main` matches local `main` (A6–A8 included). See
`supabase/CLAUDE.md` for the remote secrets and the D1 deploy steps. Nothing
is deployed to the Supabase remote until explicitly asked.
