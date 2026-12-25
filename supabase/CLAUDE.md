# CLAUDE.md (supabase)

The entire backend. Spec A
(`docs/superpowers/specs/2026-10-05-multi-tenant-rtm-foundation-design.md`) is
the authority; this file is the working summary.

## Status

| Phase (Spec A §14) | State |
|---|---|
| 1. Schema — extensions, enums, 33 tables | done |
| 2. Grants, RLS, write contract, foundation RPCs, brand tiers, escalation cron | done |
| 3. Edge Function gateway (`supabase/functions/`) | done |
| A1. Web storefront — agent codes, venues, public gateways | done |
| A2. Buyer contact privacy — `order_contacts`, till lookup | done |
| D1. Web money loop — routing, settlement, sweeps, refunds, commission release | done (local) |
| A3. Web chat & ticketing — support tables, buyer gateways, staff RPCs, system tickets | done (local) |
| A4. Internal staff messaging — chat channels, direct chats, team/zone rooms, announcements | done (local) |
| A5. Refund policy, WhatsApp-verified checkout, fulfilment and delivery code, support photos, dispute evidence | done (local) |
| Tenant sale categories (NCC licence) and NAFDAC numbers | done (local) |
| Cartons and break-bulk wholesale packs | done (local) |
| Web transport fare | done (local) |
| Sentry observability (Edge Functions) | done (local) |
| Auth hardening (audit H1, H2, M1, L1) and the Send SMS / Send Email hooks | done (local) |
| Domain separation and renames (A6 §15) | done (local) |
| Monvelo (A6) Step 1 | done (local) |
| Monvelo (A6) Step 1c: tenant representation | done (local) |
| Monvelo (A6) Step 2: financing ledger and allocation | done (local) |
| Monvelo (A6) Step 3: funding, delivery, repayment, the money sweep | done (local) |
| Monvelo (A6) §19.4 exposure cap and §20 market-maker allowance | done (local) |
| Monvelo (A6) §21 limits ₦1,000,000 / ₦3,000,000 and the agent exposure meter RPC | done (local) |
| Monvelo (A6) §22 field agents (ZSA, ASA) decide holds; the ZSM oversees | done (local) |
| Monvelo deferred minors: live supply-day end, zone-scoped ZSM nomination reads | done (local) |
| A7. Tenant support tickets and ticket emails (outbox, `email-outbox-send`) | done (local) |
| A8. Monvelo cover (GIT, stock cover, loss claims, declarations, insurer webhook, onboarding terms) | done (merged into local main) |
| Admin provisioning and batch loads (`provision_tenant`, `upsert_tenant_skus`, `post_opening_stock`) | done (local) |
| Monvelo (A6) §23: field scope and dashboard, TM oversight, partner codes and kinds, 200 m radius, pairing, 15:00 cutoff for next-day supply, owner codes by email | done (local) |
| B8b. STOCKIST workspace, the delivery contact just in time, payout profiles | done (local) |
| B8c. Central warehouse (LM) workspace, FINANCE_OFFICER and the bank transfer gate | done (local) |
| B8d. Consignment depots: SLAs, the Finance + logistics release gate, handling fees, live depot stock, daily COB | done (local) |
| B9. Premise-based retailers, DSA pairing, shop pickups and stock credit | done (local) |
| B9 follow-up: governed premise commission rates (500/150/50 bps) and the per-order snapshot | done (local) |
| G1. Accounts for first-time invitees (`account-invite`) | done (local) |
| 4. Client offline queue | Spec B slice B5 built locally (2026-12-04): the queue in `src/shared/network/queue/`, team chat; tenant-scoped chat reads (migration `20261207120000`, pgTAP 091); B5b: Deliveries and funding reads (migration `20261208120000`, pgTAP 092) and tenant-scoped realtime; B6: the manager account and the Action Inbox (migration `20261209120000`, pgTAP 093); B7: the trade catalogue and field checkout (migration `20261210120000`, pgTAP 094); its 2026-12-08 amendment, owner orders and Monvelo on demand (migration `20261211120000`, pgTAP 095) |

Linked to remote project `vwmjyfjdwrohfizljxrq`. **Since G2 (2026-12-16)
the remote has all 157 migrations and all 43 Edge Functions**, deployed from
`feat/auth-email-first` at `5c89ef2` (the hooks first, then the new
functions and the §23 Monvelo gateways, then the rest). The per-section
deploy notes below are history for that push; keep them for a fresh
environment. Remote secrets must use the names
the code reads (see `functions/.env.example`): `otp-issue` needs
`SMS_PROVIDER` (+ `KUDISMS_TOKEN`, `KUDISMS_SENDER_ID` for `kudisms`) and
`auth-verify-claims` needs `AUTH_HOOK_SECRET`, or they fail at boot. Never
`supabase config push`: the hook URI in `config.toml` is local-only. **A1
never deploys without A2**: A1 alone exposes buyer contact details to every
tenant member, and audit rows cannot be scrubbed afterwards.

### Deploying Spec D1

The eight Spec D1 migrations (`20261020120000`–`20261020130300`) and the
functions `reconcile-funds`, `web-commission-release`,
`storefront-locations` and `web-order-status` (plus the changed
`process-payment`, `storefront-catalogue` and `web-checkout`) are local only.
**D1 never deploys without A1 and A2.** Nothing is pushed until explicitly
asked.

**Pre-push checks** (run on the remote first):

1. ONLINE orders that are not PENDING. The legacy cancel only covers PENDING,
   and before D1 the routing columns do not exist, so every such order lacks
   routing and any count above zero makes the `orders_online_routed`
   constraint fail the push:
   `select count(*) from public.orders where channel = 'ONLINE' and status not in ('PENDING', 'CANCELLED');`
2. Web orders already paid under A1 (v1) but still PENDING. The legacy cancel
   will cancel them even though the money was taken, so each needs a decision
   (ship, or refund in Paystack) before the push:
   `select count(*) from public.payments p join public.orders o on o.tenant_id = p.tenant_id and o.id = p.order_id where p.payment_status = 'SUCCESS' and o.channel = 'ONLINE' and o.status = 'PENDING';`

**Order.** Push the D1 migrations, then deploy the D1 functions immediately.
The D1 settlement and storefront migrations drop RPC signatures that the
deployed `process-payment` and `web-checkout` call, so checkout and webhooks
fail in between. Paystack retries webhooks, so a gap of a few minutes is
acceptable; a long one is not. Then create the Vault secrets (Cron jobs,
below).

**Post-deploy setup.** D1 routes every web order (§4). A coded link that works
under A1 refuses with "We don't deliver to this area yet." until its territory
has a `web_fulfilment_warehouse_id` (its own REGIONAL warehouse) or the tenant
has a CENTRAL `web_default_warehouse_id`. Codeless sales go to TEAFAIR and
need its coverage (state or LGA → territory), a warehouse, and an accountable
person: the territory's TM (else the zone's ZSM, else `web_default_agent_id`).
A ZSM of each tenant sets these with:

- `set_territory_web_warehouse(p_idempotency_key, p_territory_id, p_warehouse_id)`
- `set_web_defaults(p_idempotency_key, p_warehouse_id, p_agent_id)` (CENTRAL warehouse)
- `set_territory_coverage(p_idempotency_key, p_state_code, p_lga_id, p_territory_id)`
  (`p_lga_id` null covers the whole state)

Until Spec B exists there is no client: call them through PostgREST
(`POST /rest/v1/rpc/<name>`) with a ZSM's JWT whose active tenant is the one
being set up.

### Addendum A3 (web chat and ticketing)

Four migrations (`20261021120000`–`20261021120300`) and the functions
`support-ticket-open`, `support-ticket-read` and `support-ticket-message` are
local only. **A3 deploys after D1**: it depends on D1's routing (a ticket goes
to the territory's TM, else the zone's ZSM, else `web_default_agent_id`), and
its triggers watch D1's tables to raise system tickets from payment exceptions.

