# B4 dashboard: design plan

**Status: B4a approved by the user on 2026-12-03 ("All four dashboard tiers (B4a, B4b, B4c, and B4d) are now reviewed and locked. You have my full approval to build Slice B4a"), and built locally. B4b, B4c and B4d are held for their own go-ahead.**

## 0. Locked answers (user, 2026-12-03)

These override the recommendations in §1 and anything below that differs.

- **D1–D6:** the dashboard is **B4** (B4a first; B4b, B4c, B4d held); the offline queue is **B5** (Spec B §11 amended). `dashboard-read` runs `assert_live_membership()` before any cache read, keeps a 60 s Redis entry and shows "Updated Xs ago"; `order-dispatch`, `order-delivery-confirm`, `process-payment` and `web-checkout` clear the tenant's entries after their write succeeds. Role theme defaults with the user's override.
- **Q1:** low stock is "under one carton available", with no per-tenant threshold.
- **Q2:** one aggregate RPC, `get_field_manager_dashboard`, feeds the seven tiles; each tile owns its loading, empty and error state when its key is missing.
- **Roles:** operational ZSM, TM, ASM and **DSA** (the Direct Sales Manager: web sales orders and fulfilment, the door-to-door and street teams); **no DSM**. Read-only CSM and TENANT_ADMIN.
- **Team:** sales booked per ZSA and ASA (orders and naira booked), with active against total field reps.
- **Privacy (NDPA):** no raw buyer phone numbers and no Monvelo lender identities in the cached payload; phones belong on the live, uncached order detail.
- **Tenant switcher:** separate buttons, 8 dp apart, the active one filled, the others bordered surface; never a joined pill or a dropdown.
- **Held, not built:** **B4b** the uncached Monvelo credit and exposure views (ZSA/ASA field, TM oversight, CSM/TENANT_ADMIN portfolio, lender identities masked). **B4c** the ZSA/ASA daily execution with the live MMKV queue badge, and the INFORMAL_STOCKIST warehouse home. **B4d** the passwordless SHOP_OWNER and POS_OWNER buyer home: the live, uncached active order and delivery PIN, plus a 60 s read-through quick reorder and recent invoices.

**Built for B4a (`e82d4a9`, pushed 2026-12-03); the calls below were confirmed by the user on 2026-12-03:**

- Migration `20261203120000_rtm_dashboard_b4a` (pgTAP 087, 50 assertions); gateway `dashboard-read`; invalidation in the four functions; the live home (`(shell)/home`) and the read-only summary (`(shell)/summary`); `ChoiceButtons` in `shared/ui` for the period and the switcher.
- **DSA scope:** themselves and the people who report to them (`reports_to_id`), matched on the order's agent or attributed agent. The DSA now has the field-manager shell (Home, Team, Orders, Chat). This departs from Spec A, where the DSM supervises DSAs and a DSA sees only their own records. DSM stays in the enum, keeps its placeholder home, and the RPC refuses it (42501).
- **No Monvelo count in "Waiting on you":** a TM's pending credit approvals were dropped from the cached payload, because pgTAP 045 bars any non-Monvelo function from reading a Monvelo table (A6 §15). It belongs to B4b's live view.
- **Low stock per warehouse:** one warehouse's surplus does not hide another's shortage.
- **"Overdue" dispatch** means paid and placed 24 h or more ago (there is no `paid_at`).
- **CSM and TENANT_ADMIN password sign-in is not built:** the app still signs everyone in by email code (2026-11-25). A password rule needs its own decision.


Builds on Spec B (`docs/spec-b-client.md`, approved 2026-11-27): §4.1 Bento
Grid, §4.2 themes, §5 tiers, §10 shells. Also builds on the Redis layer
(`8717ee9`; root `CLAUDE.md`, "Redis architecture and guardrails"). Every
screen follows `.claude/awards-mobile-workflow.md`. **References:**
`.claude/references/dashboard/` does not exist yet, so none were used. Phase 0
of the workflow needs a few curated images there before any screen is built
(see §9).

---

## 1. Decisions needed before anything else

