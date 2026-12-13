# Slice B8c: the Central Warehouse workspace and Finance's payment gate

Requested by the user on 2026-12-13, before B9. Rulings asked and answered
the same day:

| Question | Ruling |
|---|---|
| Who runs the Central/Regional warehouse? | Reuse `LOGISTICS_MANAGER`, tenant-wide over every CENTRAL and REGIONAL warehouse of the tenant. No new WAREHOUSE_MANAGER. |
| Who clears transfers? | A new tenant role `FINANCE_OFFICER` (password sign-in, tenant-wide), plus `TENANT_ADMIN`. A small "Transfers to clear" screen in the app. |
| How does a warehouse order get paid? | A new settlement `BANK_TRANSFER`, paid before dispatch. Checkout offers only it (and Monvelo) where the order routes to a Central/Regional warehouse. Cash and transfer on delivery stay with stockist depots. The gate opens on Finance's clearance or on a SUCCESS payment, so B10's Paystack can plug in. |
| Monvelo orders at the warehouse? | Shown read-only in Orders, from `orders` columns only (pgTAP 045). |

## Separation of duties

The warehouse never approves a transfer, marks an order paid or takes money.
An uncleared bank transfer order sits read-only under "Awaiting Finance"
with no button. Confirm and dispatch are refused by a table trigger until it
is cleared, so no code path can skip the gate. A paid order is never refused
at the warehouse; Finance handles a refund. Whoever placed or sold an order
cannot clear it.

## What was built

- **Database** (migrations `20261216120000`, `20261216120100`; pgTAP 099,
  70 assertions): the role, the settlement, `trade_payment_clearances`, the
  gate trigger, the routing change, `approve_trade_order_payment`,
  `get_trade_payments_to_clear`, `get_warehouse_today/orders/stock`, the
  invite rules (the CSM invites LM, TENANT_ADMIN and FINANCE_OFFICER; the ZSM
  invites a STOCKIST), and the catalogue's `fulfilment` and `settlements`.
  The details are in `supabase/CLAUDE.md`.
- **App:** `src/features/stockist` became `src/features/warehouse`, one set of
  desk screens (`desk: "depot" | "warehouse"`). The LM's tabs: Today, Orders,
  Stock, Deliveries (web orders, both sections) and Account. A new
  `src/features/finance` holds Transfers (online only, a fresh key per try).
  The FINANCE_OFFICER shell has Transfers and Account; TENANT_ADMIN gains
  Transfers. Checkout offers only the server's allowed settlements and moves
  a stale choice to the first allowed one.
- **Seed:** `warehouse@rtm.local`, `finance@rtm.local` (password, PIN 2580),
  `omole-owner@rtm.local`, and two bank transfer orders at the Omole
  Regional Warehouse (one cleared, one awaiting Finance).
- **Tests:** pgTAP 099; unit tests for the desk, finance and catalogue
  parsers and the shells; Playwright `b8c-warehouse.spec.ts` (360 dp and
  tablet). B3, B5b and the B7 fixture were updated for the new tabs and
  routing.

## Calls made while building (cost if wrong)

- **Cash with no stockist is refused**, not sent to the REGIONAL warehouse
  as before. Existing tests that relied on the old fallback now name
  Monvelo, and the B7 fixture gained a stockist depot. If wrong: restore the
  REGIONAL fallback in `trade_fulfilment_warehouse` for on-delivery orders.
- **The LM's web dispatch moved** from its own tab to the Deliveries tab
  (both sections), to keep within five tabs. If wrong: swap Stock or Account
  for Dispatch.
- **No CSM persona in the seed.** The LM reports to the ZSM, because a CSM in
  TEAFAIR would change the bridging rule and ticket routing the API tests
  rely on.
- **Clearing is online only**, never queued, so two officers cannot both
  hold a clearance on their phones for the same transfer.
- **No PIN step on clearance.** It is audited and refused for the placer,
  but it does not go through `requirePin`. If Finance wants a PIN, add a
  gateway.