- **Public gateways** (`publicGateway`, service-role RPCs):
  `support-ticket-open` (Turnstile, then `open_support_ticket`; only the
  secret's hash is stored), `support-ticket-read` (`read_support_ticket`) and
  `support-ticket-message` (`add_ticket_message`). The pair
  `(public_reference, secret)` is the buyer's capability; any miss is 404.
  A closed conversation or a throttled buyer gets 422 with the database copy.
  All three need `verify_jwt = false`, already set in `config.toml`.
- **The ticket secret** is HMAC-SHA256(`SUPPORT_TICKET_SECRET_KEY`,
  idempotency key), base64url, so a retried open returns the same secret as
  the lost first reply. `support-ticket-open` needs `SUPPORT_TICKET_SECRET_KEY`
  (32+ random bytes, base64url), `TURNSTILE_SECRET_KEY` (the same secret as
  `web-checkout`; locally with `TURNSTILE_VERIFY_URL` pointing at the fake)
  and `WEB_ALLOWED_ORIGINS`. Without a usable key every open is 503. **Set
  `SUPPORT_TICKET_SECRET_KEY` as a remote Edge Function secret before
  deploying the open gateway.** Rotating it only breaks replays of opens
  still in flight; existing tickets keep their stored hashes.
- **Staff RPCs** (through PostgREST, `authenticated`): `claim_ticket`,
  `reply_ticket`, `update_ticket_status`, `set_ticket_priority`, and the
  ZSM-only `assign_ticket` (pre-purchase tickets that are not CLOSED; an
  IN_PROGRESS ticket goes back to OPEN) and `redact_ticket_customer_data`
  (repeating it with nothing new to redact writes no audit row).
  `close_resolved_support_tickets` is the cron sweep: pure SQL, so it needs
  no Vault secret. System tickets come from `raise_system_ticket`, called by
  triggers on D1's disputed commissions and payment exceptions; they do not
  count toward a buyer's three open tickets per order.
- **Ticket headers are visible to every tenant member**, and so are their
  Realtime events. They carry structure only, no personal data.
- **Handler RLS rule.** The tables are `SELECT`-only. Contacts and messages
  are readable by a ZSM of the tenant, the TM of the ticket's territory, and,
  on PRE_PURCHASE and SYSTEM tickets only, the ticket's accountable or
  assigned person (`my_support_ticket_ids()` for contacts; messages use the
  history helper below). Buyer contact details stay with each ticket's own
  handlers.
- **ORDER tickets follow A2** (user decision 2026-10-21): only the ZSM and the
  territory TM read or act on them. The order's selling agent stays
  `accountable_id` and gets the notification (`{ticket_id,
  public_reference}` only), but cannot read contacts or messages, claim,
  reply, or change status or priority.
- **Claimed tickets are locked.** Once `assigned_to` is set, only the assignee
  or a ZSM can claim, reply, change status or change priority. Everyone else
  gets 42501. Any permitted replier claims an unassigned ticket. The hold
  lapses when the assignee is no longer an ACTIVE member: the ticket is then
  treated as unassigned, and a permitted claim takes it (audited with
  `before.assigned_to`). Notifications likewise skip an inactive assignee or
  accountable person and fall back to every ZSM.
- **Repeat system facts.** A repeat on a RESOLVED system ticket reopens it. A
  repeat on a CLOSED one opens a new SYSTEM ticket whose `previous_ticket_id`
  points at the closed one. `system_key` is unique only among non-CLOSED
  tickets (partial index `support_tickets_open_system_key`).
- **Linked buyer tickets.** A buyer ORDER ticket links to the most recent
  CLOSED ORDER ticket on the same order.
- **Linked history.** Handlers read linked history through
  `my_support_history_ticket_ids()`, which covers the whole chain and gives
  messages only. Contacts stay with each ticket's own handlers through
  `my_support_ticket_ids()`.

### Addendum A4 (internal staff messaging)

Four migrations (`20261022120000`–`20261022120300`), local only. No Edge
Functions and no secrets: staff talk through PostgREST.

- **RPCs** (`authenticated`): `get_or_create_direct_channel`,
  `post_chat_message`, `mark_chat_read`, `hide_chat_message` (ZSM only), and
  the read-only inbox `list_my_chat_channels()`. The tables are `SELECT`-only.
  Team (territory), zone and announcement channels are created by trigger.
- **Access is live-derived.** `my_chat_channel_ids()` computes the caller's
  channels from `tenant_users` on every call; there is no member table, so a
  role or territory change takes effect at once. The internal helpers
  `chat_is_available`, `chat_staff_zone` and `chat_create_group_channel` have
  no grants.
- **Direct chats are private.** Only the two people can read them, and
  `hide_chat_message` refuses them (42501). Rooms are moderated by a ZSM of
  the room's zone; any ZSM of the tenant moderates announcements. A hidden
  message keeps its row with body `[removed]`, `hidden_at` and `hidden_by`;
  the `CHAT_MESSAGE_HIDDEN` audit holds ids and the reason, never the body.
  Hiding twice writes no second audit row.
- **Notifications** use fixed copy and ids only; rooms never notify.
- **Chat writes no audit rows except moderation (user decision).** Posting,
  opening a direct chat and marking read write no `audit_logs` row, because
  ZSMs and TMs read `audit_logs` tenant-wide and it would reveal who messages
  whom. They still use `idempotency_logs`, which only the actor can read.
- **Once a territory or zone has a chat channel it cannot be deleted
  (RESTRICT); clear its channel first in any future admin cleanup.**
- **Realtime.** The publication includes `chat_messages` and `chat_channels`;
  RLS decides who receives each event.
- **For Spec B.** Subscribe to Realtime with `channel_id=eq.` and
  `tenant_id=eq.` filters, because every post updates `chat_channels`. Move
  the announcement fan-out (one `notifications` row per staff member) to a
  queue past roughly 10k staff per tenant.

### Addendum A5 (refund policy, verified checkout, fulfilment, support photos)

Seven migrations (`20261023120000`–`20261023120500`, plus `120310`) and the
functions below are local only. **A5 deploys after A3 and A4** (it changes A3's
`open_support_ticket`, `add_ticket_message` and `reply_ticket`).

- **Refund policy.** `refund_policies` holds `v2.0-food-cosmetics` (FOOD and COSMETICS sellable; the
  category is `central_products.sale_category`). `storefront-refund-policy`
  (GET, cached 5 min) returns the active policy. **The policy text is a
  placeholder and needs legal review before go-live.** Food copy: "Opened food
  items can't be refunded. Report transit damage within 24 hours of delivery
  with photos." Cosmetics copy: "Opened or used cosmetics can't be refunded.
  Patch-test before first use. Report damage or leaks within 24 hours of
  delivery with photos." **Versions are immutable (R20):** a trigger refuses DELETE,
  TRUNCATE and any UPDATE except `is_active` (and `published_at` when
  activating). New wording ships as a new version (`v2.1-food`, and so on),
  inserted inactive and then activated while the old one is deactivated.
  Orders keep pointing at the version their buyer accepted.
- **Verified, consenting checkout.** `web-checkout` now requires
  `accept_refund_policy: true`, `policy_version_tag` and
  `phone_verification_token` (43 chars). The token comes from
  `checkout-phone-verify-start` (Turnstile, then a WhatsApp-only code; throttles
  3 per phone and 10 per IP per hour) and `checkout-phone-verify-confirm` (a
  wrong code is 422, not a raise, so the attempt counter commits). Consent IP
  and verification facts live in `order_contacts`. The cut-off constant for
  ONLINE orders is 2026-10-23. `web_phone_verifications` rows go after 7
  days (`cleanup_web_phone_verifications`, cron
  `cleanup-web-phone-verifications`, 00:50 UTC; no grant).
- **Client IP (R19).** `_shared/commerce/client-ip.ts` is the only reader:
  `cf-connecting-ip`, else the first `x-forwarded-for` hop, and only if it
  parses as an IPv4 or IPv6 literal; anything else is null. Every public
  gateway uses it (checkout, phone verification, ticket open).
- **Message router.** `_shared/messaging/router.ts` tries the Meta WhatsApp
  Cloud API first and falls back to SMS (not for PHONE_VERIFY). Each attempt is
  logged in `notification_logs` (last four digits only). `otp-issue` now uses
  it. The entry carries the caller's active tenant (R18) for DELIVERY_CODE,
  DELIVERY_CODE_RESEND and OTP, so the tenant's ZSMs read it under RLS;
  PHONE_VERIFY is platform-level and logs a null tenant (readable by no API
  role).
- **Support photos.** Private buckets `support-attachments` and
  `delivery-proofs` (JPEG/PNG/WebP, 5 MiB, 3 per message). A photo needs an
  `upload_slots` row first: `support-ticket-attachment` (buyer),
  `support-staff-attachment` (staff), `order-delivery-photo` (delivery). A
  buyer **opens the ticket, requests an attachment, uploads, then posts a
  message with `attachment_ids`** (`support-ticket-message`); a ticket cannot be
  opened with photos. `support-ticket-read` signs download URLs for 600 s.
  **Signed upload URLs live 2 hours** (Storage fixes this; each allows one
  upload because there is no upsert; the DB slot checks size and mime at claim
  and cleanup runs at 24 h). Storage has SELECT policies only. **Staff hold
  long-lived read access:** because staff read through the Storage SELECT
  policies, a staff member can mint a signed download URL of any lifetime with
  their own JWT, and it works until the object is purged (slot redaction or
  cleanup). The spec §9 fallback, gateway-signed staff URLs with no staff
  SELECT policy, would remove this. Deleting is
  asynchronous: slot deletion enqueues paths in `storage_purge_queue`, and the
  cron-invoked `storage-purge` function (every 15 min, `x-cron-secret`) drains
  it through the Storage API.
- **Fulfilment.** `order-dispatch` (WM or ZSM; PIN generated in the gateway,
  hashed by `mark_order_dispatched`, sent through the router),
  `order-delivery-pin` (resend), `order-delivery-photo`,
  `order-delivery-confirm` (RPC `mark_order_delivered`) and
  `order-dispute-evidence` (ZSM; `get_order_dispute_evidence`, audited as
  `DISPUTE_EVIDENCE_VIEWED`, signs photo URLs for 600 s). Web orders only.
  Delivery opens a 24 h damage window; `within_damage_window` is stamped on
  ORDER DELIVERY/PRODUCT tickets.
- **Gateway proof (R16).** `mark_order_dispatched`, `resend_delivery_pin` and
  `mark_delivery_pin_sent` demand the Vault secret `gateway_secret`, equal to
  the functions env `GATEWAY_SECRET`. Create it **once per environment and
  after every `db reset`**, next to `cron_secret`:
  `select vault.create_secret('<value>', 'gateway_secret');`. Missing or
  different, dispatch fails closed (42501). `storage-purge` also needs the
  existing `functions_base_url` and `cron_secret` Vault secrets and `CRON_SECRET`.
- **New secrets (functions env).** `WHATSAPP_ACCESS_TOKEN`,
  `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`, optional
  `WHATSAPP_API_URL` (tests only), `WHATSAPP_TEMPLATE_OTP`,
  `WHATSAPP_TEMPLATE_DELIVERY_CODE`, `GATEWAY_SECRET`. With the first three
  empty the router sends SMS only (and phone verification returns 503).

**Deploy notes.**

1. **Meta must approve the templates `teafair_otp` (authentication, with the
   copy-code button) and `teafair_delivery_code` before deploy.**
2. Storage buckets and policies: **dry-run the storage policies against staging
   first; the fallback is gateway-signed URLs for staff.**
3. Pre-push check on the remote; it must return 0 before pushing
   `20261023120100`: `select count(*) from orders where channel = 'ONLINE' and created_at >= '2026-10-23' and policy_version_tag is null;`
   If not, move the cut-off constant to the push date in a new migration.
4. **Pre-push catalogue check (R21).** `sale_category` defaults to `FOOD`, so
   every existing product becomes sellable under `v2.0-food-cosmetics` on push. List the
   active catalogue per tenant first:
   `select t.code, p.sku_code, p.product_name, p.category from central_products p join tenants t on t.id = p.tenant_id where p.is_active order by t.code, p.category, p.sku_code;`
   Every SKU that is not food or tea gets reclassified to `COSMETICS`,
   `ELECTRONICS` or `TELECOM`, or deactivated, in the same release window. A
   product's category follows its NAFDAC registration and label, not every
   use buyers find for it (user decision 2026-10-23: the coconut oil is
   registered and branded for skin, hair and body, so it is **`COSMETICS`**,
   not `FOOD`). **Post-push:** rerun
   it with `p.sale_category` added and confirm that only food is `FOOD` and
   the coconut oil is `COSMETICS`. Every
   later catalogue load must set `sale_category` explicitly; never rely on the
   default.
5. **Pre-deploy staging check on the client IP (R19).** On staging, call a
   public gateway with forged `cf-connecting-ip` and `x-forwarded-for` headers
   and log which value reaches `clientIp`. Establish which header hosted
   Supabase sets and overwrites, and change `_shared/commerce/client-ip.ts` to
   trust only that header (or that hop of `x-forwarded-for`). Until then the
   per-IP throttle and the consent IP are spoofable; Turnstile and the
   per-phone throttle are the backstop.
6. Create `gateway_secret` in Vault and set `GATEWAY_SECRET` and the
   `WHATSAPP_*` secrets as function secrets; then deploy the functions.
7. Legal review of the placeholder policy text. Versions are immutable (R20),
   so counsel's text ships as a **new version**, e.g. `v2.1-food`, in a new
   migration that inserts it inactive, deactivates `v2.0-food-cosmetics` and activates
   the new one in the same transaction.

**For Spec B (client).** Checkout must send the consent fields and run the
verification flow first (start, then confirm, then checkout with the token;
tokens are single use and expire in 30 min). Use a fresh idempotency key for
every delivery-PIN entry (the stored request omits the PIN, so a reused key
replays the first answer). Open a ticket, then request an attachment, then post
with it. Confirm delivery through `order-delivery-confirm`, not the RPC, to get
the 422 for a wrong or locked code.

**A5 builder rulings.**

- R1: `start_web_phone_verification` takes `p_client_ip inet` for the per-IP limit.
- R2: the router lives at `_shared/messaging/router.ts`, not `_shared/core/messaging.ts`.
- R3: the D1/A1 integration flows send the new checkout fields.
- R4: `support-ticket-attachment` takes no `file_name`.
- R5: `mark_order_delivered` returns `WRONG_PIN`/`LOCKED` as data; the gateway maps them to 422 so counters commit.
- R6: only a ZSM resend resets PIN failure counters and locks; 5 wrong codes lock 30 min, 10 lifetime lock to ZSM.
- R7: extra tests for other-tenant and other-warehouse WMs delivering (42501).
- R8: `get_order_dispute_evidence` is VOLATILE because it writes an audit row.
- R9: a wrong verification code returns `verified:false` data (gateway 422), not a raise.
- R10: pre-push count check for ONLINE orders without a policy tag (above).
- R11: `accept_refund_policy` is checked in the handler for the exact 400 copy.
- R12: Storage deletes go through `storage_purge_queue` and the `storage-purge` cron function; Storage SELECT policies require a live slot.
- R13: `open_support_ticket` keeps its A3 signature; photos attach after opening.
- R14: the bucket migration also enforces bucket settings on a pre-existing bucket.
- R15: the 2-hour signed upload URL lifetime is accepted (Storage-fixed).
- R16: gateway-only proof through Vault `gateway_secret` for dispatch, resend and mark-sent.
- R17: `add_ticket_message` stays service_role-only; `reply_ticket` and `redact_ticket_customer_data` keep their A3 grants. Flagged for final review.
- R18: `notification_logs` gets the tenant from `caller.activeTenantId` for DELIVERY_CODE/_RESEND/OTP, after the RPC succeeded (which proved it is the order's tenant); PHONE_VERIFY stays null; the integration test reads the log as the ZSM through PostgREST.
- R19: the client IP must parse as an IPv4/IPv6 literal, else null; one shared helper everywhere; the trusted header is a pre-deploy staging check (deploy note 5); Turnstile and the per-phone throttle are the backstop.
- R20: `refund_policies` rows are immutable except `is_active` (and `published_at` when activating); a trigger refuses other updates and deletes; counsel's text ships as a new version.
- R21: `sale_category` keeps its `FOOD` default; the deploy notes carry a pre-push and post-push catalogue classification check (deploy note 4).
- R22: user gateways use the service role only for Storage signing and removal and for the `log_message_delivery` write (spec §7, plan Decision 4); see the exception note under "Writing an Edge Function".

**Follow-up outside A5 (Spec A scope), now closed.** Spec A's `issue_otp`
took the code as `p_code`, so a DSA or fintech agent could choose it over
PostgREST. Fixed by the auth hardening below (H2).

### Tenant sale categories and NAFDAC numbers

One migration (`20261024120000_tenant_categories_nafdac`), local only. It
deploys with or after A5, which it extends.

- **`tenant_allowed_categories`** `(tenant_id, category, enabled)` decides
  which categories each tenant may sell. Every tenant starts with `FOOD` and
  `COSMETICS` (trigger on `tenants`). Rows are written by migration only, with
  no RPC, like `refund_policies`; members read their own tenant's rows.
- **TELECOM is Sureach's alone.** Sureach Nigeria Limited holds the NCC
  licence. It is seeded as tenant `SUREACH` with fixed id
  `5eac0000-0000-4000-8000-000000000001`, allowed all four categories. A
  trigger refuses TELECOM for any other tenant: "Only Sureach Nigeria Limited
  holds the NCC licence to sell TELECOM products." TELECOM still needs a
  policy version that covers it before it is sellable on the web.
- **Product guard.** A trigger on `central_products` checks the category on
  insert, on a category or tenant change, and on activation: P0001 "Tenant is
  not authorized to sell products in category <C>." A category cannot be
  withdrawn (disabled or deleted) while the tenant has active products in it;
  deactivate them first.
- **NAFDAC numbers.** `central_products.nafdac_number`: upper-case letters and
  digits in 2 to 6 hyphenated groups, at most 32 characters (`A7-0123`,
  `LG-IKJ-02-2134`). An active `FOOD` or `COSMETICS` product must have one
  (CHECK `central_products_nafdac_required`, 23514). The dispute evidence
  bundle shows `nafdac_number` and `nafdac_regulated` on each line (the
  product's current values; the function now lives in `20261024140000`).
- **Purerigin Coconut Oil** (Teafair's own brand, tenant TEAFAIR) is seeded
  active as two SKUs, both `COSMETICS` with NAFDAC `LG-IKJ-02-2134`:
  `PURERIGIN-COCONUT-OIL-200ML` (retail 5,000, wholesale 4,000 a bottle) and
  `PURERIGIN-COCONUT-OIL-100ML` (retail 3,000, wholesale 2,500 a bottle).
- **The NAFDAC requirement is `NOT VALID` on push.** Products that already
  exist are not checked, so the push cannot fail on them, but any update to
  such a row fails until it has a number. **Pre-push:** confirm that no remote
  tenant uses the code `SUREACH` (`select id from tenants where code = 'SUREACH';`
  must return 0 rows). **Post-push**, list the products still missing a number:
  `select t.code, p.sku_code, p.product_name from central_products p join tenants t on t.id = p.tenant_id where p.is_active and p.sale_category in ('FOOD','COSMETICS') and p.nafdac_number is null;`
  Load their numbers (or deactivate them; until then they stay on sale). When
  the list is empty, close the gap in a new migration:
  `alter table public.central_products validate constraint central_products_nafdac_required;`

### Cartons and break-bulk packs

Two migrations (`20261024130000_break_bulk`, `20261024130100_app_wholesale_price`),
local only, after the one above.

- Prices stay **per unit**: `unit_price` is retail, `wholesale_price` is
  wholesale. `central_products.carton_units` is the number of units in a
  carton. `break_bulk_units` is the smallest pack the trade may buy, and must
  divide the carton. The generated columns `carton_wholesale_price` and
  `break_bulk_wholesale_price` give the pack prices.
- **Trade sales come in whole packs.** Order lines on any channel except
  `ONLINE`, and retail stock pickup lines, must be a multiple of the
  break-bulk pack (else a full carton; with neither, any quantity): P0001
  "<product> sells to the trade in packs of N units; Q is not a whole number of
  packs." Web buyers still buy single units. The rule sits on the tables
  (triggers) because no RPC writes these lines yet; Spec C inherits it.
  **User decision 2026-10-24: web sales (`ONLINE`, the Teafair storefront) are
  retail; every app sale (`FIELD_SALES`, `RETAIL`, pickups) is wholesale.**
  App order lines must also be priced at the product's per-unit
  `wholesale_price` (`20261024130100`): P0001 "App sales are at the wholesale
  price: <product> is W a unit, not P." Web lines keep the retail price.
  Requisitions (warehouse to warehouse) are not restricted.
- **Purerigin break-bulk (user, 2026-10-24): a quarter carton.** 200ml:
  carton of 12 at 48,000, quarter carton of 3 at 12,000. 100ml: carton of 24
  at 60,000, quarter carton of 6 at 15,000.

### Teafairweb retail pricing

One migration (`20261024140000_web_retail_pricing`), local only. User
decisions 2026-10-24: the web is for consumers, at full retail price.

- **No web discounts.** Existing link discounts are cleared on push, and a
  trigger on `web_referral_codes` refuses new ones: P0001 "Web discounts are switched
  off: Teafairweb sells at full retail price." (`upsert_web_referral_code` keeps its
  signature; pass null.) Web lines are billed at `unit_price`; the cart's
  `discount` is always 0 and the catalogue has no `discount` key. CHECK
  `orders_web_no_discount` (NOT VALID, so A1-era orders keep theirs).
- **Transport fare:** a flat fare per web order from
  `tenant_settings.web_transport_fare` (TEAFAIR 750, others 0). The cart
  returns `subtotal`, `discount`, `goods_total`, `transport_fare` and `total`
  (goods plus fare). `orders.transport_fare` records it; only `ONLINE` orders
  carry one, never above the total. Refunded only if the order is cancelled
  before dispatch or never delivered (policy text; staff refund in Paystack).
- **POS agent commission (A6 §15.5, replaces the flat ₦500 bounty).**
  `tenant_settings.web_agent_commission_bps` (integer 0-10000, default 0,
  written by migration only) is 0 for every tenant, TEAFAIR included, until
  the user agrees rates, so no order splits yet. The share is
  `round(goods_total * bps / 10000, 2)`, on goods only and never on the fare,
  paid through the Paystack split (`commission_bps` is the tenant rate,
  `partner_share` the share). It applies only when the order's referral code
  is tied to a POS venue whose partner is ACTIVE. Codeless orders, DSA/DSM
  links, a SUSPENDED partner, a rate of 0 and a share that rounds to 0 all
  get `split` null, no `payments.split_*` and no `web_commissions` row.
  `web_pos_partners.commission_bps` and `web_agent_bounty` are dropped.
  `web-checkout` needed no change: it charges the quote total and splits
  `partner_share`.
- **Evidence bundle:** the order header shows `goods_total`,
  `discount_amount`, `transport_fare`, `total_amount` and `referral_code_id`;
  each payment shows `agent_commission`.
- Ruling: the commission rate is a per-tenant setting, like the fare, written
  by migration only.

### Sentry observability

`@sentry/deno@10.76.2` (pinned in `_shared/core/deps-sentry.ts`), local only.
**Off unless `SENTRY_DSN` is set**, so tests and plain local runs send nothing.
`supabase start` loads `supabase/functions/.env` into the local edge runtime,
so that file keeps `SENTRY_DSN=` blank (or the fake ingest below), and a real
DSN never goes in it. Production's DSN is a remote function secret only
(set 2026-12-25, G15). No Sentry org, project or DSN is named in the repo.

- **Where the SDK lives (2026-12-25).** `_shared/core/telemetry.ts` holds
  `observe`, the spans, the tags and the capture policy with no SDK import;
  `_shared/core/observability.ts` imports the SDK and installs it. A
  function's `index.ts` imports `observe` from `observability.ts`; everything
  in `_shared` imports `telemetry.ts`. **`auth-verify-claims` is the one
  exception**: it imports `telemetry.ts`, so it has no Sentry. Supabase Auth
  waits 5 s for this hook, and that time includes building a new worker.
  Locally, building a worker whose graph held the SDK, Upstash Redis and
  supabase-js took 4–8 s, so a cold worker failed sign-in, MFA verify and
  refresh with `hook_timeout` ("Failed to reach hook within maximum time of
  5 s"). The hook also reads its claims through `serviceRestRpc()`
  (`_shared/core/rest-rpc.ts`, plain fetch, the same contract as
  `serviceRpc()`). Its graph is now zod, standardwebhooks and local files: a
  new worker builds in about 1 s, against 0.5 s for a hello-world function.
  `auth-verify-claims/module-graph.test.ts` fails if the SDK, Redis or
  supabase-js comes back. The hook's failures still reach the function log
  and the Auth log.
- **`observe(name, handler)`** (`_shared/core/telemetry.ts`, re-exported by
  `observability.ts`) wraps every function's `Deno.serve` handler. It continues the caller's trace from the
  `sentry-trace` and `baggage` headers, opens one `http.server` transaction
  per request (`POST /<function>`), tags `function`, `region` and
  `execution_id`, and flushes after the response through
  `EdgeRuntime.waitUntil`. Default integrations are off; the edge runtime has
  no `Deno.serve` instrumentation.
- **Spans:** every RPC is a `db.rpc` child span (`rpc <function>`, with
  `db.sqlstate` on a refusal; never the arguments). The message router adds
  `message.send` spans per WhatsApp and SMS attempt (channel and purpose
  only). Spans inside Postgres are not possible from here.
- **Tags:** user gateways tag `gateway=user`, `tenant_id`, `tenant_role` and
  `platform_role` from the verified JWT, plus `user.id`; public gateways tag
  `gateway=public`.
- **What becomes an event** (`reportError`, called from `errorResponse` and
  for anything thrown past the handler): every 5xx and every unexpected throw
  at level `error`; database refusals (P0001, 42501, 23505, 23514, TF001,
  TF002) at level `warning`, fingerprinted by RPC + SQLSTATE + message shape
  (digits folded) so each rule is one issue. Bad input, auth failures and 404s
  send nothing. Tagged `db.sqlstate`, `rpc.function`, `error_code`,
  `http.status_code`.
- **Scrubbing** (`_shared/core/scrub.ts`, `beforeSend`,
  `beforeSendTransaction`, `beforeBreadcrumb`; `sendDefaultPii: false`):
  requests keep only method and path (no query, headers or body); the user
  keeps only its id; values under sensitive keys (pin, otp, code, token,
  secret, proof, phone, email, address, ip, hash, signature, path, url; `p_`
  RPC parameters too) are dropped; every string is scrubbed of JWTs, bearer
  tokens, Paystack keys, signed URLs, emails, Nigerian and E.164 phone
  numbers, IPs, and digits next to "pin", "code" or "otp". Stack frames lose
  local variables.
- **Env** (`functions/.env.example`): `SENTRY_DSN`, `SENTRY_ENVIRONMENT`
  (local, staging, production), optional `SENTRY_RELEASE` (git SHA),
  `SENTRY_TRACES_SAMPLE_RATE` (default 1; lower it as traffic grows).
- **Tests:** `scrub.test.ts` and `observability.test.ts` (a recording
  transport) prove scrubbing, trace continuation, tags, the RPC span and the
  capture policy. The integration run's fake ingest on port 54399 receives
  real envelopes from the edge runtime when `functions/.env` has
  `SENTRY_DSN=http://public@host.docker.internal:54399/1` and
  `SENTRY_ENVIRONMENT=local-integration`; the Sentry test is skipped without
  a DSN.

**Proving it against real Sentry (local, under 3 minutes):**

1. In Sentry, create a project for the backend (platform Deno) and copy its
   DSN. Choose the data region (EU or US) deliberately: events leave Nigeria.
2. Copy `supabase/functions/.env` to `supabase/functions/.env.sentry.local`
   (gitignored by `.env.*.local`), set `SENTRY_DSN=<that DSN>` and
   `SENTRY_ENVIRONMENT=local` there only, then
   `supabase functions serve --env-file supabase/functions/.env.sentry.local`.
   Never put a real DSN in `supabase/functions/.env`: `supabase start` loads
   it, so every local request would reach Sentry.
3. Sign in as a staff user and send a request the database refuses, with a
   trace of your own:
   `curl -X POST http://127.0.0.1:54321/functions/v1/order-dispatch -H "Authorization: Bearer <jwt>" -H "content-type: application/json" -H "sentry-trace: 4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-1" -d '{"idempotency_key":"<uuid>","order_id":"<random uuid>"}'`
4. In Sentry: **Issues** shows a warning on `mark_order_dispatched` tagged
   `tenant_id`, `tenant_role`, `db.sqlstate`; **Performance** (or the trace
   view for `4bf92f3577b34da6a3ce929d0e0e4736`) shows `POST /order-dispatch`
   with its `rpc mark_order_dispatched` span. Check the event JSON holds no
   phone, token or PIN.
5. Stop that `functions serve` and delete `.env.sentry.local`; the stack's
   own runtime goes back to `supabase/functions/.env`, which has no DSN.

**Deploy:** `SENTRY_DSN` is a remote function secret (set by the owner
2026-12-25); also set `SENTRY_ENVIRONMENT=production` and `SENTRY_RELEASE`
there. Nothing else changes, and none of the values goes into Git.

### Auth hardening and the Supabase Auth hooks

Three migrations (`20261024150000_auth_verified_phone`,
`20261024160000_secure_otp_generation`, `20261024170000_auth_hooks`) and the
functions `send-auth-sms` and `send-auth-email`, local only. From the
2026-10-24 auth audit.

- **H1, verified phones only.** `handle_new_user` takes the phone from
  `auth.users.phone` only, never `raw_user_meta_data` (client-written at
  sign-up). `invite_tenant_user` only finds an account whose phone Supabase
  Auth confirmed (`phone_confirmed_at`). Self-serve sign-up is off
  (`[auth] enable_signup = false`): accounts come from the Admin API with
  `phone` and `phone_confirm: true`. **Gotcha:** in `config.toml`,
  `[auth.email] enabled` and `[auth.sms] enabled` (formerly `enable_signup`,
  renamed 2026-11-19 for CLI v4) are the email and phone *provider* switches; turning them off disables those logins
  entirely. Keep both on; the global switch blocks new accounts.
- **H2, the database draws the shop-owner OTP.** `issue_otp(p_idempotency_key,
  p_subject_id, p_purpose, p_gateway_proof)` checks `assert_gateway_proof` (the
  Vault `gateway_secret`, as R16), draws 6 digits from `gen_random_bytes`
  (rejection-sampled), stores the bcrypt hash, and returns `code` to the
  gateway on the first call only. The code is never in `idempotency_logs`, so
  a replay carries none and sends nothing. The audit row no longer holds
  `destination_phone`. `otp-issue` now needs `GATEWAY_SECRET`.
- **M1, phone sign-in codes (`send-auth-sms`).** Supabase Auth's Send SMS hook
  (Standard Webhooks, `SEND_SMS_HOOK_SECRET`). It sends a code only when
  `auth_sms_allowed(user, phone)` holds: the account's own profile phone, and
  a platform role or an ACTIVE or INVITED membership. It refuses phone
  changes, because the profile would not follow them. It sends through the A5
  router, purpose `AUTH_OTP` (platform-level log, no tenant). **User decision
  2026-10-24: WhatsApp only** (trusted; Nigerian SMS delivery is poor; Twilio
  is too expensive). `AUTH_OTP_SMS_FALLBACK=true` adds the KudiSMS fallback.
  **Twilio is never used.** Locally `[auth.sms.twilio]` is enabled with inert
  `local-unused` values only because the CLI turns the phone provider on only
  with a built-in provider; with the hook on, Auth never calls it.
- **Email (`send-auth-email`, Resend).** Supabase Auth's Send Email hook
  (`SEND_EMAIL_HOOK_SECRET`) handles `recovery`, `signup`, `invite` and
  `email_change` (both addresses under secure change; Supabase's
  `token_hash_new` goes to the *current* address). Magic links, email OTPs
  and reauthentication are refused (not a Teafair sign-in route). Links go
  to `<AUTH_EMAIL_LINK_BASE or SUPABASE_URL>/auth/v1/verify?token=<token_hash>&type=...&redirect_to=...`.
  `redirect_to` is kept only when its origin and path exactly match
  `AUTH_SITE_URL`, `<AUTH_SITE_URL>/reset-password` or
  `AUTH_EMAIL_REDIRECT_URLS` (query and fragment dropped); otherwise the reset
  page (recovery) or the site URL is used. Resend gets an `Idempotency-Key`
  from the hook's `webhook-id`, so a retried hook never sends twice. Copy is
  fixed text: nothing a user typed is rendered.
- **Hook errors travel as HTTP 200** with `{error:{http_code,message}}`
  (`_shared/auth/hook.ts`). Supabase Auth turns any other status into a bare
  500 ("Unexpected status code returned from hook") and drops the message.
- **L1.** `SMS_PROVIDER=log` refuses to start unless `SUPABASE_URL` is the
  local stack (`assertSafeSmsProvider`). Optional `KUDISMS_GATEWAY` is sent as
  KudiSMS's `gateway` field. Its value for the corporate (DND) route is
  unconfirmed: ask KudiSMS before setting it.
- **Config (local):** passwords at least 12 characters, email confirmations
  on, one email per 60 s per user, and exact redirect URLs including
  `/reset-password`.
- **Sentry:** both hooks tag `gateway=auth-hook` and `user.id` only.
  Delivery failures are `error` events with fixed text, never an address,
  number or code.
- **Tests:** pgTAP 002, 004, 008 and 035. Unit tests for both hooks, `sms.ts`
  and `otp-issue`. Integration covers:
  - anonymous sign-up refused;
  - phone sign-in end to end (WhatsApp code, `verifyOtp`, tenant claims);
  - a non-member refused with the hook's own 403;
  - the recovery email via the fake Resend, with a one-time link landing on
    `/reset-password`;
  - a hostile `redirectTo` kept out of the email;
  - the DSA's direct `issue_otp` call refused (42501);
  - the shop-owner code verifying.

  The Sentry integration test runs only when `SENTRY_DSN` points at the fake
  (`host.docker.internal:54399`); with a real DSN, events go to real Sentry.

**Deploy (after A5 and the pricing migrations; deploy `otp-issue` straight after the push).**

1. Pre-push on the remote: find profiles whose phone Supabase Auth never
   confirmed (they came through the old metadata path and can no longer be
   invited), and decide on each before the push:
   `select p.id from public.profiles p join auth.users u on u.id = p.id where u.phone is null or u.phone_confirmed_at is null;`
2. Push the three migrations, then deploy `otp-issue` immediately: the old
   `otp-issue` sends `p_code`, which the new `issue_otp` no longer accepts.
3. Function secrets:
   - `SEND_SMS_HOOK_SECRET`, `SEND_EMAIL_HOOK_SECRET`;
   - `RESEND_API_KEY`, `AUTH_EMAIL_FROM` (a Resend-verified domain);
   - `AUTH_SITE_URL`, optional `AUTH_EMAIL_REDIRECT_URLS`;
   - `AUTH_OTP_SMS_FALLBACK`.

   Leave `AUTH_EMAIL_LINK_BASE` unset. `GATEWAY_SECRET` is now also needed by
   `otp-issue`.
4. Deploy `send-auth-sms` and `send-auth-email` (`--no-verify-jwt`, as every
   function here).
5. Dashboard (never `config push`):
   - Authentication > Sign In / Providers: "Allow new users to sign up" off,
     Email on with "Confirm email" on, Phone on;
   - Auth Hooks: Send SMS -> `https://<ref>.supabase.co/functions/v1/send-auth-sms`
     and Send Email -> `.../send-auth-email`, each with its secret (generate
     there, then copy to the function secret);
   - URL Configuration: the site URL and the exact redirect URLs, including
     `/reset-password`, no wildcards;
   - minimum password length 12;
   - a short SMS OTP expiry (the local default is 6000 s).

   If the dashboard insists on an SMS provider before Phone can be switched
   on, check Supabase's current guidance: the hook replaces the provider, and
   Twilio must not be bought for this.
6. Meta: the `teafair_otp` authentication template is now also the sign-in
   code. With no SMS fallback, a number not on WhatsApp cannot sign in.

### Email-first sign-in (user decision 2026-11-25)

Migration `20261125120000_auth_email_first`, pgTAP 082 (002 and 004 updated),
the changed `send-auth-email`, local only. Meta's WhatsApp templates and the
Nigerian sender-ID approvals are not in place, so every persona signs in by
email (a 6-digit code or a password). **This supersedes the "verified phones
only" and "magic links refused" lines of the auth hardening section above.**

- `profiles.phone_number` is nullable; a profile holds an email, a phone or
  both (`profiles_contact_present`). `handle_new_user` takes both from
  GoTrue's own columns (never metadata, H1); a confirmed email or phone change
  in `auth.users` follows into `profiles` (`on_auth_user_contact_changed`).
- `invite_tenant_user`, `add_monvelo_member`, `appoint_zone_manager` and
  `appoint_client_service_manager` take `p_contact` (was `p_phone_number`;
  same types, order and grants): a confirmed email or a confirmed phone
  (`resolve_verified_account`). Errors never echo the contact. A phone keeps
  the idempotency key `phone_number`, so old keys still replay.
- `send-auth-email` now sends the sign-in code for GoTrue's `magiclink` and
  `email` actions: **the code only, never a link**, and only when
  `auth_email_context(user)` (service role, after the hook signature; listed
  in the R46 guard) allows the person: a platform role, an ACTIVE or INVITED
  membership, an ACTIVE Monvelo agent membership, or a registered shop. Its
  `audience` picks the copy: TEAM (platform and tenant staff, who win),
  MONVELO, TRADE. Anyone else gets the hook's 403. Reauthentication is still
  refused. The Monvelo read sits in `is_monvelo_agent_member` (internal) so
  045's domain guard holds.
- `send-auth-sms` is unchanged and parked. The shop owner's OTP code still
  goes to a verified phone and fails closed without one. **Superseded for
  Monvelo by A6 §23.6:** the consent, policy, delivery and repayment codes go
  to the owner's verified email.
- **Deploy:** push the migration, then deploy `send-auth-email` straight
  after (the old hook refuses sign-in codes). The Send Email hook must be
  re-enabled in the dashboard with a correct `SEND_EMAIL_HOOK_SECRET`. Email
  OTP expiry is `otp_expiry = 3600` locally; set it shorter on the remote.

### Staff passwords (B8a, user 2026-12-11)

Migration `20261214120000_auth_passwords_b8a`, pgTAP 096 (006, 082 and 087
updated), local only. **This narrows the email-first section above:** the
emailed sign-in code is for `RETAIL_SHOP_OWNER`, `POS_AGENT` (premise-based
retailers join in B9) and Monvelo partner members only. Everyone else signs
in with a password.

- `auth_sign_in_method(user)` (internal): `PASSWORD` for a platform role or
  any ACTIVE or INVITED membership in another role, else `CODE`.
  `auth_email_context` carries it as `method`; `send-auth-email` answers a
  sign-in code request for a `PASSWORD` person with 403 "This account signs
  in with a password." (before the rate limit, so it is not counted).
- Recovery emails carry the 6-digit code as well as the link ("Set or reset
  your Teafair password"), so the app sets a first or forgotten password.
- `access_token_claims(user, methods text[])` (was one argument): the
  `auth-verify-claims` hook passes the session's `amr` methods (kept across
  refreshes). A `PASSWORD` person whose session has no `password` gets
  `tenant_ids: []`, no role and `password_setup_required: true`;
  `assert_sign_in_ok()` (called by `assert_authenticated`,
  `assert_tenant_role` and `assert_platform_role`) refuses such a token with
  42501 "sign in with your password first". RLS reads still follow the live
  membership; a reset session proves the email, so that is accepted.
- B4a's direct-sales scope moved from DSA to **DSM (Direct Sales Manager)**:
  `get_field_manager_dashboard` takes ZSM, TM, ASM and DSM and refuses the
  DSA (Direct Sales Agent). No district geography: territory and zone only.
- **Deploy:** push the migration, then deploy `auth-verify-claims` and
  `send-auth-email` together (the old claims hook calls the dropped
  one-argument function). Staff then need a password: a reset code from the
  app sets it.

### Stockist workspace, delivery contact and payout profiles (B8b, user 2026-12-12)

Migrations `20261215120000_stockist_role_enum`,
`20261215120100_read_scope_and_shop_phone` and
`20261215120200_stockist_workspace_b8b`, pgTAP 097 and 098 (001, 003, 004,
013, 042 and 049 updated), the functions `trade-order-dispatch`,
`trade-delivery-code` and `trade-delivery-confirm`, local only. No district
geography anywhere: territory and zone only.

- **The role.** `STOCKIST` on `tenant_role_enum`: a territory, no zone or
  area (CHECK `tenant_users_stockist_territory`). It runs the STOCKIST-kind
  warehouses whose `manager_id` it is. The CSM appoints, citing a
  DISTRIBUTION decision: `set_warehouse_stockist(key, decision, warehouse,
  profile)` and `set_trade_stockist(key, decision, territory, zone,
  warehouse)` (exactly one of territory or zone; sets
  `territories.trade_warehouse_id` or `zones.trade_warehouse_id`). There is
  no invite path for the role yet.
- **Staff reads only (`my_staff_tenant_ids()`).** 23 class-A SELECT policies
  (orders, order items, payments, stock, warehouses, zones, territories and
  the rest) now admit ACTIVE members whose role is not STOCKIST,
  RETAIL_SHOP_OWNER or POS_AGENT. **A shop owner and a POS agent no longer
  read those tables directly** (013 test 20 changed); their screens already
  use definer reads (`get_buyer_active_orders`, `get_trade_catalogue`,
  `pos_order_lookup`). The STOCKIST reads only through its own RPCs.
- **Phones closed (Gap 1).** `retail_shops.contact_phone` and
  `otp_challenges.destination_phone` are out of the `authenticated` column
  grants. Name columns, never `select *`, on either table.
- **Routing.** `place_trade_order` sends CASH and TRANSFER orders to the
  territory's `trade_warehouse_id`, else the zone's, each only while an
  ACTIVE STOCKIST runs it; otherwise, and always for MONVELO, to the oldest
  REGIONAL warehouse as before. The B7 catalogue still shows REGIONAL stock.
- **Fulfilment** (`trade_fulfilments`, one row per order; codes in
  `trade_delivery_codes`, no API reader):
  - `confirm_trade_order` holds the stock 7 days; the stock sweep skips a
    CONFIRMED order.
  - `refuse_trade_order` (reason 5..300) cancels and releases, with a
    `TRADE_ORDER_REFUSED` notice to the agent and the placer.
  - `dispatch_trade_order` (gateway proof) needs CONFIRMED and a verified
    owner email, consumes the stock and draws the 6-digit code, returned to
    the gateway once and never stored in `idempotency_logs`.
  - `resend_trade_delivery_code` (gateway proof): 3 an hour; supersedes.
  - `confirm_trade_delivery`: 5 wrong codes lock 30 minutes; a wrong or
    locked code is data, so the counter commits; the gateway maps it to 422
    `WRONG_CODE` or `LOCKED`.

  Who: `trade_can_fulfil` (FIELD_SALES, CASH or TRANSFER, and A5's
  `fulfilment_can_dispatch`: the depot's manager, the LM, the zone's ZSM).
  `TRADE_%` notices are the inbox's `delivery` category.
- **Reads (STOCKIST only):** `get_stockist_today()`, `get_stockist_orders()`
  (to confirm, to dispatch, in transit, 50 each; closed today, 20),
  `get_stockist_stock()`. No phone in any of them.
- **Addition 1, the contact just in time.** `get_active_delivery_contact(p_order_id)`
  (VOLATILE: it audits) returns `{order_id, shop_name, contact_phone}` only to
  the STOCKIST running the order's depot (`trade_contact_role`, internal; the
  DSA joins in B9), only while the fulfilment is CONFIRMED or IN_TRANSIT and
  the order PENDING or IN_TRANSIT; 42501 otherwise. Every call writes
  `TRADE_DELIVERY_CONTACT_VIEWED` with the order and the role, never the
  number. The app calls it only when "Call shop" is tapped.
- **Addition 2, payout profiles.** `agent_payout_profiles` (`profile_id`,
  `phone_number` `+234...`, `bvn` 11 digits, `bank_code` 3-6 digits,
  `account_number` 10 digits): RLS on, no policy, nothing granted to anon or
  authenticated, SELECT only for service_role. **The BVN is stored as given
  in this locked table** (no hash: a finance settlement needs it; no
  settlement RPC reads it yet).
  - `upsert_agent_payout_profile(key, phone, bvn, bank_code, account)` (ASA,
    DSA, ZSA, DSM, TM, ZSM, STOCKIST): the idempotency request holds salted
    SHA-256 digests, never the numbers; null keeps a stored value; the first
    save needs all four; the audit row is masked.
  - `get_my_payout_profile()` returns `phone`, `bvn_on_file`, `bvn_last4`,
    `bank_code`, `account_last4` and `updated_at`. It stands in for the
    `get_my_account` the request named, which does not exist.
  - Online only in the app.
- **Gateways.** `trade-order-dispatch` and `trade-delivery-code` email the
  owner's code through Resend (`_shared/trade/code-email.ts`, fixed copy;
  `RESEND_API_KEY` and `GATEWAY_SECRET` required, `TRADE_EMAIL_FROM`
  optional, else `AUTH_EMAIL_FROM`, else the sandbox sender). They answer
  with `delivery_code_sent` and a masked `destination`, never the code. A
  replay or a failed email sends nothing and says `delivery_code_sent:
  false`; recovery is a new code. `maskEmail` moved to
  `_shared/messaging/mask-email.ts`. All three run on the caller's JWT.
- **Seed:** `stockist@rtm.local` (Halima Yusuf, password, PIN 2580) runs the
  Ojodu Stockist Depot, which is also Ojodu's trade depot. rep1 no longer
  manages it, so the zone's ZSM dispatches its web orders in the API test.
  The depot holds PureRigin stock and two cash trade orders waiting: one for
  an owner with a verified email, one for a shop with no owner account,
  whose dispatch is refused.
- **Deploy:** push the three migrations, then deploy the three functions.
  Before the push, check that no client reads `contact_phone` or
  `destination_phone` with a user's JWT, and that no POS agent or shop owner
  depends on a direct read of the class-A tables.

### Central warehouse and Finance's payment gate (B8c, user 2026-12-13)

Migrations `20261216120000_finance_officer_role_enum` and
`20261216120100_warehouse_finance_gate_b8c`, pgTAP 099 (001, 004, 042, 046,
049, 094, 095 and 098 updated; 21 trade and Monvelo files now name
`p_settlement => 'MONVELO'`), local only. Rulings (user, 2026-12-13): reuse
LOGISTICS_MANAGER (tenant-wide over every CENTRAL and REGIONAL warehouse);
a new `FINANCE_OFFICER` beside TENANT_ADMIN clears transfers; a new
settlement BANK_TRANSFER, paid before dispatch; Monvelo orders at the
warehouse are shown read-only.

- **Separation of duties.** The warehouse never approves a transfer, marks an
  order paid or takes money. A BANK_TRANSFER order is confirmed or dispatched
  only once it is cleared: a `trade_payment_clearances` row, or a SUCCESS
  `payments` row that is not Monvelo's (`trade_payment_cleared`, internal), so
  B10's Paystack can open the gate later. The trigger
  `trade_fulfilments_payment_gate` enforces it on the table: CONFIRMED or
  IN_TRANSIT while uncleared is P0001 "awaiting Finance: …"; REFUSED is never
  allowed for a bank transfer ("Finance handles its refund").
- **Routing (`trade_fulfilment_warehouse`).** Cash and transfer on delivery go
  to the territory's (else the zone's) depot while an ACTIVE STOCKIST runs it,
  **else nowhere**: `place_trade_order` refuses P0001 "no stockist delivers
  here on delivery terms: the shop pays by bank transfer first, or by
  Monvelo". BANK_TRANSFER goes to `trade_central_warehouse` (the territory's
  oldest REGIONAL, else the tenant's oldest CENTRAL) and reserves to Lagos
  date + 2; MONVELO to the territory's REGIONAL as before.
  `get_trade_catalogue` reads stock where the order would ship and adds
  `fulfilment` (`DEPOT`, `WAREHOUSE` or null) and `settlements` (the depot:
  cash, transfer on delivery, Monvelo; the warehouse: bank transfer, Monvelo;
  neither: Monvelo). The app offers only those.
- **Finance.** `approve_trade_order_payment(key, order, reference)`
  (FINANCE_OFFICER, TENANT_ADMIN): the bank's reference, trimmed and upper
  case (`^[A-Z0-9][A-Z0-9 /._-]{3,59}$`), unique per tenant (23505 "that
  transfer reference already cleared another order"); never by the placer,
  the accountable agent or the selling agent (42501); holds the stock 7 days;
  `TRADE_PAYMENT_CLEARED` notices to the ACTIVE LMs, the placer and the agent;
  audited. `get_trade_payments_to_clear()`: `to_clear` (with `can_clear`) and
  `cleared_today`. `stock_reservation_sweep` skips a cleared order.
- **The LM's reads** (LOGISTICS_MANAGER only, every CENTRAL and REGIONAL
  warehouse of the tenant): `get_warehouse_today()`, `get_warehouse_orders()`
  (`awaiting_finance` read-only with status `AWAITING_FINANCE`, `to_confirm`,
  `to_dispatch`, `in_transit`, `closed_today`, and `monvelo` from `orders`
  columns only, for pgTAP 045), `get_warehouse_stock()`. No phone.
  `trade_can_fulfil` now admits a warehouse's LM for BANK_TRANSFER only and a
  depot for on-delivery only; `trade_contact_role` gives the LM the B8b
  just-in-time contact for its live deliveries.
- **Invitations.** The CSM may invite LOGISTICS_MANAGER, TENANT_ADMIN and
  FINANCE_OFFICER; the ZSM may invite a STOCKIST (a territory, no area),
  which closes the B8b gap.
- **Seed:** `warehouse@rtm.local` (LM, reporting to the ZSM) and
  `finance@rtm.local` (FINANCE_OFFICER), password, PIN 2580;
  `omole-owner@rtm.local` owns the first Omole outlet (no stockist in Omole);
  at the Omole Regional Warehouse one bank transfer order Finance cleared and
  one awaiting Finance.
- **Deploy:** push both migrations (the enum first, alone). Before the push,
  list territories whose cash and transfer orders would now be refused (no
  ACTIVE STOCKIST depot); their reps sell by bank transfer or Monvelo after.

### Consignment depots, the dual release gate and close of business (B8d, user 2026-12-14)

Migration `20261217120000_consignment_cob_b8d`, pgTAP 100 (001, 004, 094,
097, 098 and 099 updated), the API spec `tests/api/consignment.spec.ts`,
local only. The user's ruling: stockists are SLA-governed consignment
fulfilment centres; **customers pay Teafair directly** (a bank transfer
cleared by Finance, or Monvelo); a depot releases only dual-approved orders.
**This supersedes B8c's on-delivery routing** (the depot no longer takes cash
or transfer on delivery).