| # | Question | Recommendation |
|---|---|---|
| D1 | **Slice numbering.** Spec B §11 defines B4 as *Queue, A5 and realtime* (the offline queue, the fulfilment and `monvelo-fund` wrappers, realtime), and Spec A Phase 4 waits on it. The dashboard is not in Spec B's slices. | Call the dashboard **B4** as you have been, and move Spec B's queue slice to **B5**. The dashboard needs nothing from the queue: it is online reads only. Spec B §11 and the B3 notes ("B4 stays on the queue") are amended in the same change. The alternative is dashboard = B5, with the queue first, because Phase 4 is a Spec A deliverable. |
| D2 | **Which dashboards in this slice.** | **B4a:** the field-manager home (new) and the read-only summary that reuses it. **B4b:** the three Monvelo dashboards whose RPCs already exist (ZSA/ASA field, TM oversight, agent overview). Each half has its own go-ahead. The DSA's "today" is a route and order list, so it belongs to Spec C. |
| D3 | **Read path for cached dashboards.** The app may not talk to Redis, so a cached read must go through an Edge Function. | A new user gateway, `dashboard-read`, for the field-manager home only (§4). Monvelo dashboards stay direct `supabase.rpc` reads, **uncached** (§4.4). |
| D4 | **Revocation versus cache.** A cached figure could be served for up to 60 s after someone loses access. | The gateway runs a cheap live-membership check (an RPC on the caller's JWT) **before** serving from cache, so "claims propose, the database decides" holds. The cache saves only the aggregate query. |
| D5 | **Freshness.** Most RTM writes are direct RPCs with no Edge Function, so they cannot invalidate (no SQL-to-Redis, by the guardrails). | Accept a bound of 60 s and say so on screen ("Updated 40 s ago"). Edge Functions that already exist invalidate after success: `order-dispatch`, `order-delivery-confirm`, `process-payment`, `web-checkout`. Pull-to-refresh refetches, but inside the 60 s it may return the same cached figure. No cache-bypass flag. |
| D6 | **Theme.** Spec B §4.2 offers `dark` for analytical views "by the user's choice", and role defaults decide until then. | Keep the role default (`standard` / `daylight`). Field managers work outdoors in bright light. Dark stays a user choice. |

---

## 2. Scope

**In (B4a):**
- the field-manager home tab (`home`) for ZSM, TM, ASM and DSM;
- the read-only `summary` for CSM and TENANT_ADMIN, the same tiles without actions;
- one new read RPC, `get_field_manager_dashboard(p_bucket)`;
- the `dashboard-read` gateway with the Redis cache;
- cache invalidation in the four Edge Functions of D5;
- gallery samples (fixture data, every tile state, three themes);
- tests (§8).

**In (B4b, separate go-ahead):**
- the ZSA/ASA Monvelo tab on `get_monvelo_field_dashboard()`;
- the TM Monvelo oversight on `get_monvelo_tm_oversight(p_days)`;
- the agent `overview` on `get_monvelo_agent_exposure()` and
  `get_lender_reconciliation_summary()`.

**Out:**
- charts beyond a single sparkline per tile;
- export;
- push notifications (deferred after Spec B, ruling 2026-11-29);
- the G4 "not operational here" banner (after the queue slice);
- TeafairWeb admin dashboards (their own repository);
- geo or presence.

---

## 3. The field-manager home: tiles

Scope comes from the RPC, never from the client. A ZSM sees the zones they
cover (`zsm_zone_ids`), a TM their territory, an ASM their area, and a DSM
their distributor scope. TENANT_ADMIN and CSM see tenant-wide totals and get
no actions. The bucket is `today`, `7d` or `30d`, Lagos calendar days.

| Tile | Span | Content | Source (in scope, in the bucket) | Tone rule |
|---|---|---|---|---|
| **Sales** (hero) | 2×2 | ₦ total and order count; delta against the previous bucket of the same length; one 7-point sparkline | `orders` with status PAID, IN_TRANSIT or DELIVERED, `created_at` in the bucket | delta in words ("+12% vs last 7 days"), never colour alone |
| **Order pipeline** | 2×1 | counts by status: Pending, Paid, In transit, Delivered, Cancelled | `orders.status` | Paid but not dispatched for 24 h or more is the one accent |
| **Awaiting dispatch** | 1×1 | count of paid orders not yet dispatched; tap opens the list (Spec C) | `orders` PAID | warning tone when > 0 |
| **Low stock** | 1×1 | SKUs whose available quantity (quantity minus reserved) is under one carton, in scope warehouses | `inventory_batches` + `central_products.carton_units` | warning tone when > 0 |
| **Waiting on you** | 1×1 | items needing this person. TM: Monvelo approvals (AWAITING_APPROVAL) and holds they decide. ZSM: contact reports to review, tickets to assign | the existing RPC reads, counted | accent when > 0 |
| **Open tickets** | 1×1 | A3 tickets in scope, open or in progress | `support_tickets` (headers only) | none |
| **Team** | 2×1 | active members in scope by role (TM, DSA, ZSA, ASA); invitations pending | `tenant_users` | none |

**Not shown:**
- buyer names or contacts (A2);
- lender identities (A6 §16.2.2);
- Monvelo money on this home. Money stays in B4b's uncached Monvelo reads.

**Open question for you (Q1):** is "under one carton available" the right
low-stock rule? The alternative is a per-tenant threshold, which would need a
setting and a migration.

---

## 4. Data and read path

### 4.1 The RPC

`get_field_manager_dashboard(p_bucket text default 'today') returns jsonb`:
- STABLE, SECURITY DEFINER, `search_path = public, pg_temp`, `authenticated`
  only;
- no key, because it is a read (exempt in 004, as the Monvelo reads are);
- tenant from the JWT, re-checked live with `assert_tenant_role`;
- scope as in §3; `p_bucket` outside `{today, 7d, 30d}` is 22023;
- tiles as named keys, so one failing sub-select does not hide the rest;
- **at most one migration** (plus the membership-check helper of D4).

It returns `{generated_at, bucket, scope: {kind, ids}, sales, pipeline,
awaiting_dispatch, low_stock, waiting_on_you, tickets, team}`. Money is a
decimal string. A tile the role does not get is absent, not zero.

### 4.2 The gateway `dashboard-read`

User gateway (`userGateway`; JWT, Zod, the caller's JWT forwarded). The
service-role key never touches the data.
1. Zod: `{bucket}`.
2. `assert_live_membership()` (D4): the cheap RPC, on the caller's JWT.
3. Key `dash:{tenantId}:{userId}:{role}:{bucket}`, built from the verified
   claims that step 2 just confirmed.
4. `getCachedJson` (fail-open, 150 ms). On a hit, return it with
   `cache: "hit"` and its `generated_at`.
5. On a miss: the RPC on the caller's JWT, then `setCachedJson` (60 s), then
   return it with `cache: "miss"`.

Errors follow the §3.5 contract. Redis down means every read is a miss: same
answer, slower. Ruling 46: listed as a user gateway with no secret key.

### 4.3 The client

- `src/features/dashboard/`, a new feature. It imports only the auth,
  tenant and shell barrels, never a domain feature (Spec B §3).
- `services/dashboard-service.ts` calls the gateway through
  `shared/network/gateway()`.
- `store/dashboard-store.ts`, `useDashboardStore`: memory tier (the sales
  total is financial, §5), registered with the tenant reset. One entry per
  bucket.
- Each tile reads its slice of the one reply. Spec B §4.1 says each tile
  owns its query; here one query serves seven tiles. A tile still owns its
  loading, error and empty state, and a key missing from the reply errors
  that tile alone (**a deviation to approve, Q2**; the alternative is seven
  RPCs).
- Offline: every tile shows "Unavailable offline" (Spec B §4.1), with no
  cached figure on the device. Reconnecting refetches.
- `ShellTabScreen` for `home` and `summary` is replaced by the dashboard
  route. The shell stays unaware of the dashboard feature.

### 4.4 Why the Monvelo dashboards stay uncached (B4b)

Their figures feed decisions within seconds: the exposure decides claims,
and holds expire in 15 minutes. They are per-person and cheap, and they sit
in the Monvelo domain (A6 §15). They read through `supabase.rpc` and are held
in memory, as Spec B §5.2.13 already lists.

---

## 5. Creative direction (workflow phase 1)

**A. Editorial bento (recommended):**
- Spec B's Bento Grid with Swiss typography;
- one 2×2 hero (Sales) in 32-pt tabular numerals and a hairline sparkline;
- every other tile is a number, a label and at most one tone;
- the leaf accent only on "Waiting on you" when it is above zero;
- the bucket switcher is a segmented control under the header.

```
Phone 390                         Tablet 1024 landscape
┌──────────────────────┐          ┌──────────────────────────────┬───────────┐
│ Today | 7 days | 30d │          │ Today | 7 days | 30 days     │  detail   │
├──────────────────────┤          ├──────────────┬───────┬───────┤  pane:    │
│ SALES        ₦486,000│          │ SALES        │Await. │ Low   │  the tile │
│ 37 orders  +12% ▁▃▅▇ │          │ ₦486,000     │ disp. │ stock │  tapped   │
│                      │          │ 37 orders    │   4   │   2   │  (list in │
├──────────┬───────────┤          │ +12% ▁▃▅▇    ├───────┼───────┤  Spec C)  │
│ Awaiting │ Low stock │          │              │Waiting│Tickets│           │
│ dispatch │     2     │          ├──────────────┴───────┼───────┤           │
│    4     │           │          │ PIPELINE  P3 Pd4 T6..│ TEAM  │           │
├──────────┼───────────┤          └──────────────────────┴───────┴───────────┘
│ Waiting  │ Tickets   │
│ on you 3 │     5     │
├──────────┴───────────┤
│ PIPELINE  P 3 · Pd 4 │
│ T 6 · D 21 · C 1     │
├──────────────────────┤
│ TEAM  TM 2 · DSA 9   │
└──────────────────────┘
```

**B. Immersive dark:** the same grid on the `dark` theme, with a botanical
hero and leaf marks for state. It is strong for analytics, but it fights
bright outdoor light, and Spec B makes dark a user choice, not a default.

**C. Kinetic:** the numbers count up on load and the tiles reflow when the
bucket changes, with Reanimated. It looks lively, but it costs frames on
mid-range Android, delays reading the figure, and must stop under reduced
motion.

**Pick: A.** The person is a field manager on a mid-range Android phone, in
sun, on a weak network. The figure must be readable at once and the screen
light to render. A keeps motion to the existing skeletons (pulse, one
shimmer region) and works in all three themes. You can override the pick.

---

## 6. States, copy and accessibility

- **Loading:** a pulse skeleton per tile at its final size, so the layout
  does not jump. The single shimmer region is the hero.
- **Empty:**
  - "No sales yet today" or "No orders in the last 7 days";
  - zeros shown as "0", never blank;
  - low stock at zero reads "Stock is healthy".
- **Error:** that tile alone shows "Couldn't load. Retry". The others render.
- **Offline:** "Unavailable offline" on every tile, and the header's sync
  status.
- **Freshness:** "Updated 40 s ago" under the bucket switcher. It is
  computed from `generated_at`, so it is correct on a cache hit.
- **Touch and contrast:** targets of 48 dp and above, contrast of 4.5:1 and
  above in all three themes (the contrast test). Words carry state, never
  colour alone. Readable at 200% font scale: tiles grow and do not truncate
  figures.
- **Money:** ₦ with grouping and tabular numerals, in one formatter shared
  with the rest of the app.

---

## 7. Gallery samples

`/gallery` gains a "Dashboard" section:
- the field-manager home on fixture replies, one per role: ZSM, TM and the
  read-only summary;
- each tile in loading, empty, error, offline and loaded states;
- all three themes.

Playwright baselines are taken at phone and tablet sizes. The fixtures live
in the dashboard feature's test folder, never in `src/shared/`.

---

## 8. Verification

- **pgTAP** (new file):
  - each role's scope (TM own territory only; ZSM covered zones; an
    uncovered zone follows §18.3);
  - TEAFAIR versus SUREACH isolation;
  - TENANT_ADMIN totals with no actions;
  - a bad bucket raises 22023;
  - money as strings;
  - no buyer contact or lender id anywhere in the reply;
  - the live-membership helper refuses a DISABLED member.
- **Deno:**
  - the gateway's miss then hit;
  - the key built from verified claims only (a forged tenant in the body is
    ignored);
  - Redis down gives the same answer;
  - the membership check runs before every cache read;
  - the four invalidations fire only after their RPC succeeds;
  - the Ruling 46 guard lists the gateway.
- **Jest:** tile state mapping, the money formatter, the freshness label,
  and the store reset on a tenant switch.
- **Playwright** (phone and tablet):
  - each role lands on its dashboard;
  - one tile in error leaves the others rendered;
  - offline shows "Unavailable offline";
  - a tenant switch shows the new tenant's figures and none of the old;
  - the bucket switch refetches;
  - gallery baselines in all three themes.
- **Device check** on the Redmi 14C with `pnpm dev:redmi`, which already
  brings up the Redis sidecar: the cold load, a bucket switch, a cache hit
  within 60 s, airplane mode, and 200% font scale.
- **Critique loop:** score from renders at 390 px and 1024 px, 8/10 or better
  on all four criteria before the screen is shown.

---

## 9. Order of work (after approval)

1. **References:**
   - Approval of this plan, with D1–D6, Q1 and Q2 answered.
   - You (or I, with your consent) curate 4–8 dashboard references into
     `.claude/references/dashboard/`. Workflow phase 0.
2. **Data:**
   - migration and pgTAP for `get_field_manager_dashboard` and
     `assert_live_membership`;
   - `supabase test db`.
3. **Gateway:**
   - `dashboard-read` and the four invalidations;
   - Deno tests and the Ruling 46 listing.
4. **Client:**
   - the `dashboard` feature, the store and the tiles;
   - the gallery samples;
   - Jest.
5. **Checks:**
   - the critique loop on renders;
   - Playwright phone and tablet;
   - the Redmi device check;
   - your report, then B4b on its own go-ahead.

Spec B gets an amendment (§6 the gateway, §10 the home content, §11 the
slice table per D1) in the same change as step 2. It is written as "proposed"
until you approve it.
