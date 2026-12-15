> **Archived 2026-12-15 (user): not being built.** Premise retailers stay
> bank-transfer-first; Monvelo remains shop-centric. Kept for the record only.

# Addendum to A6: Monvelo for DSA-booked premise sales (DRAFT)

**Status:** DRAFT for the user's review (2026-12-15). Nothing here is
approved or built. It follows the user's ruling of 2026-12-15 and the choice,
the same day, to give it its own slice (with Paystack, B10) rather than
change the Monvelo core inside B9.

## 1. The ruling

- A `PREMISE_RETAILER`'s own orders stay **bank transfer only** (B9; Paystack
  joins in B10).
- **Monvelo is allowed** when a **DSA** sells directly to a verified premise
  colleague at their premise of operation, for ease of collections. The
  database must permit Monvelo on a premise sale **only** when the order is
  booked by a DSA for a verified premise retailer in that DSA's territory,
  and never when the retailer books it.

## 2. Why it is its own slice

Every Monvelo financing today belongs to an enrolled, consenting **retail
shop** (A6 §4, §7; A8):

| Monvelo mechanism | Keyed on today | What a premise lacks |
|---|---|---|
| Consent (MV-SHARE-2026-10) | the shop's owner, through `monvelo_shop_enrolments` | an enrolment row; the consent text names a shop |
| Limits and the default freeze | `monvelo_shop_limits (shop, brand)`, `monvelo_brand_exposure(shop)` | a shop id |
| Allocation | the shop's location within 200 m, its preferred agent | a geo point (a premise has an address only) |
| Delivery and repayment codes | the shop owner's verified email | an owner; the retailer is the borrower |
| Cover (A8 STORAGE) | the shop's own policy or an auto-policy on the shop | a shop policy |
| The order | `orders.retail_shop_id` (B9's premise orders have none, by CHECK) | the CHECK `orders_premise_field_sales` forbids MONVELO |

So the borrower must become **a shop or a premise**, through financings,
claims, funding, the codes, exposure, the freeze and cover. That is reviewed
money code (Steps 2–3, §19–§23, A8), so it gets its own spec and tests.

## 3. Proposed design

### 3.1 The borrower

- `monvelo_financings` gains `premise_id uuid` (→ `dsa_premise_retailers`),
  and `shop_id` becomes nullable, with `CHECK (num_nonnulls(shop_id,
  premise_id) = 1)`. The same for `monvelo_shop_limits` /
  `monvelo_shop_limit_events` (or a sibling `monvelo_premise_limits`; see Q2).
- The premise needs a **geo point** for allocation: `dsa_premise_retailers`
  gains `location geometry(Point, 4326)`, captured by the DSA at registration
  (GPS) and confirmed on the first visit.

### 3.2 Consent

- A new consent version, **MV-SHARE-PREMISE-2026-12**: the retailer agrees
  that Teafair may share the premise's name, code, location and area with
  registered Monvelo partners for stock financing, and may withdraw at any
  time (NDPA 2023, as A6 §4.1).
- Given in the app by the retailer, from its own account (as the B7
  amendment's owner consent), or through the DSA with the retailer's emailed
  code. Recorded in `monvelo_premise_enrolments` (sibling of the shop table).

### 3.3 Who books

- A new RPC `place_dsa_premise_order(key, retailer_member_id, lines, mode,
  shop_id, settlement)`: `assert_tenant_role(DSA)`, the retailer must be one
  of the DSA's own (`premise_managed_retailer`), ACTIVE, with a verified
  email, enrolled for Monvelo when `settlement = 'MONVELO'`, in the DSA's
  territory. `placed_by` is the DSA; `premise_retailer_id` the retailer.
- `orders_premise_field_sales` is relaxed to: `settlement_method in
  ('BANK_TRANSFER', 'MONVELO')`, and `MONVELO` only when `placed_by` is not
  the retailer (a trigger, since a CHECK cannot read the role).
  `place_premise_order` keeps refusing MONVELO (B9 pgTAP stays).
- Then `request_monvelo_financing_for_order` as B7 does (the DSA is the
  raiser, so the DSA's PAR30 gate applies).

### 3.4 Codes

- The DELIVERY and REPAYMENT codes go to the **retailer's** verified email
  (the borrower), not a shop owner's.
- SHOP_PICKUP under Monvelo: the pickup code (B9) still goes to the retailer;
  the Monvelo DELIVERY code is replaced by the verified pickup, so the clock
  starts at the hand-over (Q4).

### 3.5 Exposure, limits and the freeze

- `monvelo_agent_open_exposure` is unchanged (it counts financings).
- `monvelo_brand_exposure` and the default freeze key on the borrower (shop
  or premise). A retailer who also owns a shop is two borrowers (Q3).

### 3.6 Cover (A8)

- GIT unchanged (the tenant's, at dispatch).
- STORAGE: a premise has no policy of its own in the first release, so it
  takes the auto-policy (premium from the agent's rebate) when an approved
  product exists, else `NONE` (as today with no underwriter).

### 3.7 Privacy and the domain boundary

- No phone in any read; the retailer's number only through
  `get_active_delivery_contact` (audited).
- 045's boundary holds: the RTM side names only the existing allowed
  `monvelo_` helper(s); the new premise helpers live on the Monvelo side.

## 4. Questions for the user

1. **Who consents:** the retailer in its own app (recommended), or also the
   DSA with the retailer's emailed code?
2. **Limits:** one limit table for shops and premises (a borrower column),
   or a sibling `monvelo_premise_limits`? (Recommended: the borrower column.)
3. **A retailer who also owns a shop:** two borrowers with separate limits
   (recommended), or one?
4. **SHOP_PICKUP under Monvelo:** does the verified pickup start the
   repayment clock (recommended), or is Monvelo limited to
   `DIRECT_DISPATCH` and `STOCKIST_PICKUP`?
5. **The premise's location:** GPS at registration by the DSA
   (recommended), or a later visit?
6. **Opening limit:** the tenant's `opening_limit` as for shops, or a lower
   premise opening limit?

## 5. Tests (when approved)

- pgTAP: the retailer cannot book MONVELO; a DSA can, only for its own
  ACTIVE, enrolled retailer in its territory; another DSA's retailer is
  42501; the borrower XOR; limits, exposure and the freeze per borrower;
  codes to the retailer's email; A8 cover for a premise; 045 and 049 stay
  green.
- API and Playwright: DSA books Monvelo at 360 dp; a partner funds; the
  retailer confirms delivery and repayment with its codes.
