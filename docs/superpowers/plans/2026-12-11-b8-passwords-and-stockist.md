# B8: passwords first (B8a) and the stockist workspace (B8b)

**Status: approved by the user on 2026-12-11.** B8a (`bc18dec`) passed all
seven checks on the Redmi 14C on 2026-12-12 and is signed off. B8b was
approved the same day with two additions (§3.1, §3.2).

## 0. Locked rulings (user, 2026-12-11)

- **Sign-in.** Passwordless (emailed code) sign-in is only for third-party
  retail personas: `RETAIL_SHOP_OWNER`, `POS_AGENT` (the POS owners, with
  Monvelo partner members) and, from B9, premise-based retailers. Every other
  person signs in with a password: `STOCKIST`, `DSA`, `DSM`, `TM`, `ZSM`,
  `ZSA`, `ASA`, `ASM`, `LOGISTICS_MANAGER`, warehouse managers,
  `CLIENT_SERVICE_MANAGER`, `TENANT_ADMIN` and every platform role. A person
  holding both kinds of role uses a password.
- **Roles.** `DSM` is the **Direct Sales Manager**; `DSA` the **Direct Sales
  Agent**, reporting to a DSM. They are the direct and affinity channel
  (family ties, church and mosque affinity). The retail shop channel is the
  `ASA` (Area Street Agent) under the `ZSM` / `TM`. **There is no district:**
  Teafair geography is territory and zone only; no district table, column or
  wording.
- **B8a moves the B4a manager scope and shell from DSA to DSM**, scoped by
  territory and zone. The DSA has no shell until B9.
- **Payments.** Paystack stays the only online rail, beside cash on delivery,
  transfer on delivery and Monvelo trade credit. No Moniepoint. Monvelo stays
  trade credit only (A6 §15); store-owner stock credit (B9) is a sales-side
  ledger outside Monvelo.
- **Sequence.** B8a passwords; B8b stockist workspace, routing, stock, owner
  delivery code; B9 premise retailer -> DSA -> nearby store owner with the
  store owner's ledger; B10 Paystack settlement; B11 Monvelo underwriting.

## 1. Findings (2026-12-11)

- `tenant_role_enum`: ZSM, TM, ASM, DSM, DSA, POS_AGENT, RETAIL_SHOP_OWNER,
  ZSA, ASA, CLIENT_SERVICE_MANAGER, TENANT_ADMIN, LOGISTICS_MANAGER. Platform:
  PLATFORM_SUPER_ADMIN, MONVELO_OPERATOR, MONVELO_FINANCE. No STOCKIST role;
  warehouses of kind STOCKIST exist (seed: run by TMs via `manager_id`).
- Everyone signs in by emailed code; the Send Email hook already sorts TEAM,
  MONVELO and TRADE audiences; the access-token hook ignores the method.
- `place_trade_order` always uses the territory's oldest REGIONAL warehouse;
  cash and transfer trade orders have no dispatch path (web dispatch is
  ONLINE only) and the midnight sweep cancels them.
- **Privacy gap 1:** `retail_shops.contact_phone` is readable by any active
  member of any tenant (shared registry policy, table-wide grant).
- **Privacy gap 2:** orders, order items, stock, warehouses, payments and the
  rest of the 22 "class A" tables are readable by every active tenant member,
  shop owners and POS agents included. The app reads none of them directly.

## 2. B8a: passwords first

- Migration `20261214120000_auth_passwords_b8a`:
  - `auth_sign_in_method(user)` (internal): `CODE` when the person's only
    access is RETAIL_SHOP_OWNER, POS_AGENT, a Monvelo partner membership or a
    registered shop; otherwise `PASSWORD`.
  - `auth_email_context` adds `method`; the hook refuses a sign-in code to a
    password person; recovery emails carry the 6-digit code.
  - `access_token_claims` reads the session's sign-in method (the `amr`
    claim, on every mint): the wrong method gets no tenant or platform claims,
    only `password_setup_required`. Code sessions of staff fall out at their
    next refresh.
  - `assert_sign_in_method()` in `accept_tenant_invitation`,
    `decline_tenant_invitation`, `set_tenant_pin`, `change_tenant_pin`.
  - The B4a manager scope (`get_field_manager_dashboard`) moves from DSA to
    DSM (self plus the DSAs reporting to them, territory and zone); DSA is
    refused.
- Functions: `send-auth-email`, `auth-verify-claims`.
- App: email, then Password or "Email me a code"; a refused code switches to
  Password; `/set-password` (recovery code, new password of 12+ characters
  with letters and digits, password sign-in, then the PIN). The DSM gets the
  field-manager shell; the DSA none.
- Seed: staff keep the local password; shop owners and POS agents have none.
  `auth:otp` mints recovery codes for password people.
- Tests: pgTAP 096; Deno for both hooks; unit for the stores; Playwright
  `b8a-auth.spec.ts`, and the shared sign-in helper moves staff to passwords.

## 3. B8b: stockist workspace (approved 2026-12-12, after the Redmi check of B8a)

- `20261215120000_stockist_role_enum`: `STOCKIST` (alone: a new enum value
  cannot be used in the transaction that adds it).
- `20261215120100_read_scope_and_shop_phone`: `my_staff_tenant_ids()` (ACTIVE
  memberships except STOCKIST, RETAIL_SHOP_OWNER, POS_AGENT); the class A
  policies (the 21 Spec A tables under their A6 §15 names, plus
  `stock_movements` and `stock_reservations`) move to it. `retail_shops` is
  re-granted without `contact_phone` (Gap 1) and `otp_challenges` without
  `destination_phone`.