- **Paid first, everywhere.** The trigger `orders_trade_paid_first` refuses a
  new FIELD_SALES order on CASH_ON_DELIVERY or TRANSFER_ON_DELIVERY (P0001
  "customers pay Teafair directly: …"); older orders keep their terms.
  `trade_fulfilment_warehouse` sends a bank transfer to the territory's
  (else the zone's) depot while an ACTIVE STOCKIST runs it
  (`trade_depot_for_territory`, internal), else the REGIONAL/CENTRAL
  warehouse; MONVELO as before. `get_trade_catalogue` offers
  `["BANK_TRANSFER","MONVELO"]` (`fulfilment` DEPOT or WAREHOUSE), else
  `["MONVELO"]`.
- **SLAs.** `stockist_slas` (staff read): custody terms (10..2000), shrinkage
  tolerance in basis points, a handling fee PER_UNIT (naira) or PERCENT (bps),
  one ACTIVE per depot. `set_stockist_sla(key, decision, warehouse, terms,
  bps, kind, value)`: the CSM, citing DISTRIBUTION; ends the active one.
- **The two gates.** Finance: `trade_payment_cleared` (B8c). Logistics:
  `trade_stock_releases` (`logistics_approved_by`, `logistics_approved_at`;
  staff read), written only by `approve_trade_stock_release(key, order)`:
  the LOGISTICS_MANAGER, never the order's placer or seller (42501), only a
  PENDING depot FIELD_SALES order already cleared ("awaiting Finance: …"),
  with an ACTIVE stockist and an ACTIVE SLA; tells the STOCKIST
  (`TRADE_STOCK_RELEASED`); audited. The trigger
  `trade_fulfilments_payment_gate` refuses CONFIRMED, IN_TRANSIT or DELIVERED
  at a STOCKIST depot without both ("awaiting logistics: …"), so
  `confirm_trade_order`, `trade-order-dispatch` and `trade-delivery-confirm`
  all fail closed. At a depot only its STOCKIST fulfils (`trade_can_fulfil`);
  Finance never releases and the LM never clears.
- **Handling fees.** `stockist_handling_fees` (one per order, ACCRUED, staff
  read) is written by the trigger `trade_fulfilments_accrue_fee` when a
  fulfilment turns DELIVERED (the owner's code verified), at the ACTIVE SLA:
  units × fee, or goods value × bps / 10000. No payout path yet.
- **Reads.** `get_stockist_orders` gains `awaiting_finance` (stage
  AWAITING_FINANCE or AWAITING_RELEASE, `trade_depot_stage`) and each row
  `payment_cleared` and `stock_released`; `get_stockist_today` gains
  `awaiting_finance` and `fees_today`. `get_stockist_inventory()` (LM,
  TENANT_ADMIN; `can_release` for the LM only): every STOCKIST depot with its
  stockist (a name), its SLA, per SKU on hand, held, available, out for
  delivery, wholesale unit value, stock value and last movement, and
  `to_release` (50, oldest first). No phone.
- **Realtime.** `trade_live_signals` (tenant id and a source word only; read
  by ACTIVE members other than shop owners and POS agents,
  `my_trade_desk_tenant_ids()`) is in the publication; triggers on orders,
  clearances, releases, fulfilments and stock movements write it, and the
  desks, Finance and the consignment screens re-read on a nudge (orders are
  not published: they carry customer columns). Cron
  `prune-trade-live-signals` (00:40 UTC) keeps a day.
- **Close of business.** `daily_stock_reconciliations` and
  `daily_stock_reconciliation_lines` (read by ACTIVE LM, FINANCE_OFFICER and
  TENANT_ADMIN, `my_cob_tenant_ids()`). Per depot and Lagos business day:
  opening + inbound − closing = net outbound (closing is today's batches less
  the movements after the cut, so stock loaded without movements still
  reconciles), split into dispatched, delivered, in transit, held, transfers
  out and shrinkage (negative adjustments); money: the value dispatched
  against Finance's clearances (or a settled non-Monvelo payment) for those
  orders, the clearances of the day, the released units and the fees.
  Variances: NO_ACTIVE_SLA, UNAPPROVED_RELEASE (a dispatch without both
  gates), SHRINKAGE_OVER_TOLERANCE (**per SKU**: shrinkage above opening ×
  bps), CREDIT_SHORTFALL, CREDIT_SURPLUS; MATCHED only with none.
  `run_daily_stockist_cob_reconciliation(key, date)` (LM; the last 60 days,
  today provisional, recomputed until signed off), `sign_off_stockist_cob(key,
  reconciliation, note)` (LM; never provisional; a variance needs a note of
  10+ characters, at most 1000), `get_stockist_cob(date default yesterday)`
  (LM, Finance, TENANT_ADMIN; `can_run` for the LM; the last 14 days). Cron
  `stockist-cob-reconciliation` (23:20 UTC, 00:20 Lagos) reconciles
  yesterday for every tenant.
- **PostgREST loads pg-safeupdate**, which psql (and so pgTAP) does not: an
  UPDATE or DELETE with no WHERE passes pgTAP and fails in the app (21000).
  The COB compute's temp-table updates carry `where true`; the API spec runs
  the reconciliation through PostgREST to keep it honest.
- **Seed:** the Ojodu depot has an SLA (₦100 a unit, 0.5%); four bank
  transfer orders there (awaiting Finance; awaiting the release; two
  released, one for a shop with no owner account); a one-bottle STOCK
  adjustment yesterday, so yesterday's COB shows SHRINKAGE_OVER_TOLERANCE for
  `warehouse@rtm.local` to sign off; `tenant-admin@rtm.local` (TENANT_ADMIN,
  password, PIN 2580).
- **Deploy:** push the migration. Before it, list the open depot orders on
  delivery terms (they keep their terms) and the territories whose depot has
  no SLA (nothing there can be released until the CSM agrees one).

### Premise-based retailers, shop pickups and stock credit (B9, user 2026-12-14)

Migrations `20261218120000_premise_retailer_role_enum` and
`20261218120100_premise_retailers_b9`, pgTAP 101 (001, 004, 042 and 049
updated), the function `trade-pickup-ready`, the API spec
`tests/api/premise.spec.ts`, local only. Rulings (user, 2026-12-14): POS
owners stay `POS_AGENT` (no new role); the emailed code stays for
`RETAIL_SHOP_OWNER` and `POS_AGENT` only, so `PREMISE_RETAILER` signs in
with a password and PIN; territories only (no districts); the shop owner's
stock replacement credit is 100% of the wholesale value supplied, plus a
handling fee per unit (default ₦100), both locked until the 6-digit code is
verified; `SHOP_PICKUP` is paid first by `BANK_TRANSFER` cleared by Finance
(or the TENANT_ADMIN), so B10's Paystack slots in.

- **The role.** `PREMISE_RETAILER` on `tenant_role_enum`: a territory and a
  `reports_to_id` (its DSA), no zone or area
  (`tenant_users_premise_retailer_anchor`); zero inventory; not staff
  (`my_staff_tenant_ids()` excludes it), so it reads only through its own
  RPCs.
- **Tables** (SELECT-only RLS: staff, or the row's own retailer or owner):
  `dsa_premise_retailers` (one ACTIVE premise per retailer: name, kind,
  address, its DSA), `retailer_shop_pairings` (a shop in the retailer's
  territory whose owner is an ACTIVE shop owner; an end needs a reason of 10
  to 300 characters), `premise_sales_attributions` (one per order: units,
  goods value, the retailer's, DSA's and DSM's commission; PENDING, EARNED or
  VOID), `shop_stock_credits` (STOCK_REPLACEMENT and HANDLING positive,
  REDEMPTION negative; one per order and kind).
- **Orders.** `orders` gains `premise_retailer_id`, `fulfilment_mode`
  (`SHOP_PICKUP`, `STOCKIST_PICKUP`, `DIRECT_DISPATCH`) and
  `pickup_shop_id`; a premise order is FIELD_SALES, BANK_TRANSFER, with no
  `retail_shop_id`; a shop pickup has no warehouse
  (`trade_fulfilments.warehouse_id` is now nullable). `agent_id` and
  `teafair_agent_id` are the DSA.
- **RPCs.** `register_premise_retailer` (DSA for itself; DSM naming a DSA of
  its team; an INVITED membership plus the premise), `reassign_premise_retailer`
  (DSM), `pair_retailer_shop`, `unpair_retailer_shop`, `place_premise_order`
  (bank transfer only; a verified email; SHOP_PICKUP needs an ACTIVE pairing
  and reserves no Teafair stock; STOCKIST_PICKUP the territory's depot;
  DIRECT_DISPATCH the depot, else the REGIONAL/CENTRAL warehouse; a PENDING
  attribution at the tenant's rates), `cancel_premise_order` (before
  clearance), `ready_shop_pickup` (gateway proof; the pickup shop's owner; the
  payment gate trigger refuses it before Finance), `apply_shop_stock_credit`
  (the owner's own uncleared bank transfer order; `least(balance, total)`
  under an advisory lock; full cover counts as cleared and holds the stock 7
  days). Reads: `get_reseller_home`, `get_reseller_orders`,
  `get_premise_catalogue`, `get_dsa_workspace`, `get_shop_pickups`. No phone
  in any of them; `get_active_delivery_contact` returns the retailer's number
  for a premise order (audited, never the number).
- **No premature credit.** The trigger `trade_fulfilments_premise_earnings`
  turns the attribution EARNED and, for a shop pickup, writes the
  STOCK_REPLACEMENT and HANDLING credits only when the fulfilment turns
  DELIVERED (the code verified by `confirm_trade_delivery`);
  `orders_premise_void` voids a PENDING attribution on cancel or refund.
- **Settings** (migration only, like the web commission): `tenant_settings.shop_pickup_handling_fee_per_unit`
  (100), `premise_retailer_commission_bps`, `dsa_commission_bps`,
  `dsm_commission_bps` (500, 150 and 50 bps since `20261219120000`; see
  below).
- **B8 changes.** Finance's clearance is the total less credit applied
  (`get_trade_payments_to_clear` shows `credit_applied` and `to_pay`); the
  stock sweep and the COB use `trade_payment_cleared` (credit counts);
  the depot's rows carry `customer_kind` and `fulfilment_mode`; dispatch and
  resend reply `code_purpose` (PICKUP for the two pickup modes), and the
  trade gateways word the email for a pickup. Payout profiles admit
  PREMISE_RETAILER.
- **Gateway.** `trade-pickup-ready` (user gateway, caller's JWT,
  `GATEWAY_SECRET`, `RESEND_API_KEY`): emails the collector's code to the
  retailer, replies `delivery_code_sent` and a masked destination.
- **Seed:** `reseller@rtm.local` (Amaka Obi, password, PIN 2580) under
  `dsa@rtm.local` in Ojodu-Berger, premise "Amaka's Corner Kiosk", paired
  with Funke Akande Provisions; a shop pickup Finance cleared, a shop pickup
  and a direct dispatch awaiting Finance.
- **Deploy:** push both migrations (the enum first, alone), then deploy
  `trade-pickup-ready` and redeploy `trade-order-dispatch` and
  `trade-delivery-code` (the pickup wording).

**Governed commission rates (user rulings 2026-12-15).** Migrations
`20261219120000_premise_commission_governance` and
`20261219120100_commission_rate_change_citation`, pgTAP 102 (001, 049 and
101 updated), local only.

- Rates: `PREMISE_RETAILER` 500 bps (5.0%), DSA 150 (1.5%), DSM 50 (0.5%),
  for every tenant and as the column defaults.
- **The lock.** The trigger `tenant_settings_commission_lock` refuses any
  change of the three rates (42501), the table owner and the service role
  included, unless the same transaction wrote the matching
  `commission_rate_changes` row; an insert may take only the defaults.
  `commission_rate_changes` is append-only (a trigger refuses UPDATE,
  DELETE and TRUNCATE for every role); TENANT_ADMIN, CSM, FINANCE_OFFICER
  and ZSM read it.
- `apply_governed_commission_rate_change(key, decision_id, retailer_bps,
  dsa_bps, dsm_bps, meeting_reference, decision_summary, csm_name,
  tenant_contact_name, zsm_approval_ref, written_instruction_ref)`: **the
  tenant's CLIENT_SERVICE_MANAGER only** (confirmed by the user's second
  ruling, 2026-12-15: the TENANT_ADMIN stays read-only, A6 §16); **cites a
  FEES contact-report decision** (`assert_citable_decision`: ZSM-approved,
  signed hard copy uploaded, not superseded; the same standard as every
  other tenant agreement) stored as `commission_rate_changes.decision_id`;
  each reference at least 10 characters (the summary up to 2000, the rest
  200); 0..10000 bps; no-op refused; audited. No screen edits a rate.
- 049 guards `commission_rate_changes` with the subject FEES, and no API
  role (the service role included) writes it.
- **The snapshot.** `premise_sales_attributions` gains
  `retailer_commission_bps`, `dsa_commission_bps`, `dsm_commission_bps`.
  The trigger `premise_sales_attributions_snapshot` writes the rates in force
  and the amounts at booking (the DSM's 0 with no DSM), and
  `premise_sales_attributions_frozen` refuses any later change of rates,
  amounts, value or units (only the status moves). Orders booked before the
  migration keep 0 bps.
- Not in it: Monvelo on DSA-booked premise sales. The draft (the premise as
  a Monvelo borrower) was dropped by the user on 2026-12-15 and archived at
  `docs/superpowers/archive/2026-12-15-addendum-a6-premise-monvelo-borrower-design.md`;
  premise orders stay bank transfer first.
- **Deploy:** push both migrations after B9's.

### Accounts for first-time invitees (G1, user ruling 2026-12-16)

Migration `20261220120000_account_invite_gateway`, pgTAP 103 (001 and 003
updated), the function `account-invite`, local only. Before it, every invite
RPC needed an existing account with a confirmed email
(`resolve_verified_account`) and self sign-up is off, so a person who never
had a Teafair account could not be invited or registered.

- **Three steps, two on the inviter's JWT.**
  1. `begin_account_invite(key, contact, kind, role, territory, area, dsa_member)`
     (`authenticated`): `kind` is `TENANT_INVITE` (ZSM: TM, ASM, DSM, DSA,
     ZSA, ASA, POS_AGENT, STOCKIST in their reach; CSM: LOGISTICS_MANAGER,
     FINANCE_OFFICER) or `PREMISE_RETAILER` (a DSA for itself, a DSM for a DSA
     of its team; the state must be on for the app). **Never created here:**
     TENANT_ADMIN, CLIENT_SERVICE_MANAGER, ZSM (42501), and no platform role
     (not a tenant role at all). It says whether an account is needed (from
     `auth.users`): an unconfirmed or SSO account is P0001; a phone works only
     for an existing account. It logs the request in `account_invite_requests`
     (a SHA-256 digest of the address, never the address; RLS on, no policy,
     no grant) and replies `{request_id, account_needed, invite_key}`, where
     `invite_key` is `md5(key || ':account-invite')::uuid`, stable across retries.
  2. Only if needed, `_shared/auth/accounts.ts` creates the account through the
     Auth Admin API (secret key): `email_confirm: true`, no password, the
     optional `full_name` in metadata. GoTrue's "already exists" counts as a
     retry; any other failure is 503 and invites no one.
  3. `invite_tenant_user` or `register_premise_retailer`, unchanged, on the
     inviter's JWT with `invite_key`.
- **The rate.** New accounts per inviter (profile, every tenant): 10 an hour,
  30 a day (`account_invite_limits()`, internal; a migration changes it),
  counted under an advisory lock per inviter. Past it: **TF003**, mapped to
  429 `RATE_LIMITED` (gateway and app). Invites of existing accounts are not
  counted.
- **Ruling 46.** `service-role-guard` now pins that only
  `_shared/auth/accounts.ts` touches `auth.admin`, that only `account-invite`
  imports it, through `userGateway`, with no `serviceRpc` and no Storage
  signing, calling exactly its three RPCs, and `begin_account_invite` before
  the account.
- **After it:** the person signs in with the email. Staff, premise retailers
  and other password people use "Set or reset password" (B8a); shop owners
  and POS agents get a code. An account whose invite later failed (a rule in
  step 3) keeps no membership and sees "No access yet"; a retry reuses it.
- **The app.** The DSA's "Register a retailer" calls `account-invite`
  (`PREMISE_RETAILER`, an email only); `register_premise_retailer` left
  `APP_RPCS`. TeafairWeb's invitations should call it too (Spec B §6.1).
- **Deploy:** push the migration, deploy `account-invite` (`verify_jwt =
  false`, as every function). No new secret.

### Onboarding: invitations and the membership PIN (2026-11-25)

Migration `20261125130000_auth_onboarding_invitations_pin`, pgTAP 083, local
only. Before it, an INVITED member could sign in but never get a tenant (the
claims hook counts ACTIVE only), and nothing wrote `tenant_users.pin_hash`.
All six are `authenticated`; none takes a tenant id.

- `list_my_invitations()`: the caller's INVITED memberships in ACTIVE
  tenants, with the tenant's name and code and the post's place names.
- `accept_tenant_invitation(key, tenant_user_id)`: INVITED -> ACTIVE; primary
  when the caller has no ACTIVE primary, so the refreshed token carries it.
  Replies `refresh_session: true`. Another person's id, an unknown one and a
  used one are all P0001 "invitation not found"; an inactive tenant is P0001.
- `decline_tenant_invitation(key, tenant_user_id)`: INVITED -> DISABLED. The
  unique `(tenant_id, profile_id)` means re-inviting a decliner needs a
  re-enable path (not built).
- `get_my_pin_status()` (a read; exempt in 004's contract check):
  `{tenant_user_id, pin_set, locked_until}` for the active membership.
- `set_tenant_pin(key, new_pin)`: the first PIN only. `change_tenant_pin(key,
  current_pin, new_pin)`: shares `verify_pin`'s 5 attempts and 15-minute lock;
  a wrong or locked current PIN is a reply `{changed:false,
  attempts_remaining, locked_until}` (A5 R5), so use a fresh key per attempt.
- PINs: four digits, not one digit repeated, not a run (`pin_policy_refusal`,
  internal), bcrypt cost 10 (what `verify_pin` reads). A PIN never enters the
  idempotency request, a reply, an error or an audit row. Each membership has
  its own PIN. A forgotten PIN has no reset path yet.

### Tenant-scoped chat reads for the app (B5, 2026-12-04)

Migration `20261207120000_chat_reads_b5`, pgTAP 091, local only. A4's
`my_chat_channel_ids()` spans every tenant a person belongs to, so the app
reads chat only through two STABLE SECURITY DEFINER reads that keep to the
JWT's tenant, after `assert_tenant_role(ZSM, TM, ASM, DSM, DSA)`:

- `get_chat_inbox()`: the caller's rooms in the active tenant, with a title
  (Announcements, "<zone> zone", "<territory> territory", or the other
  person's name), `can_post`, the last message time and unread (at most 100).
- `get_chat_thread(channel, limit default 50)`: the latest messages, oldest
  first, the limit clamped to 1..100; a hidden message's body is null; a
  room outside the tenant or the caller's rooms is 42501.

Neither returns a phone, an email or a profile id. Posting stays A4's
`post_chat_message` (sent through the app's offline queue, so its
idempotency key is made at enqueue and reused on every retry).

### Deliveries and funding reads for the app (B5b, 2026-12-04)

Migration `20261208120000_fulfilment_funding_reads_b5b`, pgTAP 092, local
only. Two STABLE SECURITY DEFINER reads, `authenticated`:

- `get_fulfilment_queue()`: LM, ZSM, TM, DSM (`assert_tenant_role`, the JWT
  tenant). Paid web orders the caller may dispatch (A5
  `fulfilment_can_dispatch`) and orders in transit they may deliver
  (`fulfilment_delivery_path`), at most 50 each: reference, total, line
  count, code sent, resends today, a live lock, the ZSM lock, and whether
  tracking is set. Never a buyer contact, the code, its hash or the tracking
  text.
- `get_monvelo_agent_claims()`: an ACTIVE member of an ACTIVE agent (42501
  otherwise, tenant staff included): that agent's live CLAIMED financings
  (reference, brand, principal, supply date, expiry, `fundable`). Never the
  shop. Funding stays `monvelo-fund`, a fresh key per attempt.

### Trade catalogue and field checkout (B7, 2026-12-07)

Migration `20261210120000_trade_catalogue_b7`, pgTAP 094, local only. Rulings
(user, 2026-12-06): only ZSA and ASA order; shop owners and POS agents read
the shelf; PureRigin keeps the 2026-10-24 quarter cartons (200ml ₦4,000 a
bottle, pack of 3, carton of 12; 100ml ₦2,500, pack of 6, carton of 24);
Monvelo at checkout is the order first, then a dependent request.

- `central_products.size_label` (1–16 characters, trimmed) and `image_key`
  (`^[a-z0-9][a-z0-9-]{0,62}$`, a bundled `assets/products/<key>.webp`); set
  for the two PureRigin rows.
- `orders.settlement_method`: CASH_ON_DELIVERY, TRANSFER_ON_DELIVERY or
  MONVELO, nullable (older and web orders).
- `place_trade_order(key, shop, lines, territory default null, settlement
  default 'CASH_ON_DELIVERY')` replaces the four-argument form. The
  settlement is part of the request hash (a replay with another is TF002).
  Whole packs, stock and the midnight sweep are unchanged: a cash order still
  PENDING at Lagos midnight is cancelled (A6 §18.1).
- `get_trade_catalogue(p_shop_id default null)`: ZSA, ASA, TM, shop owner,
  POS agent. The territory is the caller's (ASA, TM), the shop's coverage
  territory in the ZSA's zone (else 42501), or the coverage territory of a
  shop the owner owns. Stock from that territory's REGIONAL warehouse:
  `unknown`, `out`, `low` (under one carton) or `in_stock`. `can_order` only
  for ZSA and ASA. Wholesale prices only; no phone, no supplier.
- `get_field_order_shops()`: ZSA (zone) and ASA (territory), through
  coverage, at most 300: id, name, address, territory. Never a phone.
- `get_monvelo_checkout(p_shop_id)`: ZSA and ASA. Mirrors the gates of
  `request_monvelo_financing` in order (tenant setting, the raiser's PAR30,
  enrolment, beat, state, verified email, the 15:00 cutoff, the next supply
  day, freeze), then per active brand: terms, cure, limit, exposure, room.
  Read-only; the request still decides.
- `request_monvelo_financing_for_order(key, p_order_key)`: ZSA, ASA, TM. The
  order is the caller's COMPLETED `place_trade_order` with that idempotency
  key in the active tenant, else P0001; then `request_monvelo_financing`.
  The app queues it with `dependsOn` the order's key, so it waits offline.
- The RTM functions read no `monvelo_*` table (pgTAP 094 checks the bodies).
- Seed: a REGIONAL warehouse per territory, Lagos switched on (contact report
  `CR-SEEDLAGS`), field PINs 2580, and the owned shop Monvelo-ready
  (enrolled, supply days every day, Purerigin terms at 300 bps, a ₦200,000
  opening limit).

### Owner orders and Monvelo on demand (B7 amendment, 2026-12-08)

Migration `20261211120000_owner_orders_monvelo_on_demand`, pgTAP 095, local
only. User rulings (2026-12-08): the shop owner orders for their own shop;
Monvelo is open to every shop, onboarded on demand at checkout; only brand
owners sign contracts.

- `orders.placed_by` (profiles, nullable): who submitted the order when it
  is not the accountable agent (a shop owner).
- `place_trade_order` admits RETAIL_SHOP_OWNER for a shop they own and that
  has coverage (else 42501), in its own territory. The accountable agent
  (`agent_id`, `teafair_agent_id`) is the ACTIVE ASA of the shop's Monvelo
  area (`monvelo_shop_area_asa`, internal), else the territory's ACTIVE TM,
  else P0001. This is the one RTM function that names a `monvelo_` helper;
  pgTAP 045 and 094 allow exactly that name.
- `get_trade_catalogue`: `can_order` also for an owner whose shop has a
  territory. `get_field_order_shops`: an owner gets only their own shops.
- `get_monvelo_checkout(p_shop_id, p_area_id default null)` replaces the
  one-argument form: ZSA, ASA and the shop's owner. An unenrolled or
  WITHDRAWN shop is no longer refused; the reply's `onboarding` gives the
  mode (`OWNER_CONSENT` for the owner, `OWNER_CODE` for a field rep), the
  consent version and the areas of the shop's coverage territory the caller
  may use (an ASA its own, a ZSA its zone's). SUSPENDED and a shop without
  an owner account still refuse.
- `consent_monvelo_for_my_shop(key, shop, area, version)`: the owner's own
  MV-SHARE-2026-10 consent in the app; the tenant must have Monvelo on; the
  area must be in the shop's territory; writes a consumed challenge
  (`IN-APP-OWNER-CONSENT`), the enrolment (`recruited_by` the owner) and the
  shop code; idempotent on an ACTIVE enrolment. A field rep still enrols
  through `monvelo-shop-consent` with the owner's emailed code.
- `request_monvelo_financing` and `..._for_order` admit the owner for an
  order they placed on a shop they own; the owner is the raiser (their own
  PAR30, the TM above the limit). `start_monvelo_funding` takes the
  payment's `teafair_agent_id` from the order, not the raiser.
- 2026-12-09, migration `20261212120000_monvelo_checkout_consent_first`:
  `get_monvelo_checkout` offers `onboarding` only when consent can be given
  now (Monvelo on, an owner account, an area the caller may use); the app
  shows the step whatever the cutoff or supply day says. pgTAP 095 (38).
  Seed: `new-shop-owner@rtm.local` (Kemi Lawal, PIN 2580) owns the second
  Ojodu outlet, never enrolled, to test the consent step on a device.

### The ZSM's Monvelo portfolio (B4b amendment, user 2026-12-19)

Migration `20261221120000_monvelo_portfolio_zsm`, pgTAP 104 (088's ZSM
refusal relabelled), local only. `get_monvelo_portfolio(p_days)` admits the
ZSM: scope `{kind: 'zone', label: '<zone names>'}`, `read_only: true`, the
financings and pledges of the territories of the zones **assigned** to them
(`zsm_zone_ids`: `zones.zsm_id` = the caller) in the active tenant, and the
per-territory table limited to those zones. **Not the §18.3 reach:**
`my_zsm_territory_ids()` and `my_zsm_zone_ids()` add every zone no ACTIVE
ZSM covers (R68), so they are wrong for "my zones" reads. A ZSM assigned no
zone gets 42501 "you cover no zone". Lenders stay a count and ranked shares.
`get_monvelo_agent_exposure` still refuses the ZSM (§16.2.2, §20.2 decision
3). The app's portfolio parser (`src/features/monvelo/common/replies.ts`)
accepts only `territory` and `tenant`: add `zone` before a ZSM screen calls it.

### Platform super admin: two-factor sign-in and request audit (plan v3 Phase A, 2026-12-24)

Migration `20261224120000_platform_admin_aal2`, pgTAP 105 (001, 003, 046,
057, 059, 060, 082, 084 and 096 updated), local only. The plan (admin site at
`admin.teafairweb.com`, a server-side Next.js BFF) was approved by the user
for Phase A only; **Phase D is not approved**.

- `assert_platform_role` refuses a `PLATFORM_SUPER_ADMIN` unless
  `(select auth.jwt()->>'aal') = 'aal2'` (42501 "two-factor sign-in
  required"). `MONVELO_OPERATOR`, `MONVELO_FINANCE` and tenant roles are
  unchanged. Tests acting as the super admin put `'aal', 'aal2'` in their
  claims. `pnpm check:aal` (`scripts/check-aal.mjs`) fails on any misspelling
  of the claim in the repository.
- `audit_logs.actor_aal`: stamped by a BEFORE INSERT trigger when the row's
  actor is the caller (null for cron, webhook and system rows).
- `audit_log_requests`: for audit rows written by platform staff, the
  reported `x-tfa-client-ip`, `x-tfa-user-agent` (else `user-agent`) and
  `x-forwarded-for`, as reported, not proof. Separate from `audit_logs`
  because ZSMs and TMs read that tenant-wide. RLS on, no policy, SELECT for
  `service_role` only, append-only, written only by an AFTER INSERT trigger.
  No foreign key onto `audit_logs`, so 002's TRUNCATE invariant still gets
  P0001.
- Local `config.toml` turns TOTP enrol and verify on (restart the stack for
  GoTrue to pick it up). The seed adds `platform-admin@rtm.local`
  (`PLATFORM_SUPER_ADMIN`, no membership; acts only after enrolling TOTP).
- Recovery: `docs/runbooks/platform-admin-mfa.md`; the tested emergency revert
  is `docs/runbooks/platform-admin-aal2-revert.sql` (not a migration).
- **Deploy order (each step needs its own approval):** TOTP on in the
  dashboard, the admin site live, the production super admin enrols two
  factors and proves an `aal2` session, a manual `db dump`, and only then push
  this migration. Pushed first, it locks out the only production super admin.

### Manager account and Action Inbox (B6, 2026-12-05)

Migration `20261209120000_manager_account_b6`, pgTAP 093, local only.

- `get_manager_account()`: ZSM, TM and ASA in the active tenant (live
  `assert_tenant_role`). Name and sign-in email, role, tenant, member since,
  scope by place name (ZSM zones, TM territory, ASA area and territory),
  counts of shops, POS agents and team (active and invited; never shop
  owners, POS agents, CSM, TENANT_ADMIN or self), unread notifications in
  the active tenant. Never a phone; it reads no `monvelo_*` table.
- `get_monvelo_pending_decisions()`: ZSA, ASA, ZSM from
  `list_monvelo_claim_holds()` (HELD, unexpired: `to_decide` the caller can
  decide, `watching` the rest); TM: AWAITING_APPROVAL requests in their
  territory. Counts only.
- `get_my_inbox(p_limit 1..100, default 50)`: any active member, their own
  rows in the active tenant (a tenant-null row is never shown), with
  `notification_category(kind)` (internal, no grant), fixed copy, a
  reference (`public_reference`, `financing_reference` or `reference` from
  the payload) and `expires_at`. Never the raw payload.
- `mark_notifications_read(p_idempotency_key, p_ids uuid[] default null)`:
  null is every unread row; more than 200 ids is 22023; only the caller's
  unread rows in the active tenant; `{marked}`; no audit row. Queueable.
- `update_my_display_name(p_idempotency_key, p_full_name)`: trims and
  collapses spaces; P0001 for under 2 or over 80 characters and for a digit
  or @; audited through `write_audit` on `profiles` only when it changes.
- Trigger `order_fulfilments_zsm_lock_notice`: when `pin_zsm_lock` turns
  true, a DELIVERY_LOCKED notice to the zone's ZSM (every ACTIVE ZSM when
  that one is not active) and the territory's ACTIVE TM.
- `public.notifications` joins the `supabase_realtime` publication; the app
  filters by `user_id` and drops other tenants' rows.

### Admin provisioning and batch loads (2026-11-27)

Migration `20261127120000_admin_provisioning_batches`, pgTAP 084, local only.
These are the TeafairWeb admin contracts in `docs/spec-b-client.md` §2. All
three are `authenticated`, none takes a tenant id, and each holds the 049
citation guard.

- `provision_tenant(key, name, preferred_code default null)`: for a
  PLATFORM_SUPER_ADMIN. The code is normalised to the tenants CHECK
  `^[A-Z0-9_]{2,16}$`: upper case, every other run of characters one `_`, at
  most 13 characters. A collision appends `_02` … `_99`, under an advisory
  lock. It creates the default `tenant_settings`; the insert triggers add the
  chat channel and the FOOD and COSMETICS categories. Audited on the new
  tenant.
- `upsert_tenant_skus(key, decision_id, items)`: the CSM, citing a CATALOGUE
  decision; the batch form of `upsert_catalogue_product`. It takes 1 to 500
  items, each `sku_code` `^[A-Z0-9_-]{3,40}$` and unique in the batch, with
  positive whole pack factors. The whole batch is validated before the first
  write, so a refusal writes nothing. An unchanged item is `skipped` and gets
  no audit row. Replies `{created, updated, skipped}`.
- `post_opening_stock(key, decision_id, warehouse_id, items, reference default null)`:
  the CSM or the LM, citing a STOCK decision. It works only on a warehouse
  with no movement yet, and later stock is `record_stock_receipt`. Each line
  is a RECEIPT movement plus a batch increment, never an overwrite.
  `reason` is `opening stock: <reference>`. The reference is a GRN-style
  token (`^[A-Za-z0-9][A-Za-z0-9 _./-]{0,79}$`), so it cannot carry an email
  or a `+` phone number.
- Deviation from the request that prompted it: the request gave the
  catalogue and stock loads to ZSM/ASM without a decision. A6 §16.4 and 049
  keep them with the CSM (and the LM for stock), always citing a decision.

### Domain separation (A6 §15)

Migrations `20261028130000`-`20261028130500`, pgTAP 042-045, local only.
User ruling 2026-10-28: Monvelo is strictly B2B trade financing; web sales
never move to Monvelo. The `fintech_*` names are gone.

| Domain | Owns | Never |
|---|---|---|
| Web | `web_pos_partners`, `web_pos_venues`, `web_referral_codes`, `web_commissions`; `tenant_settings.web_*`; storefront and checkout RPCs; `web-checkout`, `web-commission-release`, `web-order-status`, `storefront-*` | reads or writes a `monvelo_` table; has an FK onto one |
| Monvelo | every `monvelo_` table, `areas`, the ZSA/ASA anchors, `MONVELO_*` platform roles; `monvelo-*` gateways | reads or writes a `web_` table; has an FK onto one; pays through the web commission path |
| Shared | `payments` and the Paystack webhook (`process-payment`, `settle_paystack_payment`, `apply_paystack_refund`); `reconcile-funds`; `_shared/payments/`; OTP; the message router; `retail_shops`, `profiles`, `tenants`, `orders` | - |

Renames: `fintech_partners` -> `web_pos_partners`, `fintech_terminals` ->
`web_pos_venues`, `agent_codes` -> `web_referral_codes`, `commission_records`
-> `web_commissions`, `FINTECH_AGENT` -> `POS_AGENT`,
`monvelo_fintech_agents`/`_members` -> `monvelo_agents`/`monvelo_agent_members`,
`upsert_agent_code` -> `upsert_web_referral_code`, `set_terminal_venue` ->
`set_web_pos_venue`, `request_settlement_change`/`approve_settlement_change` ->
`request_monvelo_settlement_change`/`approve_monvelo_settlement_change`,
`fintech-commission-release` -> `web-commission-release`,
`_shared/fintech-liquidity/` -> `_shared/payments/`. `fintech_advances` is
dropped (Monvelo financing replaces it). The full mapping is A6 §15.4. The two
staff RPC results changed: `upsert_web_referral_code` returns
`referral_code_id`, `set_web_pos_venue` returns `venue_id`; and
`order-dispute-evidence` shows `order.referral_code_id`. Public (teafairweb)
responses and the wire keys `subaccount_code`, `commission_bps`,
`partner_share` and the Paystack metadata `agent_code` are unchanged.

**Naming note.** The `fintech_liquidity_*` migration files keep their
historical names; they hold OTP, the Paystack webhook and D1 money; the domains
are `web_*` and `monvelo_*`.

**The commission rule** is under "Teafairweb retail pricing" above: only POS
referral-link orders earn, at `tenant_settings.web_agent_commission_bps`
(0 for every tenant for now).

**The guard** is `042_domain_separation_guard.test.sql`: no function body
names an old identifier (case-sensitive patterns, `terminal_id` tested after
stripping `network_terminal_id`, `commission_bps` banned only as a column
access), no constraint, index, policy or trigger carries an old name, the old
objects are absent, and no cron job names `fintech-commission-release`. `045`
proves the boundary: no body names both a `public.web_` and a `public.monvelo_`
table, and no FK joins the two domains.

**Deploy notes (A6 §15.8; user actions, later; nothing is pushed).** The
remote has the 29 migrations to `20261015130200` and still holds the old
names.

- Pre-push checks (any non-zero result needs a decision):
  1. `select count(*) from public.fintech_advances;` must be 0 (its rows are lost).
  2. `select count(*) from public.fintech_partners where commission_bps > 0;`
     those per-partner rates are dropped; every tenant's rate is 0 afterwards.
  3. `select count(*) from public.tenant_users where role = 'FINTECH_AGENT';`
     informational; those memberships become `POS_AGENT`.
- Redeploy every importer of `_shared/payments/`: `process-payment`,
  `reconcile-funds`, `web-checkout`, `web-commission-release` and
  `monvelo-agent-register`.
- Deploy `web-commission-release` in the same window as the migration push,
  outside the 06:00 UTC run. If the push and the deploy straddle 06:00, the job
  logs one 404 and runs again the next day.
- Idempotency keys logged under the old op names (`upsert_agent_code`,
  `set_terminal_venue`, `request_settlement_change`,
  `approve_settlement_change`) raise TF002 if replayed after the push; no client
  exists, so no action.
- `supabase functions delete fintech-commission-release` only if it was
  deployed by then (the 2026-10-15 record lists six functions, so it was not).
- Never run `supabase config push`.

### Monvelo (A6), Step 1

Migrations `20261028120000`-`20261028120600` (plus the §15 renames above),
pgTAP 036-041 and 045, local only. A6 §16 (Step 1c) and Step 2 are under
"Monvelo (A6) Step 1c and Step 2" below.

- **Tables:** `areas`; `monvelo_agents` and `monvelo_agent_members`;
  `monvelo_shop_enrolments` and `monvelo_consent_challenges` (enrolments and
  challenges); `monvelo_agent_nominations`; `monvelo_tenant_settings`;
  `monvelo_brand_terms`; `monvelo_tenant_fee_terms`.
- **RPCs:** `upsert_area`, `set_monvelo_tenant_settings`,
  `propose_monvelo_brand_terms`, `approve_monvelo_brand_terms`,
  `withdraw_monvelo_brand_terms`, `record_monvelo_fee_terms`,
  `register_monvelo_agent`, `approve_monvelo_agent`, `suspend_monvelo_agent`,
  `set_monvelo_agent_caps`, `add_monvelo_member`,
  `request_monvelo_settlement_change`, `approve_monvelo_settlement_change`,
  `start_monvelo_consent`, `enrol_monvelo_shop`,
  `withdraw_monvelo_shop_consent`, `nominate_monvelo_agent`,
  `close_monvelo_nomination`.
- **Gateways:** `monvelo-agent-register` (Paystack account resolution, then
  `register_monvelo_agent`) and `monvelo-shop-consent` (the owner consent
  code). No new secrets: both need `GATEWAY_SECRET`, and
  `monvelo-agent-register` also needs the Paystack key (`PAYSTACK_SECRET_KEY`).
- **Roles:** `ZSA` (zone) and `ASA` (area) are the street-agent anchors on
  `tenant_role_enum`; `order_channel_enum` `FIELD_DSA` is renamed
  `FIELD_SALES`.

### Monvelo consent MV-SHARE-2026-10

Migration `20261028120600_monvelo_shop_enrolment`, function `monvelo-shop-consent`
(A6 §4.1, NDPA 2023, ruling 10), local only.

- **The consent text.** The owner agrees that Teafair may share the shop's
  name, shop code, location and area with registered Monvelo agents for
  stock financing, and may withdraw at any time. The words are shown in the
  app (Spec B); the WhatsApp message is the authentication OTP template, which
  carries no custom text. Every enrolment records `consent_version`
  (`MV-SHARE-2026-10`) and `consent_at`. New wording is a new version string.
- **Withdrawal.** `withdraw_monvelo_shop_consent` (the shop's owner only) sets
  every ACTIVE or SUSPENDED enrolment of the shop to WITHDRAWN. Re-enrolment
  needs a fresh code and returns the row to ACTIVE with a new consent time.
  Withdrawal leaves `retail_shops.preferred_agent_id` in place, so Step 2+
  readers must require an ACTIVE enrolment before showing a shop to an agent.
- **Destination.** The code goes to the owner's verified profile phone
  (`auth.users.phone_confirmed_at` set), never the shop's contact number.
- **Area guard.** The area must be in the caller's tenant (42501). A ZSA's
  area must lie in a territory of the ZSA's zone; an ASA's area must be the
  ASA's own `tenant_users.area_id` (the stricter reading).
- **Nominations** keep the last four digits of the phone only; the full number
  is dropped in the RPC and reaches the street agent through a notification
  (Step 6).

### Teafair field structure (A6 §17)

Migrations `20261029125000_teafair_field_structure` and
`20261029125100_zone_management`, pgTAP 056 and 057, local only.
User rulings 2026-10-29: the ZSM is a Teafair official overseeing several
tenants; zones are states; one ZSM can cover several zones.

- **Zones are states.** `zones.state_code` (NOT NULL, FK `ng_states`,
  `unique (tenant_id, state_code)`); `zone_name` is a display name. The
  migration backfills by exact state name (case-insensitive) through the
  internal `zone_state_backfill()` and **fails, naming each zone, on any zone
  it cannot match** (or two zones of one tenant on one state); it never
  guesses. **Pre-push:** on the remote, rename every zone to its state's
  `ng_states.name` first:
  `select z.tenant_id, z.id, z.zone_name from zones z left join ng_states s on lower(s.name) = lower(btrim(z.zone_name)) where s.code is null;`
  must return 0 rows.
- **Zones and ZSMs belong to the platform (`20261029125100`).** Three audited
  `PLATFORM_SUPER_ADMIN` RPCs (`authenticated`; `appoint_zone_manager` and
  `create_zone` take `p_tenant_id`, the platform-role exception, as
  `appoint_client_service_manager`):
  - `appoint_zone_manager(key, tenant, phone)`: a confirmed phone becomes an
    INVITED ZSM with no zone, notified (`TENANT_INVITE`); an existing member
    is 23505, a non-ACTIVE tenant P0001.
  - `create_zone(key, tenant, state_code)`: the zone is named after its state;
    a second zone for a state is 23505 "this tenant already has a zone for
    that state".
  - `set_zone_zsm(key, zone, profile)`: the tenant comes from the zone; null
    clears coverage; otherwise the profile must be an ACTIVE ZSM of that
    tenant (P0001); audited with `zsm_id` before and after.

  `upsert_zone` keeps its signature but no longer creates zones (42501 "zones
  are created by a platform administrator"); a ZSM edits only a zone in their
  `zsm_zone_ids` (42501 "this zone is not yours"), only its boundary, and a
  name other than the state's is P0001 "a zone is named after its state".
  `invite_tenant_user` still refuses a ZSM invite.
- **Coverage is `zones.zsm_id`.** A ZSM covers every zone where they are
  `zsm_id`, in each tenant where they hold an ACTIVE ZSM membership. A ZSM's
  `tenant_users` row carries no zone (CHECK `tenant_users_zsm_no_zone`, which
  replaces `tenant_users_zsm_has_zone`). The backfill made each ACTIVE ZSM
  the `zsm_id` of their old zone where it had none (earliest membership
  first; others are listed in a NOTICE), then cleared `zone_id`. A platform
  administrator sets `zones.zsm_id` with `set_zone_zsm` (the
  `zones_check_manager` trigger still requires an ACTIVE ZSM of the tenant).
  **Pre-push:** list the ZSMs who will lose their old zone's coverage (an
  INVITED or DISABLED ZSM, one whose zone already has another `zsm_id`, one
  sharing a zone with an earlier ACTIVE ZSM, or one with no zone), and plan a
  `set_zone_zsm` for each after the push:
  `with pick as (select distinct on (tenant_id, zone_id) tenant_id, zone_id, profile_id from public.tenant_users where role = 'ZSM' and status = 'ACTIVE' and zone_id is not null order by tenant_id, zone_id, created_at, id) select tu.tenant_id, tu.profile_id, tu.status, tu.zone_id from public.tenant_users tu left join public.zones z on z.tenant_id = tu.tenant_id and z.id = tu.zone_id left join pick p on p.tenant_id = tu.tenant_id and p.zone_id = tu.zone_id where tu.role = 'ZSM' and (tu.status <> 'ACTIVE' or coalesce(z.zsm_id, p.profile_id) is distinct from tu.profile_id);`
- **Helpers.** `zsm_zone_ids(tenant, profile)` (internal, SECURITY DEFINER)
  and `my_zsm_zone_ids()` (the caller's zones in the active tenant,
  `authenticated`, for policies). `chat_staff_zone_ids(tenant, profile)`
  (internal) gives a staff member's zones; `chat_staff_zone` now returns a
  ZSM's zone only while they cover exactly one.
- **Recreated (signatures and grants unchanged):** `invite_tenant_user` (the
  territory must be in one of my zones; a ZSA takes the zone of the territory
  named in the invite, or the ZSM's only zone; a ZSM covering several zones
  must name a territory, P0001; the ZSA's manager must cover that zone),
  `upsert_territory`, `upsert_area`, `hide_chat_message`,
  `my_chat_channel_ids` (a multi-zone ZSM is in every ZONE channel and
  territory room of their zones) and `get_or_create_direct_channel` (zone
  rules compare zone sets). `assign_ticket` and `web_route_try` already route
  by the object's zone through `zones.zsm_id` and are unchanged.
  `start_monvelo_consent` checks the ZSA's own `zone_id` and is unchanged.
- **The field force is Teafair staff** (§17.2): only a platform administrator
  appoints a ZSM (`appoint_zone_manager`); ZSMs invite TM, ASM, ZSA and ASA
  within their zones.

### Monvelo (A6) Step 1c and Step 2

Migrations `20261029120000`-`20261029130600`, pgTAP 046-060 (`051`-`054` and
`058` are Step 2), the function `contact-report-upload`, local only. The plan
is `docs/superpowers/plans/2026-10-29-monvelo-step1c-step2.md`; its ledger of
rulings is in `.superpowers/sdd/` (git-ignored).

**Step 1c: tenant representation (A6 §16).**

- **Roles.** `CLIENT_SERVICE_MANAGER` (Teafair staff representing a tenant in
  house; appointed by a `PLATFORM_SUPER_ADMIN` with
  `appoint_client_service_manager`, one membership per tenant served),
  `TENANT_ADMIN` (the tenant's read-only login; every write RPC refuses it with
  42501, except the A7 support-ticket RPCs), `LOGISTICS_MANAGER` (Teafair staff under the CSM; dispatches and
  reads FUNDED financings).
- **Contact reports are the source of truth.** The CSM files an insert-only
  report (`file_contact_report`) with attendees, decisions and recipients;
  corrections supersede it. A ZSM reviews it (`review_contact_report`; a
  `MONVELO_OPERATOR` only while the tenant has no ACTIVE ZSM), then the CSM
  uploads the signed hard copy (`request_contact_report_hard_copy`, the
  `contact-report-upload` gateway, `attach_contact_report_hard_copy`; bucket
  `contact-reports`, PDF/JPEG/PNG up to 10 MB). Only then is a decision
  citable (`assert_citable_decision`).
- **Decision subjects:** `BRAND_TERMS`, `MONVELO_SETTINGS`, `FEES`,
  `CATALOGUE`, `STOCK`, `DISTRIBUTION`, `OTHER`. A citation must match its
  subject and cite the current report of a correction chain.
- **Every tenant agreement cites a decision (zero backdoors):** brand terms
  approval and withdrawal, `set_monvelo_tenant_settings`,
  `record_monvelo_fee_terms`, `upsert_catalogue_product`, the stock RPCs
  (`record_stock_receipt`, `record_stock_transfer`, `record_stock_adjustment`)
  and `set_tenant_operational_state`. `049` scans every function body for
  writes to the guarded tables and fails on any writer that does not cite the
  right subject, unless it is on a named allowlist with a reason.
- **The bridging rule.** The CSM approves brand terms and settings. While a
  tenant has no CSM, a ZSM other than the proposer approves, still citing a
  ZSM-approved, hard-copied decision.
- **Sending is deferred.** Each recipient gets a PENDING
  `contact_report_deliveries` row (the send log); nothing is sent until Step 6
  adds a Meta-approved utility template and a drain through the router.

**Operations (A6 §18).**

- **ZSM scope (§18.3).** ZSM admin and approval powers, and their reads, are
  limited to the zones they cover; an uncovered zone stays open to every
  ACTIVE ZSM of the tenant until one is assigned. Tenant-wide objects (terms,
  settings, contact-report review, web defaults) stay with any ZSM. ZSM-to-ZSM
  direct chat is open.
- **Operational states (§18.4).** `set_state_operational` (platform admin,
  with a reason) switches a state on for the app and the web separately; a
  brand opts in with `set_tenant_operational_state` citing a `DISTRIBUTION`
  decision. New work (web orders, trade orders, enrolment, supply days,
  pledges, financing requests) needs both; placed orders, dispatch, delivery,
  refunds and winding down never do. Opt-ins persist across platform toggles.
- **Stock (§18.1).** Orders reserve stock at placement, first expiry first out
  (`stock_reservations`; `inventory_batches.quantity_reserved` is the stored
  sum, TF001 `insufficient stock` with `{sku_code, available, requested}`);
  dispatch consumes it into `SALE_DISPATCH` movements; a cancel or a refund
  before dispatch releases it; `record_order_return` (LM or CSM) restores goods
  after dispatch, citing the order. Cron `stock-reservation-sweep` (every 15
  min) cancels unpaid web orders after `tenant_settings.web_reservation_hours`
  (24) and cash trade orders still PENDING at the end of their Lagos supply day.

**Step 2: the financing ledger and allocation.**

- **Tables:** `monvelo_platform_settings` (radius 1000 m, preferred window 10
  min, claim 15 min; migration only), `monvelo_supply_days`, `monvelo_pledges`,
  `monvelo_financings` (every §4.4 column; status machine enforced by trigger),
  `monvelo_financing_lines` (one per brand; terms locked once at funding),
  `monvelo_shop_limits` and `monvelo_shop_limit_events` (per-brand limit and
  its insert-only history), `monvelo_financing_claims`,
  `monvelo_tenant_ledger_entries` (insert-only; FUNDED_GROSS positive, every
  other entry negative; no writer until Steps 3 and 5). Monvelo records are
  never deleted, and `service_role` holds no write on the Step 2 tables.
  Tenants never see lenders (§16.2.2): claims are read only by the agent's own
  members and Monvelo staff.
- **RPCs:** `set_monvelo_supply_day`, `pledge_monvelo_funds`,
  `monvelo_supply_days_near`, `monvelo_agents_near`, `place_trade_order` (ZSA,
  ASA or TM; wholesale, whole packs, the territory's oldest REGIONAL
  warehouse), `request_monvelo_financing`, `approve_monvelo_financing` (the
  territory's TM, above the limit), `cancel_monvelo_financing` (the raiser or
  the TM; cancels the trade order and releases its stock),
  `claim_monvelo_financing`, `monvelo_open_offers` (never the owner),
  `monvelo_order_financing_status` (at most 200 orders).
- **Cron `monvelo-offer-sweep`** (every minute, pure SQL): lapsed claims go back
  to OFFERED with no new window; then a request still OFFERED or
  AWAITING_APPROVAL at the end of its Lagos supply day, or whose trade order is
  no longer PENDING (the stock sweep cancels unpaid trade orders), is EXPIRED
  and its trade order cancelled. Rows are audited as `CRON` on the raiser.
- **Allocation (§7.1).** The shop's preferred agent alone may claim during its
  window (only when its pledge covers the request); then any ACTIVE agent
  within the radius (the preferred agent is exempt) whose pledge, less its
  other open claims, covers the principal, within its per-financing and daily
  caps. One open claim per financing; an agent whose claim lapsed cannot claim
  that request again.
- **Credit is the tenant's (§7.2, user 2026-10-30).** Teafair imposes no
  cash-order or trading-history threshold. A shop's per-brand limit opens at
  the tenant's `opening_limit`; above it the TM approves. The tenant sets
  `limit_growth_bps`, `max_limit`, `default_cure_days` and
  `post_default_limit_bps` through `set_monvelo_tenant_settings`, citing a
  `MONVELO_SETTINGS` decision. The platform keeps only integrity checks:
  consent, a verified owner phone, approved terms for every brand of the order
  (all or nothing), a supply day, the operational state.
- **The hybrid default freeze (§18.2).** A shop with an unresolved default
  with any tenant gets no new request or claim for any brand; the message names
  no tenant or brand. After it is cleared, each tenant waits its
  `default_cure_days` ("<Brand> credit resumes on <date>"), and the shop's limit
  for each of its brands restarts once at `post_default_limit_bps` of the
  opening limit.
- **The raiser's overdue share (§7.3).** A ZSA, ASA or TM whose PAR30 (outstanding
  more than 30 days past due, over the outstanding of what they raised that was
  delivered, with every tenant) passes 10% cannot request until it drops.
- **For Step 3:** funding must require a PENDING trade order and debit the
  pledge once; the tenant ledger's writers arrive with funding and payouts.

### Monvelo (A6) Step 3: funding, delivery, repayment, the money sweep

Migrations `20261031120000`-`20261031120600`, pgTAP 061-064, the functions
`monvelo-fund`, `monvelo-confirm-delivery` and `monvelo-confirm-repayment`,
local only. The plan is
`docs/superpowers/plans/2026-10-31-monvelo-step3-funding-repayment.md`. Its
calls, as amended, and the material rulings are recorded in A6 §19.

- **Tables:** `monvelo_flags` (PAYER_MISMATCH, LATE_PAYMENT, AMOUNT_MISMATCH,
  REPAYMENT_REJECTED, REPAYMENT_UNCONFIRMED, FUNDING_REFUNDED; Monvelo staff
  only; reviewed once with `review_monvelo_flag`), `monvelo_rebate_payables`
  and `monvelo_rebate_payable_lines` (what Teafair owes the agent within 24
  hours; the agent's members and Monvelo staff), `monvelo_owner_challenges`
  (the shop owner's DELIVERY and REPAYMENT codes; no reader at all),
  `monvelo_repayments` (the funder's members, the shop owner and Monvelo
  staff). `payments` gains `monvelo_financing_id`, `monvelo_agent_id`,
  `monvelo_started_by`, `monvelo_authorization_url` and
  `monvelo_access_code`, none granted to `authenticated`.
- **RPCs:** `start_monvelo_funding` (the claimant's member; the reference is
  `MV-<financing>-<n>`), `settle_monvelo_funding` (service_role; the webhook
  and the sweep), `dispatch_monvelo_financing` (whoever passes
  `fulfilment_can_dispatch`; consumes the order's reservations),
  `start_monvelo_delivery` / `confirm_monvelo_delivery` (a holder of a
  `fulfilment_delivery_path`; delivery starts the clock and books FUNDED_GROSS
  and the FEE in the tenant ledger), `record_monvelo_repayment` /
  `confirm_monvelo_repayment` (the funder's member who recorded it),
  `reject_monvelo_repayment` (the shop owner; a flag and a HIGH ticket),
  `apply_monvelo_refund` (service_role). Internal: `monvelo_apply_late_charge`,
  `monvelo_delivery_cutoff`, `monvelo_fee_bps_at`, `monvelo_payer_matches`.
  The code RPCs take the gateway proof (`gateway_secret`), like A5's PIN RPCs.
- **Gateways.** `monvelo-fund` starts a Paystack bank transfer to Teafair's
  main account (no split, no callback URL, `channels: ["bank_transfer"]`).
  `monvelo-confirm-delivery` and `monvelo-confirm-repayment` send the owner's
  6-digit code over WhatsApp only, to the owner's verified profile phone, and
  never return it. The deliverer or recorder types in the code the owner reads
  out. A wrong, expired or locked code is a 422.
- **`MV-` routing.** `process-payment` and `reconcile-funds` share
  `_shared/payments/settle.ts`: a reference matching `MV-[A-Z2-7]{8}-n` settles
  through `settle_monvelo_funding`, and its refunds and reversals through
  `apply_monvelo_refund`. `settle_paystack_payment` and
  `apply_paystack_refund` refuse an MV- payment (outcome `monvelo_reference`),
  and `stock-reservation-sweep` ignores it.
- **The payer binding (F1).** A funding counts only if Paystack's Verify shows
  a bank transfer whose masked sender account ends in the agent's
  `settlement_account_last4`, and whose sender name matches the holder's name
  (at least two name tokens of two or more letters, either name inside the
  other). Anything else is flagged and refunded by staff in the Paystack
  dashboard, as D1 does. **Gap:** two accounts with the same holder name and
  the same last four digits cannot be told apart.
- **Cron `monvelo-money-sweep`** (every 5 min, pure SQL, `monvelo_sweep_money`):
  1. FUNDED at or after `funded_at` + 23 h → REFUND_DUE: the order is
     cancelled, its reservations released, the payable cancelled, and a HIGH
     ticket asks staff to refund.
  2. DELIVERED past `due_at` → the one late charge (DEFAULTED_WITH_LATE_CHARGE).
  3. Repayments PENDING for 24 h → EXPIRED, with a flag and a HIGH ticket
     (orphans quietly, R54).
- **Calls and rulings (cost if wrong):**
  - `payments` gains `monvelo_agent_id` and `monvelo_started_by` as well as
    `monvelo_financing_id`, all ungranted. Plan call 12 said one column; the
    late route needs the paying agent (R7, R12). If wrong: two columns to drop.
  - The delivery cutoff is 23 h after `funded_at` (user, 2026-11-01). It
    replaces 23:59 Lagos on the funding day. Delivery stops, and the refund
    falls due, at the same instant (`monvelo_delivery_cutoff`).
  - R9: the lender columns of `monvelo_financings` are out of the tenant's
    column grant. If wrong: tenants would see the lender.
  - R15/R19 (as reworded by R55): audit rows naming an agent, a pledge, a
    payer, a payable, a repayment or its recorder are tenant-null; payment
    rows carry no lender id and stay with the tenant. The four recruitment
    rows are tenant-null too. If wrong: ZSMs lose those rows.
  - R20: only a `fulfilment_delivery_path` holder confirms a delivery; a code
    alone never does. If wrong: a field user without the order in scope
    cannot confirm.
  - R29: at most one FUNDED_GROSS and one FEE per financing (a unique index).
    If wrong: drop the index.
  - R30: an EXPIRED or LOCKED repayment code ends its repayment in the same
    call. If wrong: two PENDING records for a moment; confirmation still caps.
  - R32: only the recording member confirms a repayment. If wrong: a
    colleague cannot finish a hand-over.
  - R34: a suspended funder may still record and confirm repayments. If
    wrong: one status check.
  - R48 (D1–D6): the refund ticket names `MV-…-N`, never the agent; a
    dispatched order's ticket asks for the return; `FUNDING_REFUNDED` flags a
    live financing whose funding was refunded; a funding already refunded
    closes at once with no ticket; unconfirmed-repayment tickets are HIGH; a
    repayment expires at 24 h. If wrong: a line each.
  - R53: `monvelo-fund` stores the checkout after Initialize
    (`payments.monvelo_authorization_url`, `monvelo_access_code`, ungranted;
    `record_monvelo_checkout` on the caller's JWT with the gateway proof,
    R59: only the payment's starter, still an ACTIVE member of an ACTIVE
    agent, while the payment is INITIATED) and a replay returns it without
    calling Paystack. `monvelo-fund` now needs `GATEWAY_SECRET`. A replay with
    nothing stored that Paystack refuses as a duplicate is 409
    `MONVELO_CHECKOUT_LOST`: **the client starts again with a new key.**
  - R54: recording again ends the recorder's own dead-code PENDING
    repayments quietly; the sweep expires orphans (financing closed, or a
    later CONFIRMED repayment by the same recorder) with no flag or ticket.
    The sweep returns `repayments_superseded` beside `repayments_expired`.
  - R56: the refund closing a REFUND_DUE financing resolves its
    `monvelo-refund:<financing>` ticket with a SYSTEM message.
  - R57: `start_monvelo_funding` refuses a suspended agent (42501).
  - R58: the CLAIM route of `settle_monvelo_funding` has no supply-day bound
    by design (the stock sweep cancels an unpaid order; the agent held the
    claim).
- **Exposure cap, pledge restoration, lender summary (A6 §19.4, user
  2026-11-02):** migration `20261031120700` (limits scaled by
  `20261031121100`), pgTAP 065.
  - `monvelo_open_exposure_ceiling()` is one constant, `1000000.00`
    (₦1,000,000; it was `100000.00` until `20261031121100`, user
    2026-11-03); a migration changes it. `monvelo_agent_open_exposure(agent)` counts
    CLAIMED and FUNDED at principal, and DELIVERED and
    DEFAULTED_WITH_LATE_CHARGE at `least(outstanding, principal)`. Both are
    ungranted.
  - `monvelo_claim_refusal` refuses past the ceiling ("this request would
    take your open exposure above ₦1,000,000"), after the daily cap: the claim
    gets a P0001, and the late route gets `late_payment` and a flag.
  - R63 (the user's principle, 2026-11-02: "the central truth is funded order
    fulfilment"): REFUND_DUE counts toward neither the exposure nor the daily
    cap, from the sweep on. Only the pledge waits for the refund.
  - `apply_monvelo_refund`, closing a REFUND_DUE financing, gives the
    principal back to that financing's own pledge, even after its supply day,
    once, with a tenant-null audit row (`monvelo_pledges`). R62: a funding
    already refunded while FUNDED is restored by `monvelo_sweep_money` when it
    closes the financing at once (lock order financing, order, pledge; once,
    while `closed_at` was null; a tenant-null CRON row).
  - `get_lender_reconciliation_summary(p_weeks default 12)` is
    `authenticated` only and returns one row per agent and Lagos funding week.
    An agent's member sees their own agent's rows across tenants (this wins);
    a ZSA sees their zone and an ASA their area, in the active tenant. Anyone
    else gets 42501. The ZSA/ASA reading is the user's decision, an exception
    to §16.2.2.
  - Tests 061–064 raise the ceiling in their own transaction. 045's boundary
    guard names the summary as an exception.
- **Open for later:**
  - Step 5 must not pay a rebate payable whose funding was refunded
    (`FUNDING_REFUNDED` leaves it DUE).
  - Partial refunds are not summed (same as web).
  - Answered (user, 2026-11-02): pledges recycle. The pledge
    is restored when the refund is confirmed: by `apply_monvelo_refund` for a
    REFUND_DUE financing, and by the sweep for a funding already refunded (R62).
    The exposure and the daily cap free at REFUND_DUE (R63).
- **The market-maker allowance (A6 §20, user 2026-11-02):** migrations
  `20261031120800` (the hold), `20261031120900` (the market makers) and
  `20261031121000` (R78: never a member of the held agent), pgTAP 066. Read §20 before touching `monvelo_claim_refusal`,
  `claim_monvelo_financing`, `monvelo_sweep_offers` or the LATE route of
  `settle_monvelo_funding`.
  - **The limits (user 2026-11-03, `20261031121100`):** the cap is
    ₦1,000,000 and the allowance ceiling ₦3,000,000, ten times the original
    ₦100,000 and ₦300,000, keeping the 1:3 ratio. The agent's own `daily_cap`
    and `per_financing_cap` are untouched and still never overridden. Holds
    decided before the change keep their recorded `exposure_after` and
    `within_limit` (R72). 065 and 066 assert the shipped values, then pin
    ₦100,000 and ₦300,000 in their own transaction because their scenarios
    are sized to them.
  - **The hold.** A claim refused only by the ₦1,000,000 cap
    (`monvelo_open_exposure_ceiling()`) that passes at
    `monvelo_allowance_ceiling()` (₦3,000,000, one constant, ungranted) is held
    15 minutes instead: the financing goes `HELD` (exclusive), a
    `monvelo_claim_holds` row records the block and the agent's figures (no API
    role reads it: RLS on, no policy, nothing granted), and the claim replies
    `{held, hold_id, expires_at}`. Every other refusal stands, the daily cap
    included. A HELD request counts toward its agent's exposure at principal,
    in the pledge (check 7) and in the day (check 8), and toward the shop's
    brand limit. A declined agent is barred from that request; a lapsed hold
    is never held again for that agent, who may still claim if the caps pass.
  - **The market makers.** `list_monvelo_claim_holds()` (HELD first, then the
    last 7 days), `get_monvelo_claim_hold(p_hold_id)` and
    `decide_monvelo_claim_hold(p_idempotency_key, p_hold_id, p_allow, p_reason)`,
    `authenticated`: an ACTIVE ZSM whose reach (§18.3) covers the request's
    zone, or an ACTIVE ASA of its area, in the active tenant, never the
    request's raiser (42501; everyone else 42501 too). The view is anonymous
    (call 9): the request, the shop's record and limits in this tenant, the
    block, `within_limit` and `ready`; never the agent or its figures. An
    allow needs a reason of 10+ characters (22023) and re-runs every check at
    ₦3,000,000 under the agent's advisory lock (R13); a refusal raises P0001
    with its text and the hold stays HELD. Success: HELD -> CLAIMED for the
    hold's member with a fresh 15-minute window, then funding as usual. A
    decline: HELD -> OFFERED.
  - **The sweep** lapses a hold at 15 minutes (HELD -> OFFERED), and returns a
    HELD request with no HELD hold to OFFERED. The supply-day end, the stock
    sweep's cancellation and `cancel_monvelo_financing` end a HELD request and
    its hold (LAPSED).
  - **Notices.** `MONVELO_HOLD` (tenant row) to every market maker in scope
    except the raiser: hold, reference and expiry only. `MONVELO_HOLD_DECIDED`
    (tenant-null) to the agent's ACTIVE members on allow, decline and lapse;
    it never names the market maker.
  - **The late route (call 7).** When the paying agent holds an ALLOWED hold
    on the financing, `settle_monvelo_funding` checks the caps at ₦3,000,000;
    otherwise as before. The late route never holds (call 5).
  - Audit rows naming the agent are tenant-null (R15). `monvelo_open_offers`
    skips a request declined for the agent and nets its pledge of its holds.
  - **Rulings (cost if wrong):**
    - R64: a lapsed-hold agent still capped gets "this request was already
      held for you". If wrong: the exposure message instead.
    - R65: hold lapses count in the offers sweep's `lapsed` key (053 pins the
      reply). If wrong: a new key.
    - R66: `monvelo_brand_exposure` counts HELD. If wrong: a shop could be
      over-committed during a hold.
    - R67: the refusal counts the held financing once. If wrong: allows near
      ₦3,000,000 refused.
    - R68: scope is the ZSM's §18.3 reach (`zsm_reach_zone_ids`: covered zones
      plus zones no ACTIVE ZSM covers), not strict coverage. If wrong: in an
      uncovered zone every ZSM of the tenant is told and may decide.
    - R69: a hold past `expires_at` that the sweep has not reached is refused
      as lapsed (P0001). If wrong: a decision in the sweep's minute.
    - R70: `settle_monvelo_funding` is recreated from `20261031120050` (its
      latest body; the plan named `120500`, which only comments it).
    - R71: the shop record: repaid within the window, repaid late, defaulted
      now (`DEFAULTED_WITH_LATE_CHARGE`), open now (`FUNDED`, `DELIVERED`),
      in the hold's tenant. If wrong: a count's definition.
    - R72: `within_limit` is live while HELD, as recorded once decided.
    - R73: the decided notice is tenant-null and never names the market
      maker. If wrong: one payload key.
    - R74: decide locks the agent's advisory lock, the agent, the financing,
      the pledge, then the hold (the claim's order; the hold after the
      financing as in the sweep).
    - R75: `cancel_monvelo_financing` accepts HELD; its hold ends LAPSED with
      a tenant-null row and the agent's notice. If wrong: a HELD request
      waits up to 15 minutes to be cancelled.
    - R76: a second ASA of the same area is a market maker for a request the
      first ASA raised.
    - R77: `p_allow` null is 22023; a reason over 1000 characters is 22023.
    - R78 (final review 2026-11-02): anyone with a membership row in the
      held agent, ACTIVE or REVOKED, is not a market maker for that hold:
      not told, not listed, 42501 on get and decide. `add_monvelo_member`
      accepts any verified profile, tenant staff included, so without this
      an ASA in the agent could allow its own claim. If wrong: a member of
      the agent decides its hold.
- **Field agents decide holds (A6 §22, user 2026-11-03):** migration
  `20261031121300`, pgTAP 068 (066 updated). Replaces §20.2 decision 1;
  where the §20 notes above say "the ZSM and the ASA decide", read this.
  - `monvelo_hold_market_makers(t, area, raiser, agent)` returns the
    **deciders**: ACTIVE ZSAs whose `tenant_users.zone_id` is the request's
    zone and ACTIVE ASAs of its area; only if none is eligible, the ZSMs in
    reach (`zsm_reach_zone_ids`). Notices and `decide_monvelo_claim_hold` use
    it, so a watching ZSM is not notified and gets 42501 "this hold is not
    yours to decide". Live: the fallback ends once a field agent is ACTIVE.
  - `monvelo_hold_viewers(...)` (internal) = the deciders plus the ZSMs in
    reach; `monvelo_claim_hold_rows` filters on it. The view gains
    `can_decide boolean` (HELD, not past expiry, and the caller decides);
    `list_monvelo_claim_holds`, `get_monvelo_claim_hold` and the rows helper
    were dropped and recreated (grants unchanged); the three RPCs accept
    ZSA, ASA and ZSM.
  - Bars: the raiser and anyone with a membership row in the held agent
    (R78), for deciding and seeing. The agent's recruiter is not barred.
- **The agent's exposure meter (audit finding G1, A6 §21.3, 2026-11-03):**
  migration `20261031121200`, pgTAP 067.
  - `get_monvelo_agent_exposure(p_agent_id uuid default null)`, `authenticated`,
    STABLE SECURITY DEFINER, returns one row: `agent_id`, `agent_status`,
    `open_exposure`, `platform_ceiling`, `allowance_ceiling`, `remaining_room`,
    `active_commitments_count`, `personal_daily_limit`, `per_financing_limit`,
    `today_utilized_limit`, `today_remaining_limit` (both remainders floor at 0).
  - `p_agent_id` is a `monvelo_agents.id`, not a profile id. Null means the
    caller's agent when they are an ACTIVE member of exactly one; a member of
    several gets 22023 "name the agent"; a member of none gets 42501.
  - **Callers:** ACTIVE members of the agent and Monvelo staff
    (`is_monvelo_staff()`). Everyone else, every tenant role included (ZSM,
    ASA, ZSA, TM, CSM, TENANT_ADMIN), and an unknown agent alike, gets 42501
    "Unauthorized access to agent exposure metrics" (§16.2.2; §20.2
    decision 3). Staff naming an unknown agent get no row.
  - **Figures** come from the claim's own functions: `open_exposure` is
    `monvelo_agent_open_exposure` (REFUND_DUE counts nothing, R63); the
    ceilings are the constants; the personal limits are
    `monvelo_agents.daily_cap` and `per_financing_cap` (default 0, §21.2;
    there is no limits table); `today_utilized_limit` is the new internal
    `monvelo_agent_day_used(agent)` (ungranted), which mirrors check 8 of
    `monvelo_claim_refusal`: CLAIMED and HELD now plus funded this Lagos day
    unless REFUND_DUE. **Keep the two in step** when either changes.
  - 047 test 10 is intermittent (seen once 2026-11-03): its `[0-9]{10}`
    can match ten digits inside a random UUID in the stored response.
- **Deferred minors (Step 1c/2 final review, 2026-11-04):** migration
  `20261031121400`, pgTAP 069.
  - **The supply day ends live.** `monvelo_supply_day_ended(date)` (internal,
    STABLE; true from midnight Lagos after the date, the sweep's instant, and
    for a null date) closes the minute before `monvelo-offer-sweep` runs.
    `monvelo_claim_refusal` gains check 1b, so `claim_monvelo_financing` and an
    allow through `decide_monvelo_claim_hold` refuse P0001 "this request's
    supply day has ended"; `approve_monvelo_financing` refuses the same. The
    request is left for the sweep to expire. A decline still works. The late
    route (`p_late`) and the CLAIM route of `settle_monvelo_funding` keep no
    supply-day bound (R58).
  - **ZSM nomination reads by zone.** `my_monvelo_nomination_tenant_ids()` now
    covers ZSA, ASA and TM only (tenant-wide, unchanged). A ZSM reads a
    nomination through `my_zsm_monvelo_nomination_ids()` (`authenticated`):
    its shop's enrolment area (in the nomination's tenant, any enrolment
    status) lies in a territory of `my_zsm_territory_ids()`, the §18.3 reach
    (covered zones plus zones no ACTIVE ZSM covers, R68). TENANT_ADMIN reads
    no nomination (it names a candidate agent, §16.2.2). Nominations have no
    ZSM writer.
- **Integration.** `gateway.integration.ts` continues the Step 2 test's
  CLAIMED financing: funding, a lapsed claim that still funds, a payer
  mismatch, dispatch, the delivery code, a part repayment, the late charge and
  REPAID_LATE, and the TENANT_ADMIN's reads. It moves time as postgres through
  `DB_URL`.

### Monvelo (A6) §23: field activation, partners, pairing, cutoff, email codes (2026-11-27)

Migrations `20261127130000`-`20261127130300`, pgTAP 085 and 086, local only.
The rulings, invariants and calls are A6 §23; read it before touching any
of these.

- **Field scope:** `my_monvelo_field_area_ids()` (ZSA: the zone's areas; ASA:
  its area) and `my_monvelo_field_agent_ids()`. Field agents read partners in
  scope plus their own recruits (no longer every ACTIVE agent) and every
  financing in scope. `my_monvelo_territory_ids()` is TM-only (ASM removed).
- **Reads:** `get_monvelo_field_dashboard()` (ZSA/ASA),
  `monvelo_field_partners_near(shop, radius)` (ZSA/ASA, liquidity partners),
  `get_monvelo_tm_oversight(p_days)` (TM; counts only, never a partner). The
  two jsonb reads are exempt in 004.
- **Partners:** `monvelo_agents.partner_kind` (`LIQUIDITY_PARTNER` or
  `RETAIL_INDEPENDENT_PARTNER`, via `p_agent.partner_kind` at registration)
  and `partner_code` (`MP-` + 8 base32), both immutable. Table triggers keep
  pledges and pairings for liquidity partners only.
- **Radius:** `offer_radius_m` is 200 m.
- **Pairing:** `pair_monvelo_shop_agent` and `unpair_monvelo_shop_agent`
  (ZSA own zone, ASA own area; reason 10..500 to unpair; unpairing ends the
  open offers' exclusive window), history in `monvelo_shop_pairings`;
  a RECRUITED nomination records a `NOMINATION` pairing.
- **Cutoff:** a request is for `monvelo_request_supply_date()` (today + 1)
  and only before `monvelo_order_cutoff_at(supply_date)` (15:00 Lagos the
  day before); the TM's approval closes at the same instant. A financed trade
  order's reservations are held through the supply date (`stock_hold_order`;
  a RESERVED row may now take a later expiry, nothing else).
- **Email codes:** the four owner codes go to the verified sign-in email
  (`destination_email`); the gateways send through Resend
  (`_shared/monvelo/code-email.ts`; `RESEND_API_KEY` now required by
  `monvelo-shop-consent`, `monvelo-confirm-delivery` and
  `monvelo-confirm-repayment`; optional `MONVELO_EMAIL_FROM`). A request
  needs the owner's verified email, not phone.
- **Tests written before §23** pin same-day supply, a 23:59:59.999999
  cutoff and 1,000 m in their own transaction, and give each verified-phone
  fixture a verified email. So does the Step 2 integration flow (through
  `DB_URL`; `db reset` afterwards).
- **Deploy:** set `RESEND_API_KEY` (and `MONVELO_EMAIL_FROM`) for the three
  gateways and deploy them straight after the push: the old gateways read
  `destination_phone`, which the RPCs no longer return.

### Addendum A7 (tenant support tickets and ticket emails)

Migrations `20261031121500_tenant_support_tickets` and
`20261031121600_ticket_email_outbox`, pgTAP 070 and 071, the function
`email-outbox-send`, on `main` and GitHub, not deployed.
The spec is `docs/superpowers/specs/2026-11-05-addendum-a7-tenant-support-and-ticket-emails-design.md`.
**A7 deploys after A3, A5 and A6 Step 1c** (it adds triggers to A3's tables
and uses the A6 CSM role).

- **Tenant tickets** (`tenant_support_tickets`, `tenant_support_ticket_messages`;
  `TS-` references; categories `TENANT_SETTLEMENT_DISCREPANCY`,
  `TENANT_STOCK_SHORTAGE`, `TENANT_ONBOARDING_ISSUE`, `TENANT_GENERAL_INQUIRY`).
  A `TENANT_ADMIN` opens and replies: **the one write exception to A6 §16**
  (user, 2026-11-05). The ticket is assigned to the tenant's CSM when it has
  exactly one ACTIVE CSM, otherwise it waits for the `MONVELO_OPERATOR` pool.
- **RPCs** (`authenticated`): `open_tenant_ticket` (TENANT_ADMIN),
  `reply_tenant_ticket` (the tenant's admin, the live assigned CSM, an
  operator; a tenant reply reopens RESOLVED, CLOSED refuses),
  `claim_tenant_ticket` (a CSM of the tenant, only while there is no live
  assignee), `release_tenant_ticket` (the assignee), `assign_tenant_ticket`
  (operator; an ACTIVE CSM of the ticket's tenant, or null),
  `update_tenant_ticket_status` (the assignee or an operator; A3's
  transitions). An assignee who is no longer ACTIVE counts as unassigned.
  A ticket outside the caller's JWT tenant is P0001 "ticket not found";
  operators reach every tenant. **Audit rows are tenant-null** (as A6 R15),
  because the tenant's ZSMs and TMs read `audit_logs` tenant-wide. The cron `close-resolved-tenant-tickets`
  (00:35) closes RESOLVED tickets after 7 days.
- **Reads:** the JWT tenant's ACTIVE `TENANT_ADMIN`s and CSMs
  (`my_tenant_ticket_tenant_ids()`) and `MONVELO_OPERATOR`
  (`is_monvelo_operator()`). ZSMs, TMs, LMs and other tenants read nothing.
- **The email outbox** (`email_outbox`; RLS on, no policy, no grant). Rows are
  written in the transaction that caused them. Tenant emails come from the
  tenant RPCs (opened, Teafair reply, RESOLVED/CLOSED) and go to the opener's
  `profiles.email`. **Buyer emails come from triggers** on A3's tables
  (contact insert, STAFF message insert, status to RESOLVED/CLOSED), so a
  replay enqueues nothing and the A3 RPCs are unchanged. SYSTEM tickets and
  redacted contacts get none. Redaction deletes the ticket's PENDING/SENDING
  rows and nulls the address on the rest. **Payloads carry the reference
  (and status, subject, category), never a message body or the ticket
  secret.**
- **The sender.** Cron `email-outbox-send` (every minute, `pg_net`, the
  `functions_base_url` and `cron_secret` Vault secrets) calls the system
  function, which checks `x-cron-secret`, claims up to 50 rows
  (`claim_email_outbox`, SKIP LOCKED; a SENDING row is reclaimed after 10
  min), sends through Resend with the row id as `Idempotency-Key`, and
  completes each row (`complete_email_outbox`): SENT; RETRY with back-off
  1, 5, 15, 60 min and FAILED after 5 attempts (429, 5xx, network);
  PERMANENT (400, 422); DEFER (no `WEB_SUPPORT_TICKET_URL`, or Resend 401/403
  for a bad key or sender domain: back in 5 min, the attempt given back). Cron `purge-email-outbox` (00:45) deletes
  SENT and FAILED rows after 30 days. The Resend transport now lives in
  `_shared/messaging/resend.ts` (shared with `send-auth-email`).
- **Migration rule.** The buyer triggers fire on any write. A migration that
  backfills `support_tickets.status`, or inserts contacts or STAFF messages,
  must disable `support_tickets_email_status`,
  `support_ticket_contacts_email_opened` or `support_messages_email_staff_reply`
  for that statement, or it emails buyers.
- **The buyer link** is `<WEB_SUPPORT_TICKET_URL>?ref=TK-XXXXXX`; the buyer
  still types the ticket secret on the page. `support-ticket-read` is
  unchanged.
- **Env:** `CRON_SECRET`, `RESEND_API_KEY`, `SUPPORT_EMAIL_FROM` (a
  Resend-verified sender), `WEB_SUPPORT_TICKET_URL`, optional
  `RESEND_API_URL` (tests). `verify_jwt = false` in `config.toml`; listed in
  the Ruling 46 guard as `system: x-cron-secret`.
- **Deploy notes.** Set the four secrets, then deploy `email-outbox-send`
  before pushing `20261031121600` (otherwise the cron job posts to a missing
  function every minute; rows wait, nothing is lost). The teafairweb ticket
  page must accept `?ref=` and pre-fill the reference.

### Addendum A8 (Monvelo cover)

Migrations `20261031121700`-`20261031122900`, pgTAP 072-080, the functions
`monvelo-insurance-declare`, `monvelo-insurance-webhook` and
`monvelo-cover-upload` (and a changed `monvelo-shop-consent` and
`email-outbox-send`). **Merged into `main` 2026-11-08** (`f3d15b0`), on GitHub; not deployed to the Supabase remote.
The spec is `docs/superpowers/specs/2026-11-07-addendum-a8-monvelo-cover-design.md`,
the plan `docs/superpowers/plans/2026-11-07-addendum-a8-monvelo-cover.md`.
**A8 deploys after A6 Step 3 and A7** (it recreates Step 3's dispatch,
delivery, repayment, sweep and summary functions and uses A7's `email_outbox`).

- **Two covers.** GIT (goods in transit) is the tenant's, opted into with
  `monvelo_tenant_settings.git_cover_enabled`: at dispatch, a
  `monvelo_order_git_cover` row, a GIT premium payable (24 h) and a
  `GIT_PREMIUM` tenant-ledger line (negative, the Lagos dispatch day), kept on
  a refund. STORAGE (fire and burglary in the shop) protects the funding
  agent's capital: a shop with its own VERIFIED policy (with a lender-interest
  endorsement, enough sum insured across **all** tenants' open principal) pays
  nothing; otherwise an approved STORAGE product is an auto-policy whose
  premium (rate per 30-day block) comes out of the agent's rebate. With no
  approved product the cover is `NONE` and the full rebate is paid.
- **The quote locks at claim** (§13 call 1, a change to A6). The agent reads
  `get_monvelo_offer_cover(financing, agent)` (net yield) and claims with
  `p_expected_net_yield_bps`; a different quote refuses (P0001 "cover changed;
  review the new yield"). The claim writes `monvelo_financing_cover` and its
  line rows (the brand terms too); funding pays exactly the locked net rebate.
  A brand whose rebate is below the premium is refused at request.
- **The STORAGE payable is created at delivery** (`declared_status` PENDING
  and a `STORAGE_DECLARE`), so a REFUND_DUE financing never has one.
- **The declarations outbox** (`monvelo_insurance_declarations`, no API
  reader): `GIT_DECLARE`, `STORAGE_DECLARE`, `CLAIM_FILE`, written in the
  transaction that caused them; payloads carry references, amounts and dates,
  never a person, contact, account (except a CLAIM_FILE payee's settlement
  account, nested) or lender id (`monvelo_enqueue_declaration` refuses those
  keys). Cron `monvelo-insurance-declare` (every minute, `pg_net`,
  `functions_base_url` + `cron_secret`) claims 20 (`claim_monvelo_declarations`),
  sends each through its insurer's adapter and completes it
  (`complete_monvelo_declaration`: ACCEPTED, REJECTED, RETRY with 2^n min
  back-off up to 6 h for 24 h then FAILED + flag, or MANUAL: parked PENDING
  at `infinity` for `record_monvelo_declaration_outcome`, operator).
- **A rejected storage declaration** (§6.4): cover REJECTED (the financing
  continues uncovered; no STORAGE claim), the DUE premium CANCELLED (a PAID one
  flags `PREMIUM_RECOVERY`), a `monvelo_rebate_topups` row returns the premium
  to the agent (`record_monvelo_topup_paid`, MONVELO_FINANCE), the agent's
  members and the operators are told (`MONVELO_COVER_REJECTED`).
- **Loss claims.** `report_monvelo_loss` (STORAGE: the area's ZSA/ASA or an
  operator, DELIVERED or DEFAULTED, incident between delivery and due date, for
  the unpaid principal; GIT: the tenant's LM or CSM or an operator, FUNDED or
  REFUND_DUE, after dispatch, for the insured value), `file_monvelo_insurance_claim`
  (operator; waits for an ACCEPTED declaration; shop-policy claims are filed
  by hand), `set_monvelo_claim_status`, `record_monvelo_claim_settlement`
  (operator; MANUAL insurers and shop policies) and the webhook. A STORAGE
  settlement closes the financing **`CLOSED_BY_CLAIM`** whatever the amount,
  waives the late charge (`late_charge_waived`), frees the exposure and flags a
  shortfall (`CLAIM_SHORTFALL`; the agent bears it). An open STORAGE claim
  pauses the late charge (sweep and repayment); a full repayment withdraws it;
  a settlement after that is ignored and flagged `CLAIM_SETTLED_AFTER_CLOSE`.
  `get_lender_reconciliation_summary` gains `closed_by_claim_amount` and
  `late_charge_waived` (appended; the function was dropped and recreated).
- **The webhook** `POST /functions/v1/monvelo-insurance-webhook?insurer=<CODE>`
  (public, Ruling 46): a read-only provider lookup, then the adapter's HMAC
  (MOCK: hex HMAC-SHA256 of `"<x-insurer-timestamp>.<raw body>"` with
  `MONVELO_MOCK_INSURER_SECRET`, header `x-insurer-signature`, 5-minute
  window), then Zod (amounts `^\d{1,13}\.\d{2}$`), then one RPC,
  `apply_monvelo_insurer_event`, which records `(insurer, event_id)` and
  applies it in one transaction, scoped to that insurer. A duplicate is 200
  `{duplicate: true}`; an unknown target refuses the whole event (422) so the
  retry still applies. A MANUAL or unknown insurer is 401.
- **Uploads.** `monvelo-cover-upload` signs `monvelo-shop-policies/<shop>/…`
  or `monvelo-claim-evidence/<financing>/…` (PDF, JPEG, PNG, 10 MB) after
  `can_upload_monvelo_cover` on the caller's JWT. The consent gateway gains
  `start_policy` and `submit_policy` (the owner's WhatsApp code, then the
  policy PENDING for an operator's `review_monvelo_shop_policy`).
- **Sweeps (pure SQL).** `monvelo-shop-policy-sweep` (05:00 UTC): VERIFIED
  past expiry -> EXPIRED; expiring within 15 days -> an
  `MONVELO_SHOP_COVER_EXPIRING` email (shop name and date only) to each area
  ZSA/ASA with an email, and an in-app notice. `monvelo-declaration-sweep`
  (every 15 min): `DECLARATION_STALE` once per storage declaration still
  pending 24 h after delivery.
- **Privacy (§16.2.2).** STORAGE cover, payables, top-ups and STORAGE claims
  are Monvelo staff only (top-ups also the agent's members); their audit rows
  and notices are tenant-null. GIT cover and GIT claims are the tenant's
  (TENANT_ADMIN, CSM, LM). 078 proves a TENANT_ADMIN reads no row naming the
  agent.
- **Ruling 46 changes (review before merge).** The guard now names the two
  insurer system functions (`MONVELO_SYSTEM`: the declare function on the cron
  secret, the webhook on the insurer HMAC) as the only `monvelo-*` functions
  that call `serviceRpc()`, and pins the RPCs each may call. `monvelo-cover-upload`
  signs Storage with the secret key (A5 R22, as `contact-report-upload`) and
  still runs its RPC on the caller's JWT.
- **Pre-underwriter policy (user, 2026-11-08; spec §15).** No premium is
  charged and no declaration is sent until a live underwriter's product is
  APPROVED (`monvelo_insurer_underwrites`: an ACTIVE non-MOCK insurer, MANUAL
  included). A MOCK insurer counts only where
  `monvelo_platform_settings.allow_mock_insurers` is true: **leave it false in
  production**; set it true locally or on staging to exercise cover (tests
  074-079 do so in their own transaction).
- **Pre-merge fix pass (122700, test 079):** the settlement is capped at the
  unpaid principal (excess flagged `CLAIM_OVER_RECOVERY`); `claimed_amount`
  follows repayments; `close_monvelo_insurance_claim` (operator) and a rejected
  cover end stalled REPORTED claims; a principal-clearing repayment after
  `due_at` takes the late charge and is never REPAID_WITHIN_WINDOW;
  `monvelo_lock_cover` locks the shop row and re-quotes; a rejected GIT
  declaration writes `GIT_PREMIUM_REVERSAL` (+G).
- **Fix-pass review (122800):** any repayment confirmed after `due_at` applies
  the late charge first, on the whole outstanding (an open claim pauses only
  the sweep); PENDING repayments count against the settlement cap.
- **Onboarding sign-off (122900, test 080; spec §15.2):** `monvelo_terms_versions`
  (wording immutable; DRAFT -> PUBLISHED -> RETIRED; the two §15.2 clauses are
  seeded DRAFT until counsel settles them and a migration publishes them) and
  insert-only `monvelo_terms_acceptances` (SHA-256 of the text shown).
  `accept_monvelo_agent_terms` (an ACTIVE member of the agent) and
  `accept_monvelo_tenant_terms` (the tenant's CSM, citing a MONVELO_SETTINGS
  decision). Tenants never read an agent's acceptance. **Recorded, not yet
  enforced:** `monvelo_terms_accepted(audience, agent, tenant)` is the gate to
  add once the terms are published.
- **Integration:** `gateway.integration.ts` has an A8 case (upload, declare,
  webhook); serve the functions with `MONVELO_MOCK_INSURER_SECRET` set, and
  `db reset` afterwards before `supabase test db` (the run leaves rows that
  exact-count pgTAP tests trip on).
- **No real insurer.** Adapters are `MOCK` and `MANUAL` only (user decision,
  2026-11-07); `MYCOVER` is allowed by the CHECK but has no adapter (its rows
  retry until an operator acts).
- **Env:** `MONVELO_MOCK_INSURER_SECRET` (webhook HMAC, MOCK only; unset means
  every MOCK webhook is 401), `CRON_SECRET`. `verify_jwt = false` for the three
  functions in `config.toml`.
- **Deploy notes.** Deploy `monvelo-insurance-declare` before pushing
  `20261031122300` (its cron job posts every minute). Register insurers and
  products with the operator RPCs (two-person approval). Until an insurer is
  approved, every new financing is `NONE` and pays the full rebate.
- **Tests:** Deno runs here with `--node-modules-dir=none`, because the
  repository root has a `package.json` and pnpm's `node_modules` (repo
  tooling); without it Deno looks for `@sentry/deno` there and fails.
- **Rulings** are in the archived ledger
  (`docs/superpowers/archive/2026-11-07-addendum-a8-monvelo-cover-ledger.md`,
  with both reviews' deferred minors); the material ones: amounts in tests are on a
  48000 whole-pack order; P0001 for bad arguments and not-found (never P0002);
  policy consent uses `monvelo_consent_challenges` (plan correction 1); the
  expiry notice covers 15 days, not one day; the webhook records and applies
  in one transaction; the late-charge pause also guards the repayment path.

### Service-role key standard (Ruling 46, 2026-11-04)

A security standard, not a Monvelo ruling (the A6 rulings skip 46). Three
rules, each enforced by a test.

1. **New-format keys, read in one place.** `_shared/core/keys.ts` is the only
   reader of Supabase API keys. `secretKey()` takes the `sb_secret_…` key
   from `SUPABASE_SECRET_KEYS` (JSON keyed by name, injected by Supabase),
   picking `TEAFAIR_SECRET_KEY_NAME` (default `default`). `publishableKey()`
   does the same for `sb_publishable_…`. Both fall back to the legacy
   `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY` only while the dictionary
   is absent; if it is present but lacks the name, they fail closed. An
   `sb_` key is sent on `apikey` only, never as `Bearer`
   (`secretKeyHeaders`). **Every secret key carries the same `service_role`
   privilege (BYPASSRLS).** A key name such as `gateway` is a label: you can
   revoke that key alone, but it is not a narrower scope. Narrowing stays in
   the database. Supabase deprecates the legacy keys by the end of 2026.
   Disable them in the dashboard only after the staging check below.
   Guard: `keys.test.ts`, plus the last test of `service-role-guard.test.ts`.
2. **Imperative guards before the secret key.**
   `_tests/service-role-guard.test.ts` lists every function that calls
   `serviceRpc()`, with the check it runs first:
   - a hook signature;
   - the Paystack signature;
   - `x-cron-secret`;
   - Turnstile;
   - a capability pair;
   - or, for the storefront reads, a read-only RPC.

   It also lists every function that signs Storage with the key (R22). A new
   caller fails the test until it is reviewed. No `monvelo-*` gateway holds
   the key. The router's service client calls only `log_message_delivery`.
   The only Monvelo RPCs reachable with the key are `settle_monvelo_funding`
   and `apply_monvelo_refund`, from `process-payment` (after the signature)
   and `reconcile-funds` (after the cron secret). This adds to the database
   rule, it does not replace it. `service_role` holds no write on any Monvelo
   table (pgTAP 054, 061). Every Monvelo user RPC derives the actor from
   `auth.uid()` and runs its role, R78 and raiser bars itself, so the gateway
   never re-implements them: claims propose, the database decides.
3. **No secret in a client bundle.** `_tests/secret-scoping.test.ts` scans
   the repository, skipping gitignored local env files, `.git` and
   `node_modules`. It fails on:
   - a client-prefixed secret name (`EXPO_PUBLIC_`, `NEXT_PUBLIC_`, `VITE_`,
     `REACT_APP_` or `PUBLIC_` plus SECRET, SERVICE_ROLE or PRIVATE);
   - a literal `sb_secret_` key;
   - a committed `service_role` JWT;
   - any server key name inside a client tree (`src/`, `app/`, `apps/`,
     `frontend/`, `web/`).

   Spec B's app may hold only the publishable key. teafairweb lives in its
   own repository and needs the same scan there.

**Staging check before disabling the legacy keys.** Create a secret key, then
confirm that `serviceRpc()` (supabase-js) and the Storage signing calls work
with it and with `SUPABASE_SERVICE_ROLE_KEY` unset. Only then disable the
legacy keys. Locally the CLI may inject only the legacy keys, so that path is
the one the integration run proves.

### Redis (user decision 2026-12-02)

The rules are in the root `CLAUDE.md`, "Redis architecture and guardrails".
In short: `_shared/cache/redis.ts` is the only Redis code (Upstash REST,
never TCP); Redis holds the 60 s dashboard cache, idempotency locks and rate
limits only, never a record; keys come from `redisKeys` (tenant id in every
tenant key, emails and phones hashed); caches fail open within 150 ms, locks
and limits return `degraded` on a Redis failure; invalidation is a key
deletion from the mutation's Edge Function, never from SQL. Live consumers:
`send-auth-email` (5 codes per address per 15 min), `process-payment` (the
`idem:paystack` lock on charge.success) and the message router (5 SMS per
number per 15 min before KudiSMS). Locally the sidecar is
`docker-compose.redis.yml` (`pnpm dev:redmi` wires it); unset variables
mean no Redis, which every caller survives.

## Layout

```
supabase/
├── config.toml
├── migrations/        hand-written, ordered — Supabase CLI owns all DDL
├── tests/database/    pgTAP, run by `supabase test db`
└── functions/         Edge Functions — one flat directory per function
    └── _shared/       core/ (gateway kernel, public-gateway, phone) · auth/ · cache/ (Redis) · commerce/ · payments/ · monvelo/ · messaging/ · storage/ · support/ · fulfilment/
```

Code is grouped by domain: `auth`, `rtm-core`, `commerce` (the web
storefront; its tables are `web_*`), `payments` (shared Paystack code),
`monvelo` and the supporting `messaging`, `storage`, `support`, `fulfilment`.
Migration and pgTAP file names carry the domain
(`…_auth_pin_verification.sql`, `008_fintech_liquidity_otp.test.sql`). A
domain gets a `_shared/<domain>/` folder once it has code. The
`fintech_liquidity_*` migration and test files keep their historical names;
they hold OTP, the Paystack webhook and D1 money; the domains are `web_*`
and `monvelo_*`.

Migrations are **hand-written**, not generated from declarative schemas: grants,
column privileges, comments and `cron.schedule` are outside what `db diff`
tracks, and grants are the security core (Spec A §13).

## Writing a migration

- Every new table: `enable row level security` in the same migration, a
  `FOR SELECT` policy, and nothing else. Never an INSERT/UPDATE/DELETE policy.
- Tenant-scoped tables carry `tenant_id uuid not null references
  tenants(id) on delete restrict`, a `unique (tenant_id, id)`, and reference
  other tenant rows through **composite** `(tenant_id, x)` foreign keys so a
  row can never point into another tenant.
- Index every foreign key and every column a policy filters on.
- Mutable tables get the `set_updated_at()` trigger.
- PostGIS lives in the `extensions` schema: write `extensions.geometry(...)`
  and `extensions.st_*` — function search paths do not include it.
- New functions get **no** EXECUTE for PUBLIC/anon/authenticated by default
  (grants migration). Grant explicitly, and only what the API may call.
- Buyer contact details live only in `order_contacts` (addendum A2), readable
  by the ZSM and the order's TM. Never put personal data on `orders` or in an
  audit payload; audit a redacted summary.
- `payments` and `tenant_users` are granted column by column. A new column on
  either is invisible to the app until added to the grant, and the app must
  name columns rather than `select *`.

## Writing an RPC

Follow the skeleton in `20261006130300_write_contract.sql`:

```sql
create or replace function public.<op>(p_idempotency_key uuid, ...)
returns jsonb language plpgsql security definer
set search_path = public, pg_temp as $$
declare
  v_me    public.tenant_users := public.assert_tenant_role(array['ZSM']::public.tenant_role_enum[]);
  v_prior jsonb;
begin
  v_prior := public.idempotency_begin(p_idempotency_key, '<op>', <request jsonb>);
  if v_prior is not null then return v_prior; end if;
  -- validate (P0001), lock contended rows in primary-key order, write
  perform public.write_audit(v_me.tenant_id, '<op>', '<table>', <id>, <before>, <after>, p_idempotency_key);
  return public.idempotency_complete(p_idempotency_key, <response jsonb>);
end; $$;
grant execute on function public.<op>(...) to authenticated;
```

- No `p_tenant_id` parameter, ever (the only exception is `set_active_tenant`,
  which proposes a tenant and is checked against membership).
- Error codes (Spec A §3.5): `P0001` business 422 · `42501` forbidden 403 ·
  `23505` 409 · `TF001` insufficient stock 409 · `TF002` idempotency mismatch
  409 · `40001`/`55P03` retry 503. Do not use `P0002`: it is PL/pgSQL's
  `no_data_found`.
- Pure DB work is an RPC; scheduled pure-SQL work is a `pg_cron` job. Edge
  Functions are for HTTP, PINs and external IO only.
- **PIN-gated RPCs** call `public.consume_pin_pass()` right after
  `idempotency_begin`. The gateway's `requirePin` leaves a single-use pass
  that lasts 60 s, so a call that skips the gateway and goes straight through
  PostgREST still needs the PIN.
- **The one idempotency exception** is `verify_pin`. It returns a
  `pin_check` composite and takes no key: it is a guard, not a queued write,
  and a replayed key must never re-grant a pass.

## Writing an Edge Function

Each function is a self-contained directory. `index.ts` only wires live
dependencies, `handler.ts` exports `create…Handler(deps)`, and tests sit
beside it. Code used by two or more functions goes in `_shared/<domain>/`,
one responsibility per file. Third-party versions appear only in the
`_shared/core/deps*.ts` files: `deps.ts` (zod, standardwebhooks),
`deps-supabase.ts`, `deps-sentry.ts` and `deps-redis.ts`. Each heavy package
has its own file, so a function's module graph holds only the packages it
imports (each one adds build time to every new worker; see "Sentry
observability").

- **User gateways** use `userGateway(schema, handle, liveUserGatewayDeps())`.
  The pipeline: POST only → JWT (`auth.getClaims`) → tenant keys stripped →
  Zod → handler → §3.5 error mapping. The handler's `rpc` forwards the
  caller's JWT. Never import `serviceRpc` into a user gateway. **The one
  exception (A5, R22):** user gateways use the service role only to sign and
  remove Storage objects (`_shared/storage/`) and for the message router's
  `log_message_delivery` write. Every RPC that does the user's work still runs
  on the caller's JWT.
- **PIN-gated operations** call `requirePin(rpc, body.pin)` (from
  `_shared/auth/pin.ts`) before their RPC.
- **System functions** use `serviceRpc()` and authenticate the caller
  themselves: the Auth hooks `auth-verify-claims`, `send-auth-sms` and `send-auth-email`, and `process-payment` (`charge.success`,
  `refund.processed`) by signature; the cron-invoked `reconcile-funds`
  (`{mode: "sweep" | "refunds"}`) and `web-commission-release` (`{}`;
  Spec D1) by the `x-cron-secret` header, compared in constant time against
  `CRON_SECRET` (`_shared/core/cron.ts`). The sweep takes its batch from
  `claim_unconfirmed_payments(50)`, which stamps `last_swept_at` on every row
  it hands out, so a row whose Verify fails still moves to the back. Paystack
  GETs time out after 15 s; `pg_net` waits up to 120 s for a cron call.
- **Public gateways** (`storefront-catalogue`, `web-checkout`; addendum A1;
  `support-ticket-open`, `support-ticket-read`, `support-ticket-message`;
  addendum A3; `storefront-locations`, `web-order-status`; Spec D1) use
  `publicGateway(route, handle, deps)` from `_shared/core/public-gateway.ts`.
  Callers are anonymous, so their RPCs are granted to `service_role` only and
  resolve the tenant from the agent code, or TEAFAIR when there is none
  (codeless). CORS is limited to `WEB_ALLOWED_ORIGINS`; checkout is gated by
  Turnstile. `web-order-status` answers only for a matching
  `(public_reference, paystack_reference)` pair; any miss is 404.
- **`verify_jwt = false`** is set for every function in `config.toml`; each
  one verifies its caller itself.

```bash
supabase functions serve --env-file supabase/functions/.env     # serve locally
deno test --node-modules-dir=none --allow-env --allow-read supabase/functions/   # unit tests (+ R46 guards)
supabase status -o env > supabase/.env.test.local               # then:
deno test --node-modules-dir=none --allow-net --allow-env --env-file=supabase/.env.test.local \
  --env-file=supabase/functions/.env supabase/functions/_tests/gateway.integration.ts
```

**`--node-modules-dir=none` is required** on every `deno test` and `deno check`.
The repo-level tooling uses pnpm, which creates a root `node_modules` beside
`package.json`. Without the flag, Deno looks for the functions' `npm:` imports
(`@sentry/deno`, `postgres`, …) there and fails before any test runs. The flag
keeps Deno on its own cache, so the functions stay out of pnpm's install. There
is deliberately no `deno.json`, so deploy bundling is unchanged.

Before the integration run: `supabase db reset` wipes Vault, so run
`select vault.create_secret('<GATEWAY_SECRET>', 'gateway_secret');` (A5, R16),
and put `GATEWAY_SECRET` and the `WHATSAPP_*` test values in
`supabase/functions/.env` (gitignored; see `.env.example`). The SMS-fallback
test reads `notification_logs` as the TEAFAIR ZSM through PostgREST, so RLS is
exercised (R18).

**Secrets:** copy `supabase/.env.example` and
`supabase/functions/.env.example`; `AUTH_HOOK_SECRET` must match in both. Set
`SMS_PROVIDER=log` locally, and `kudisms` (with `KUDISMS_TOKEN` and
`KUDISMS_SENDER_ID`) anywhere real. `web-checkout` also needs
`TURNSTILE_SECRET_KEY`, `WEB_ALLOWED_ORIGINS` and `WEB_CHECKOUT_CALLBACK_URL`
(see `functions/.env.example`). `reconcile-funds` and
`web-commission-release` need `CRON_SECRET` or they fail at boot.
`support-ticket-open` needs `SUPPORT_TICKET_SECRET_KEY` (addendum A3, above).

The integration test runs its own fake Paystack (Initialize, Verify, List
Refunds, Fetch Subaccount, List Settlements, Settlement Transactions) and
Turnstile on host port 54399, reached from the edge runtime at
`host.docker.internal:54399` (`PAYSTACK_API_BASE`, `TURNSTILE_VERIFY_URL`),
plus a fake WhatsApp Cloud API on the same port (`WHATSAPP_API_URL`, with
`WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_API_VERSION`
set to any values) that records template sends so the test can read codes.
Verification starts use a random `cf-connecting-ip` each, to stay under the
10-per-IP-per-hour limit. If the fake cannot bind (`os error 10013`), Windows has
reserved the port (`netsh interface ipv4 show excludedportrange protocol=tcp`;
on 2026-10-25 the range was 54325-54524): set `INTEGRATION_FAKE_PORT` to a free
port and use that port in every `host.docker.internal:54399` URL of the functions env. The only Vault secret it needs is `gateway_secret`;
it calls the cron functions directly.

### Cron jobs (Spec D1 §10)

`pg_cron` calls `reconcile-funds` (sweep every 5 min, refunds 05:00 UTC) and
`web-commission-release` (06:00 UTC) through `pg_net`
(`public.invoke_system_function`). It reads the base URL and the shared secret
from Vault; the migrations hold no secret values. Create both once **per
environment** (SQL editor or `psql`):

```sql
select vault.create_secret('<functions base url>', 'functions_base_url');
select vault.create_secret('<secret>', 'cron_secret');
```

Locally the URL is `http://host.docker.internal:54321/functions/v1`, and the
secret is the `CRON_SECRET` in `functions/.env`. On the remote it is
`https://<project-ref>.supabase.co/functions/v1`, and the secret must equal the
function secret `CRON_SECRET`. Without them each job logs
`functions_base_url or cron_secret is missing from Vault` and posts nothing.
`supabase db reset` wipes Vault, so recreate them after a reset if you want
the jobs to run locally.

A5 adds the `storage-purge` job (every 15 min, same two secrets), the
pure-SQL jobs `cleanup-upload-slots` (00:45) and
`cleanup-web-phone-verifications` (00:50), and the Vault
secret `gateway_secret` (see Addendum A5); create `gateway_secret` the same way,
once per environment and after every `db reset`.

**Paystack test mode (D1 plan, fact F6).** The Paystack account is in test
mode. Transactions, Verify and refunds behave as they do live, but test mode
is not expected to produce real subaccount settlements. The commission release
path (List Settlements, Settlement Transactions) has therefore been proven only
against the integration fake. Its first real check comes after go-live:
watch the first `web-commission-release` runs and the `release_commission`
audit rows (`share_verified`).

## Testing

```bash
supabase test db                 # all files; look for "Result: PASS"
psql -d "postgresql://postgres:postgres@127.0.0.1:54322/postgres" \
     -qAt -f supabase/tests/database/003_rls.test.sql   # one file, every assertion
```

Act as a user the way PostgREST does: `set_config('role','authenticated',true)`
plus `request.jwt.claims` JSON with `sub` and `app_metadata.active_tenant_id`.
Test helpers created with `create function pg_temp.*` need an explicit
`grant execute … to authenticated`. Write the test first and watch it fail.

If `supabase start` / `db reset` fails with `LegacyDbSetupError` and a realtime
`nxdomain` message, Docker's internal DNS hiccuped; restart Docker Desktop and
retry. `supabase migration up` applies new migrations without a full reset.

If it fails with `HealthCheckTimeoutError … unhealthy`, the host is CPU-starved:
the CLI's 2s probes are not configurable. `[analytics]` is off in
`config.toml` for this reason; keep it off, and stop other heavy containers
before starting.
