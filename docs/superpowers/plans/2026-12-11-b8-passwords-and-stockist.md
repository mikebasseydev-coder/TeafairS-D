# B8: passwords first (B8a) and the stockist workspace (B8b)

**Status: approved by the user on 2026-12-11.** B8a is built, pushed and
checked on the Redmi 14C before B8b starts.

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

## 3. B8b: stockist workspace (after the Redmi check of B8a)

- `20261215120000_stockist_role_enum`: `STOCKIST`.
- `20261215120100_read_scope_and_shop_phone`: the class A policies move to
  `my_staff_tenant_ids()` (excludes STOCKIST, RETAIL_SHOP_OWNER, POS_AGENT);
  `retail_shops` re-granted without `contact_phone`; `otp_challenges`
  without `destination_phone`.
- `20261215120200_stockist_workspace_b8b`: STOCKIST needs a territory;
  `set_warehouse_stockist` and `set_trade_stockist` (CSM, citing a
  DISTRIBUTION decision); `trade_fulfilment_warehouse()` routes cash and
  transfer orders territory stockist -> zone stockist -> REGIONAL, Monvelo
  orders REGIONAL; `trade_fulfilments`; `trade_delivery_codes` (hashed, no
  reader, 5 tries then 30 min); `confirm_trade_order`, `refuse_trade_order`,
  `dispatch_trade_order` / `resend_trade_delivery_code` /
  `confirm_trade_delivery` (gateway proof; the code to the owner's verified
  email; refused without one); `get_stockist_today`, `get_stockist_orders`,
  `get_stockist_stock`. No monvelo_ or web_ reads.
- Gateways `trade-order-dispatch` (queueable), `trade-delivery-code`,
  `trade-delivery-confirm`.
- App `src/features/stockist/`: Today, Orders, Stock, Account at 360 dp.
- Seed `stockist@rtm.local` (PIN 2580) on the Ojodu Stockist Depot; Ojodu
  routes cash orders there; seeded shops with and without a verified owner
  email.
- Tests: pgTAP 097 (privacy) and 098; Deno for the gateways; Playwright
  `b8b-stockist.spec.ts`; `noMidWordBreaks` in `tests/app/support/layout.ts`.