- `20261215120200_stockist_workspace_b8b`:
  - a STOCKIST membership needs a territory (CHECK);
  - `set_warehouse_stockist` (the CSM, citing a DISTRIBUTION decision): an
    ACTIVE STOCKIST of the warehouse's territory becomes the STOCKIST
    warehouse's `manager_id` (null clears it);
  - `set_trade_stockist` (the CSM, citing DISTRIBUTION): a territory's or a
    zone's trade depot (`territories.trade_warehouse_id`,
    `zones.trade_warehouse_id`);
  - `trade_fulfilment_warehouse()` (internal): cash and transfer orders go to
    the territory's depot, else the zone's, each only while an ACTIVE
    STOCKIST runs it, else the territory's oldest REGIONAL warehouse; Monvelo
    orders always go REGIONAL. `place_trade_order` calls it;
  - `trade_fulfilments` (one row per handled order: CONFIRMED, IN_TRANSIT,
    DELIVERED, REFUSED) and `trade_delivery_codes` (bcrypt hash, no reader;
    5 wrong codes lock it for 30 minutes; at most 3 codes an hour);
  - `confirm_trade_order` (holds the stock; the midnight sweep skips a
    confirmed order), `refuse_trade_order` (reason 5..300; cancels and
    releases; the accountable agent is told), `dispatch_trade_order`,
    `resend_trade_delivery_code`, `confirm_trade_delivery` (the last three
    behind the gateway proof). Who: whoever `fulfilment_can_dispatch` allows
    for the order's warehouse (its STOCKIST manager, the LM, the zone's ZSM);
    cash and transfer orders only (Monvelo keeps `dispatch_monvelo_financing`);
  - the code goes to the shop owner's verified email; dispatch is refused
    without one;
  - reads `get_stockist_today`, `get_stockist_orders`, `get_stockist_stock`
    (STOCKIST only, the depots they run). No phone, no email, no
    `monvelo_` or `web_` read.
- Gateways `trade-order-dispatch` (queueable; a replay sends nothing),
  `trade-delivery-code` and `trade-delivery-confirm` (online only, a fresh key
  per try). The copy is in `_shared/trade/code-email.ts` (Resend).
- App `src/features/stockist/`: Today, Orders, Stock, Account at 360 dp.
- Seed `stockist@rtm.local` (`Password123!`, PIN 2580) runs the Ojodu
  Stockist Depot; Ojodu routes cash and transfer orders there; seeded shops
  with and without a verified owner email.
- Tests: pgTAP 097 (privacy, the delivery contact, payout privacy) and 098
  (the workspace); Deno for the gateways; Playwright `b8b-stockist.spec.ts`
  at 360 dp; `noMidWordBreaks` in `tests/app/support/layout.ts`.

### 3.1 Addition 1 (user 2026-12-12): the delivery contact, just in time

- `retail_shops.contact_phone` and `otp_challenges.destination_phone` stay
  revoked from `authenticated` (Gap 1 closed).
- `get_active_delivery_contact(p_order_id uuid)`: SECURITY DEFINER, VOLATILE
  (it audits, as `get_order_dispute_evidence`), no idempotency key (a read).
  Only the STOCKIST who runs the order's fulfilment warehouse, through an
  internal `trade_contact_role(me, order)` that B9 extends with the DSA. The
  phone is returned only while the order's trade fulfilment is CONFIRMED or
  IN_TRANSIT; DELIVERED, REFUSED, CANCELLED (and no fulfilment yet) are
  42501. Every call that returns writes `TRADE_DELIVERY_CONTACT_VIEWED` to
  `audit_logs` (the order and the shop; never the number).
- `get_stockist_today`, `get_stockist_orders` and `get_stockist_stock` carry
  no phone (pgTAP 097 checks their output).
- App: "Call shop" on the In transit card fetches the number only when
  tapped and opens the dialler; the number is never stored.

### 3.2 Addition 2 (user 2026-12-12): payout and KYC profile

- `agent_payout_profiles` (one row per person): `phone_number` (E.164
  `+234…`), `bvn` (11 digits), `bank_code` (3 to 6 digits), `account_number`
  (10-digit NUBAN). RLS on, no policy; no grant to `anon` or `authenticated`;
  `service_role` SELECT only. Readable by finance settlement RPCs (B10).
  **Call:** the BVN is stored as given, in this locked table, because the user
  asked for it to be readable by finance; Spec A's `user_secure_profiles`
  (its keyed `bvn_nin_hash`) is untouched and still unused.
- `upsert_agent_payout_profile(p_idempotency_key, p_phone, p_bvn, p_bank_code,
  p_account_number)`: ASA, DSA, ZSA, DSM, TM, ZSM, STOCKIST in the active
  tenant. A null keeps the stored value; the first save needs all four.
  Validates a Nigerian mobile (`0…`, `234…` or `+234…`, stored `+234…`), an
  11-digit BVN, a 3–6 digit bank code and a 10-digit NUBAN. The idempotency
  request holds SHA-256 digests (salted with the key) of the phone, BVN and
  account, never the values; the audit row holds `bvn_on_file`, `bank_code`
  and the last four digits of the account only.
- `get_my_payout_profile()` (a read; the user's text said `get_my_account`,
  which does not exist; `get_manager_account` serves only ZSM, TM and ASA):
  `phone`, `bvn_on_file`, `bvn_last4`, `bank_code`, `account_last4`,
  `updated_at`. Never the BVN or the full account number.
- App: "Payout & verification" in `src/features/account/` (`/payout`), from
  the Account screen (ZSM, TM, ASA), the header's Account sheet (ZSA, DSA,
  DSM) and the STOCKIST's Account tab. 360 dp; online only (BVN never
  queued: the queue is stored on the phone).
