// Local RTM seed for the API tests (pnpm db:seed). Idempotent: every row has a
// deterministic id, so a re-run updates or skips instead of duplicating.
//
// What it builds, in the TEAFAIR tenant (Spec A: Teafair is itself a tenant):
//   zone "Lagos Mainland North" (LA), ZSM manager@rtm.local
//   ├── territory "Ojodu-Berger"     TM rep1@rtm.local, "Ojodu Stockist Depot" (B8b: stockist@rtm.local runs it)
//   └── territory "Omole-Agidingbi"  TM rep2@rtm.local, "Omole Stockist Depot" (rep2 manages it)
//   15 retail shops in the Ojodu/Ikeja box (8 covered by Ojodu, 7 by Omole),
//   20 FMCG SKUs (fictional house brands), one batch per SKU per depot,
//   two PAID web orders with buyer contacts (one per territory), stock reserved.
//   Monvelo (A6) opted in: area "Ojodu Central" and its ASA asa@rtm.local
//   (reports to rep1), the zone's ZSA zsa@rtm.local (reports to the ZSM), an
//   ACTIVE POS agent the ASA recruited with its staff pos-agent@rtm.local (the
//   Monvelo "fintech agent"), the platform operator monvelo-ops@rtm.local, and
//   the owner of the first Ojodu outlet, shop-owner@rtm.local (an ACTIVE
//   RETAIL_SHOP_OWNER of TEAFAIR, PIN 2580, so the owner lands on Restock).
// Plus a second tenant, LAGOSFMCG, with its own zone, territory, depot and
// SKUs, not opted in to Monvelo, whose only members are a TM
// (lagos-tm@rtm.local) and an ASA under them (lagos-asa@rtm.local), so the
// tests can prove tenant isolation.
//
// Users go through the Auth admin API (supabase-js, secret key). Domain rows are
// fixtures written as `postgres` over the local DB URL: clients never write
// tables (Spec A §9), and the stock reservation writers have no API grant at
// all, so a PostgREST service-role write could not build a reserved order.
//
// Local only: it refuses any API or DB URL that is not on 127.0.0.1/localhost.
// It prints no secret, token or full phone number.
import { createHash } from "node:crypto";
import path from "node:path";
import { config as loadEnv } from "dotenv";
import { fakerEN_NG as faker } from "@faker-js/faker";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

const SUPABASE_DIR = __dirname;
loadEnv({ path: path.join(SUPABASE_DIR, ".env.test.local"), quiet: true });
loadEnv({ path: path.join(SUPABASE_DIR, "..", ".env"), quiet: true });

// ── deterministic ids ───────────────────────────────────────────────────
/** A stable UUID (v5 layout) for a seed row name, so re-runs hit the same rows. */
export function sid(name: string): string {
  const b = createHash("sha1").update(`teafair-rtm-seed:${name}`).digest().subarray(0, 16);
  b[6] = (b[6] & 0x0f) | 0x50;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = b.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export const PASSWORD = "Password123!"; // local seed personas only (minimum length 12)

export const SEED = {
  teafairTenantId: "7eaf0000-0000-4000-8000-000000000001", // created by 20261006130600_teafair_tenant.sql
  otherTenantId: sid("tenant:LAGOSFMCG"),
  zoneId: sid("zone:lagos-mainland-north"),
  ojoduTerritoryId: sid("territory:ojodu-berger"),
  omoleTerritoryId: sid("territory:omole-agidingbi"),
  ojoduDepotId: sid("warehouse:ojodu-depot"),
  omoleDepotId: sid("warehouse:omole-depot"),
  otherZoneId: sid("zone:lagosfmcg-ikeja"),
  otherTerritoryId: sid("territory:lagosfmcg-ikeja-central"),
  otherDepotId: sid("warehouse:lagosfmcg-ikeja"),
  rep1OrderId: sid("order:rep1-with-contact"),
  rep2OrderId: sid("order:rep2-with-contact"),
  /** Ojodu, Lagos: the depot and the field GPS the tests use. */
  ojoduGps: { lat: 6.6285, lng: 3.3612 },
  users: {
    manager: { email: "manager@rtm.local", phone: "2348000000901", name: "Adaeze Okonkwo" },
    rep1: { email: "rep1@rtm.local", phone: "2348000000902", name: "Tunde Bakare" },
    rep2: { email: "rep2@rtm.local", phone: "2348000000903", name: "Ifeoma Nwosu" },
    /** Monvelo street agent (A6 §3): ASA of the Ojodu Central area, reports to rep1 (the territory's TM). */
    asa: { email: "asa@rtm.local", phone: "2348000000904", name: "Bola Adebayo" },
    /** Monvelo platform staff (profiles.platform_role MONVELO_OPERATOR), no tenant membership. */
    monveloOps: { email: "monvelo-ops@rtm.local", phone: "2348000000905", name: "Chidi Obi" },
    /** Platform super admin (profiles.platform_role PLATFORM_SUPER_ADMIN), no tenant membership; acts only after two-factor sign-in (aal2). Local only. */
    platformAdmin: { email: "platform-admin@rtm.local", phone: "2348000000925", name: "Tolu Bankole" },
    /** Monvelo street agent (A6 §3): ZSA of the zone, reports to the ZSM. */
    zsa: { email: "zsa@rtm.local", phone: "2348000000906", name: "Emeka Nnadi" },
    /** The owner of the first Ojodu outlet (retail_shops.owner_id); RETAIL_SHOP_OWNER in TEAFAIR (PIN 2580). */
    shopOwner: { email: "shop-owner@rtm.local", phone: "2348000000907", name: "Funke Akande" },
    /**
     * The owner of the second Ojodu outlet, NOT enrolled in Monvelo: the
     * on-demand consent step at checkout (2026-12-09), for the owner ordering
     * themselves or the ASA/ZSA with the owner's emailed code. TEAFAIR, PIN 2580.
     */
    newShopOwner: { email: "new-shop-owner@rtm.local", phone: "2348000000914", name: "Kemi Lawal" },
    /**
     * Monvelo "fintech agent": staff (monvelo_agent_members) of the seeded ACTIVE POS
     * agent the ASA recruited. Not the web POS_AGENT tenant role (A6 §15).
     */
    fintechAgent: { email: "pos-agent@rtm.local", phone: "2348000000908", name: "Yusuf Bello" },
    /** LAGOSFMCG (not opted in to Monvelo): the territory's TM and an ASA under them. */
    lagosTm: { email: "lagos-tm@rtm.local", phone: "2348000000909", name: "Ngozi Eze" },
    lagosAsa: { email: "lagos-asa@rtm.local", phone: "2348000000910", name: "Sola Martins" },
    /**
     * The device-check persona (Redmi 14C, Spec B §11): a TM in two tenants, for the
     * tenant switcher and the per-membership PIN. TEAFAIR (primary) PIN 2580, SUREACH PIN 1590.
     */
    redmiTm: { email: "redmi-tm@rtm.local", phone: "2348000000913", name: "Redmi Tester" },
    /**
     * B8a (2026-12-11): the Direct Sales Manager of Ojodu-Berger, under rep1 (the
     * TM), with the field-manager dashboard; and a Direct Sales Agent under them,
     * who has only a placeholder home until B9. Both sign in with the seed
     * password and PIN 2580.
     */
    dsm: { email: "dsm@rtm.local", phone: "2348000000915", name: "Grace Ojo" },
    dsa: { email: "dsa@rtm.local", phone: "2348000000916", name: "Musa Danladi" },
    /** B8b: the STOCKIST who runs the Ojodu Stockist Depot (password, PIN 2580). */
    stockist: { email: "stockist@rtm.local", phone: "2348000000917", name: "Halima Yusuf" },
    /**
     * B8c (2026-12-13): the logistics manager who runs every Central/Regional
     * warehouse (reporting to the zone's ZSM: TEAFAIR has no CSM in the seed,
     * and adding one would change the bridging rule the API tests rely on),
     * and the finance officer who clears bank transfers. Password, PIN 2580.
     */
    warehouse: { email: "warehouse@rtm.local", phone: "2348000000919", name: "Femi Adewale" },
    finance: { email: "finance@rtm.local", phone: "2348000000920", name: "Zainab Garba" },
    /** B8c: the owner of the first Omole outlet (no stockist there): bank transfer orders, codes by email. */
    omoleOwner: { email: "omole-owner@rtm.local", phone: "2348000000921", name: "Bisi Ogunleye" },
    /** B8d (2026-12-14): the tenant's read-only admin: Stockists (live depot stock) and close of business. */
    tenantAdmin: { email: "tenant-admin@rtm.local", phone: "2348000000922", name: "Ngozi Okafor" },
    /**
     * B9 (2026-12-14): a premise-based retailer (zero inventory) in Ojodu-Berger,
     * registered by the DSA (Musa Danladi) and paired with Funke Akande Provisions.
     * Password, PIN 2580.
     */
    reseller: { email: "reseller@rtm.local", phone: "2348000000923", name: "Amaka Obi" },
    /**
     * 2026-12-15: a first-time invitee for the B2 device check. An INVITED DSA
     * under the DSM in Ojodu-Berger, with a confirmed email and NO password, so
     * the first sign-in goes email -> "Set or reset password" -> the emailed
     * code -> a new password -> Your invitations -> Accept -> the PIN. A
     * re-seed puts it back to INVITED with no password and no PIN.
     */
    invitee: { email: "invitee@rtm.local", phone: "2348000000924", name: "Chinedu Okoro" },
  },
  /** The Ojodu area the ASA works (A6 §3: zone - territory - area). */
  ojoduAreaId: sid("area:ojodu-central"),
  /** LAGOSFMCG's area, for its ASA. */
  otherAreaId: sid("area:lagosfmcg-allen"),
  /** The first Ojodu outlet, owned by the shop owner persona. */
  ownedShopId: sid("shop:0"),
  /** The second Ojodu outlet: owned by newShopOwner, never enrolled in Monvelo. */
  newOwnedShopId: sid("shop:1"),
  /**
   * The two owned outlets carry their owners' names (2026-12-10): with faker
   * names ("Ajakaiye Supermarket") nobody could tell Kemi Lawal's outlet in the
   * ASA's "Order for which shop?" list. The other 13 keep faker names.
   */
  ownedShopName: "Funke Akande Provisions",
  newOwnedShopName: "Kemi Lawal Supermarket",
  /** B8c: the first Omole outlet, owned by omoleOwner (Omole has no stockist, so its trade orders pay by bank transfer first). */
  omoleOwnedShopId: sid("shop:8"),
  omoleOwnedShopName: "Bisi Ogunleye Stores",
  /** An ACTIVE Monvelo POS agent recruited by the ASA; the fintech agent is its staff. */
  monveloAgentId: sid("monvelo-agent:ojodu-liquidity"),
  monveloAgentNetworkId: "MP-SEED-OJODU-0001",
  /** redmiTm's posts: a territory in TEAFAIR's Lagos zone and one in SUREACH's. */
  redmiTeafairTerritoryId: sid("territory:redmi-teafair"),
  sureachTenantId: "5eac0000-0000-4000-8000-000000000001", // created by 20261024120000_tenant_categories_nafdac.sql
  sureachZoneId: sid("zone:sureach-lagos"),
  redmiSureachTerritoryId: sid("territory:redmi-sureach"),
  /** Local seed PINs only; each membership has its own (Spec B §9). */
  redmiPins: { teafair: "2580", sureach: "1590" },
  /** B7: the ASA's and the ZSA's PIN in TEAFAIR, so they can order from the catalogue on a device. */
  fieldPin: "2580",
  /** B7: each territory's REGIONAL warehouse, the one place_trade_order fulfils from. */
  ojoduRegionalId: sid("warehouse:ojodu-regional"),
  omoleRegionalId: sid("warehouse:omole-regional"),
} as const;

type SkuSeed = {
  code: string; name: string; brand: string; category: string;
  sale: "FOOD" | "COSMETICS"; retail: number; wholesale: number; carton: number;
};

// Fictional brands: nothing here imitates a real manufacturer.
export const SKUS: SkuSeed[] = [
  { code: "TFS-BLACK-TEA-50", name: "Teafair Select Black Tea - 50 bags", brand: "Teafair Select", category: "Beverages", sale: "FOOD", retail: 1800, wholesale: 1500, carton: 24 },
  { code: "TFS-GREEN-TEA-25", name: "Teafair Select Green Tea - 25 bags", brand: "Teafair Select", category: "Beverages", sale: "FOOD", retail: 1600, wholesale: 1350, carton: 24 },
  { code: "TFS-SUGAR-500G", name: "Teafair Select Granulated Sugar - 500g", brand: "Teafair Select", category: "Sugar and sweeteners", sale: "FOOD", retail: 1200, wholesale: 1000, carton: 20 },
  { code: "TFS-CUBE-SUGAR-500G", name: "Teafair Select Cube Sugar - 500g", brand: "Teafair Select", category: "Sugar and sweeteners", sale: "FOOD", retail: 1400, wholesale: 1150, carton: 20 },
  { code: "GH-RICE-LG-5KG", name: "Gold Harvest Long Grain Rice - 5kg", brand: "Gold Harvest", category: "Grains", sale: "FOOD", retail: 9500, wholesale: 8600, carton: 4 },
  { code: "GH-RICE-PB-10KG", name: "Gold Harvest Parboiled Rice - 10kg", brand: "Gold Harvest", category: "Grains", sale: "FOOD", retail: 18500, wholesale: 17000, carton: 2 },
  { code: "GH-HONEY-BEANS-2KG", name: "Gold Harvest Honey Beans - 2kg", brand: "Gold Harvest", category: "Grains", sale: "FOOD", retail: 5200, wholesale: 4600, carton: 6 },
  { code: "GH-YELLOW-GARRI-2KG", name: "Gold Harvest Yellow Garri - 2kg", brand: "Gold Harvest", category: "Grains", sale: "FOOD", retail: 3000, wholesale: 2600, carton: 6 },
  { code: "GH-WHEAT-MEAL-1KG", name: "Gold Harvest Wheat Meal - 1kg", brand: "Gold Harvest", category: "Grains", sale: "FOOD", retail: 2400, wholesale: 2100, carton: 10 },
  { code: "SB-VEG-OIL-1L", name: "Sunbloom Vegetable Oil - 1L", brand: "Sunbloom", category: "Cooking oil", sale: "FOOD", retail: 3200, wholesale: 2850, carton: 12 },
  { code: "SB-VEG-OIL-3L", name: "Sunbloom Vegetable Oil - 3L", brand: "Sunbloom", category: "Cooking oil", sale: "FOOD", retail: 9000, wholesale: 8100, carton: 6 },
  { code: "SB-PALM-OIL-1L", name: "Sunbloom Palm Oil - 1L", brand: "Sunbloom", category: "Cooking oil", sale: "FOOD", retail: 2800, wholesale: 2450, carton: 12 },
  { code: "MD-MILK-POWDER-400G", name: "Morning Dew Full Cream Milk Powder - 400g", brand: "Morning Dew", category: "Dairy", sale: "FOOD", retail: 4500, wholesale: 4000, carton: 12 },
  { code: "MD-EVAP-MILK-160G", name: "Morning Dew Evaporated Milk - 160g", brand: "Morning Dew", category: "Dairy", sale: "FOOD", retail: 650, wholesale: 560, carton: 48 },
  { code: "MD-COCOA-500G", name: "Morning Dew Cocoa Drink - 500g", brand: "Morning Dew", category: "Beverages", sale: "FOOD", retail: 3800, wholesale: 3350, carton: 12 },
  { code: "CB-CREAM-CRACKERS-12", name: "Crispy Bite Cream Crackers - 12 pack", brand: "Crispy Bite", category: "Snacks", sale: "FOOD", retail: 2200, wholesale: 1900, carton: 10 },
  { code: "CB-NOODLES-CHICKEN-70G", name: "Crispy Bite Instant Noodles Chicken - 70g", brand: "Crispy Bite", category: "Noodles and pasta", sale: "FOOD", retail: 300, wholesale: 250, carton: 40 },
  { code: "CB-DIGESTIVE-250G", name: "Crispy Bite Digestive Biscuits - 250g", brand: "Crispy Bite", category: "Snacks", sale: "FOOD", retail: 1100, wholesale: 950, carton: 24 },
  { code: "LF-TABLE-WATER-75CL-12", name: "Lagoon Fresh Table Water - 75cl x 12", brand: "Lagoon Fresh", category: "Beverages", sale: "FOOD", retail: 2400, wholesale: 2000, carton: 1 },
  { code: "BW-BAR-SOAP-200G", name: "Bright Wash Bar Soap - 200g", brand: "Bright Wash", category: "Personal care", sale: "COSMETICS", retail: 700, wholesale: 600, carton: 36 },
];

const OTHER_SKUS: SkuSeed[] = [
  { code: "LFD-SPAGHETTI-500G", name: "Lagos FMCG Spaghetti - 500g", brand: "Eko Pantry", category: "Noodles and pasta", sale: "FOOD", retail: 1300, wholesale: 1100, carton: 20 },
  { code: "LFD-TOMATO-PASTE-70G", name: "Lagos FMCG Tomato Paste - 70g", brand: "Eko Pantry", category: "Condiments", sale: "FOOD", retail: 350, wholesale: 290, carton: 50 },
];

// ── safety and env ──────────────────────────────────────────────────────
const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost"]);

export function requireLocalEnv(): { apiUrl: string; secretKey: string; dbUrl: string } {
  const apiUrl = process.env.API_URL ?? "http://127.0.0.1:54321";
  const dbUrl = process.env.DB_URL ?? "";
  // Ruling 46: prefer the sb_secret_ key, fall back to the legacy one
  const secretKey = process.env.SECRET_KEY || process.env.SERVICE_ROLE_KEY || "";
  if (!dbUrl) {
    throw new Error("no DB_URL: run `supabase status -o env > supabase/.env.test.local`");
  }
  for (const u of [apiUrl, dbUrl]) {
    if (!LOCAL_HOSTS.has(new URL(u).hostname)) {
      throw new Error("refusing to seed: the API and DB URLs must point at the local stack");
    }
  }
  if (!secretKey) {
    throw new Error("no local secret key: run `supabase status -o env > supabase/.env.test.local`");
  }
  return { apiUrl, secretKey, dbUrl };
}

export function openDb(dbUrl = requireLocalEnv().dbUrl) {
  return postgres(dbUrl, { max: 1, onnotice: () => {} });
}
type Sql = ReturnType<typeof openDb>;

const last4 = (phone: string) => `…${phone.slice(-4)}`;

// ── auth users ──────────────────────────────────────────────────────────
async function ensureUser(
  admin: ReturnType<typeof createClient>["auth"]["admin"],
  u: { email: string; phone: string; name: string },
): Promise<string> {
  const attrs = {
    email: u.email,
    phone: u.phone,
    password: PASSWORD,
    email_confirm: true,
    phone_confirm: true,
    // handle_new_user() requires a phone and reads full_name from metadata
    user_metadata: { full_name: u.name, phone: u.phone },
  };
  const created = await admin.createUser(attrs);
  if (!created.error) return created.data.user!.id;

  // already there: find it and reset the password, so the personas always sign in
  for (let page = 1; page < 50; page++) {
    const { data, error } = await admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(`listing users failed: ${error.message}`);
    const hit = data.users.find((x) => x.email === u.email);
    if (hit) {
      const upd = await admin.updateUserById(hit.id, { password: PASSWORD, email_confirm: true });
      if (upd.error) throw new Error(`updating ${u.email} failed: ${upd.error.message}`);
      return hit.id;
    }
    if (data.users.length < 200) break;
  }
  throw new Error(`creating ${u.email} failed: ${created.error.message}`);
}

// ── fixture orders (also used by the API tests) ─────────────────────────
export type PaidOrderInput = {
  orderId: string;
  territoryId: string;
  warehouseId: string;
  teafairAgentId: string;
  items: { sku: string; qty: number }[];
  contact?: { name: string; phone: string; address: string };
};

/**
 * A PAID web order routed to a territory and depot, with its stock reserved by
 * the real FEFO writer (stock_reserve_order). It stands in for checkout plus a
 * verified Paystack charge, which the local stack cannot complete on its own.
 * Idempotent on orderId.
 */
export async function createPaidWebOrder(sql: Sql, o: PaidOrderInput): Promise<{ id: string; publicReference: string }> {
  return await sql.begin(async (tx) => {
    const existing = await tx<{ public_reference: string }[]>`
      select public_reference from public.orders where id = ${o.orderId}`;
    if (existing.length) return { id: o.orderId, publicReference: existing[0].public_reference };

    const prices = await tx<{ sku_code: string; unit_price: string }[]>`
      select sku_code, unit_price from public.central_products
       where tenant_id = ${SEED.teafairTenantId} and sku_code in ${tx(o.items.map((i) => i.sku))}`;
    const price = new Map(prices.map((p) => [p.sku_code, Number(p.unit_price)]));
    const total = o.items.reduce((s, i) => s + (price.get(i.sku) ?? NaN) * i.qty, 0);
    if (!Number.isFinite(total)) throw new Error("an order line names an unknown SKU");

    const [row] = await tx<{ public_reference: string }[]>`
      insert into public.orders (id, tenant_id, channel, teafair_agent_id, total_amount, status, payment_route,
                                 public_reference, delivery_lga_id, territory_id, fulfilment_warehouse_id,
                                 policy_version_tag, policy_accepted_at)
      values (${o.orderId}, ${SEED.teafairTenantId}, 'ONLINE', ${o.teafairAgentId}, ${total}, 'PAID', 'PAYSTACK_WEB',
              public.new_crockford_reference('TF'),
              (select l.id from public.ng_lgas l where l.state_code = 'LA' and l.name = 'Ikeja'),
              ${o.territoryId}, ${o.warehouseId},
              (select version_tag from public.refund_policies where is_active order by version_tag desc limit 1),
              now())
      returning public_reference`;

    for (const i of o.items) {
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
               values (${SEED.teafairTenantId}, ${o.orderId}, ${i.sku}, ${i.qty}, ${price.get(i.sku)!})`;
    }
    if (o.contact) {
      await tx`insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone, delivery_address)
               values (${o.orderId}, ${SEED.teafairTenantId}, ${o.territoryId}, ${o.contact.name}, ${o.contact.phone},
                       ${o.contact.address})`;
    }
    // a paid order's reservation does not expire (the sweep only cancels PENDING orders)
    await tx`select public.stock_reserve_order(o, null) from public.orders o where o.id = ${o.orderId}`;
    return { id: o.orderId, publicReference: row.public_reference };
  });
}

// ── the seed ────────────────────────────────────────────────────────────
async function main() {
  const env = requireLocalEnv();
  const gatewaySecret = loadGatewaySecret();
  faker.seed(20261123);

  const supabase = createClient(env.apiUrl, env.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const sql = openDb(env.dbUrl);
  const T = SEED.teafairTenantId;

  try {
    const ids = {
      manager: await ensureUser(supabase.auth.admin, SEED.users.manager),
      rep1: await ensureUser(supabase.auth.admin, SEED.users.rep1),
      rep2: await ensureUser(supabase.auth.admin, SEED.users.rep2),
      asa: await ensureUser(supabase.auth.admin, SEED.users.asa),
      monveloOps: await ensureUser(supabase.auth.admin, SEED.users.monveloOps),
      platformAdmin: await ensureUser(supabase.auth.admin, SEED.users.platformAdmin),
      zsa: await ensureUser(supabase.auth.admin, SEED.users.zsa),
      shopOwner: await ensureUser(supabase.auth.admin, SEED.users.shopOwner),
      newShopOwner: await ensureUser(supabase.auth.admin, SEED.users.newShopOwner),
      fintechAgent: await ensureUser(supabase.auth.admin, SEED.users.fintechAgent),
      lagosTm: await ensureUser(supabase.auth.admin, SEED.users.lagosTm),
      lagosAsa: await ensureUser(supabase.auth.admin, SEED.users.lagosAsa),
      redmiTm: await ensureUser(supabase.auth.admin, SEED.users.redmiTm),
      dsm: await ensureUser(supabase.auth.admin, SEED.users.dsm),
      dsa: await ensureUser(supabase.auth.admin, SEED.users.dsa),
      stockist: await ensureUser(supabase.auth.admin, SEED.users.stockist),
      warehouse: await ensureUser(supabase.auth.admin, SEED.users.warehouse),
      finance: await ensureUser(supabase.auth.admin, SEED.users.finance),
      omoleOwner: await ensureUser(supabase.auth.admin, SEED.users.omoleOwner),
      tenantAdmin: await ensureUser(supabase.auth.admin, SEED.users.tenantAdmin),
      reseller: await ensureUser(supabase.auth.admin, SEED.users.reseller),
      invitee: await ensureUser(supabase.auth.admin, SEED.users.invitee),
    };
    for (const [k, u] of Object.entries(SEED.users)) console.log(`user ${k}: ${u.email} (phone ${last4(u.phone)})`);

    await sql.begin(async (tx) => {
      // memberships first: the zone and territory manager triggers need ACTIVE ZSM/TM rows
      const tuManager = sid("tu:manager");
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, is_primary, status)
        values (${tuManager}, ${T}, ${ids.manager}, 'ZSM', true, 'ACTIVE')
        on conflict (tenant_id, profile_id) do update set role = 'ZSM', status = 'ACTIVE', is_primary = true,
                                                         zone_id = null, territory_id = null, reports_to_id = null`;

      await tx`
        insert into public.zones (id, tenant_id, zone_name, zsm_id, state_code)
        values (${SEED.zoneId}, ${T}, 'Lagos Mainland North', ${ids.manager}, 'LA')
        on conflict (id) do update set zsm_id = excluded.zsm_id`;

      for (const [id, name] of [[SEED.ojoduTerritoryId, "Ojodu-Berger"], [SEED.omoleTerritoryId, "Omole-Agidingbi"]]) {
        await tx`insert into public.territories (id, tenant_id, zone_id, territory_name)
                 values (${id}, ${T}, ${SEED.zoneId}, ${name}) on conflict (id) do nothing`;
      }

      const managerTu = (await tx<{ id: string }[]>`
        select id from public.tenant_users where tenant_id = ${T} and profile_id = ${ids.manager}`)[0].id;
      for (const [rep, territory] of [[ids.rep1, SEED.ojoduTerritoryId], [ids.rep2, SEED.omoleTerritoryId]]) {
        await tx`
          insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, is_primary, status)
          values (${sid(`tu:${rep}`)}, ${T}, ${rep}, 'TM', ${territory}, ${managerTu}, true, 'ACTIVE')
          on conflict (tenant_id, profile_id) do update set role = 'TM', territory_id = excluded.territory_id,
                                                           reports_to_id = excluded.reports_to_id, status = 'ACTIVE'`;
        await tx`update public.territories set tm_id = ${rep} where id = ${territory}`;
      }

      // depots: B8b, the STOCKIST runs Ojodu's (so the zone's ZSM, not rep1, dispatches its
      // web orders); Omole's TM still manages Omole's, which lets them dispatch from it
      const depots = [
        { id: SEED.ojoduDepotId, name: "Ojodu Stockist Depot", territory: SEED.ojoduTerritoryId, manager: ids.stockist, ...SEED.ojoduGps },
        { id: SEED.omoleDepotId, name: "Omole Stockist Depot", territory: SEED.omoleTerritoryId, manager: ids.rep2, lat: 6.6352, lng: 3.3561 },
      ];
      for (const d of depots) {
        await tx`
          insert into public.warehouses (id, tenant_id, name, kind, territory_id, location, manager_id)
          values (${d.id}, ${T}, ${d.name}, 'STOCKIST', ${d.territory},
                  extensions.st_setsrid(extensions.st_makepoint(${d.lng}, ${d.lat}), 4326), ${d.manager})
          on conflict (id) do update set manager_id = excluded.manager_id, territory_id = excluded.territory_id`;
      }

      // catalogue: NAFDAC numbers are marked SEED so they never pass for real ones
      for (const [n, s] of SKUS.entries()) {
        await tx`
          insert into public.central_products (tenant_id, sku_code, product_name, brand, category, sale_category,
                                               nafdac_number, unit_price, wholesale_price, carton_units, is_active)
          values (${T}, ${s.code}, ${s.name}, ${s.brand}, ${s.category}, ${s.sale},
                  ${`SEED-A${(n % 9) + 1}-${String(5000 + n)}`}, ${s.retail}, ${s.wholesale}, ${s.carton}, true)
          on conflict (tenant_id, sku_code) do update
            set product_name = excluded.product_name, unit_price = excluded.unit_price,
                wholesale_price = excluded.wholesale_price, is_active = true`;
        for (const d of depots) {
          await tx`
            insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at)
            values (${sid(`batch:${d.id}:${s.code}`)}, ${T}, ${d.id}, ${s.code}, ${`SEED-${s.code}-B1`},
                    ${faker.number.int({ min: 200, max: 500 })},
                    now() + make_interval(days => ${faker.number.int({ min: 180, max: 540 })}))
            on conflict (warehouse_id, sku_code, batch_number) do nothing`;
        }
      }

      // B7: a REGIONAL warehouse per territory (trade orders fulfil from it), stocked
      // with every active product. PureRigin 100ml sits under one carton, so the
      // catalogue shows "low"; PureRigin is the migration's own rows (20261024120000).
      for (const r of [
        { id: SEED.ojoduRegionalId, name: "Ojodu Regional Warehouse", territory: SEED.ojoduTerritoryId, ...SEED.ojoduGps },
        { id: SEED.omoleRegionalId, name: "Omole Regional Warehouse", territory: SEED.omoleTerritoryId, lat: 6.6352, lng: 3.3561 },
      ]) {
        await tx`
          insert into public.warehouses (id, tenant_id, name, kind, territory_id, location)
          values (${r.id}, ${T}, ${r.name}, 'REGIONAL', ${r.territory},
                  extensions.st_setsrid(extensions.st_makepoint(${r.lng}, ${r.lat}), 4326))
          on conflict (id) do update set territory_id = excluded.territory_id`;
        const products = await tx<{ sku_code: string }[]>`
          select sku_code from public.central_products where tenant_id = ${T} and is_active order by sku_code`;
        for (const p of products) {
          const qty = p.sku_code === "PURERIGIN-COCONUT-OIL-100ML" ? 18 : p.sku_code === "PURERIGIN-COCONUT-OIL-200ML" ? 240 : 120;
          await tx`
            insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at)
            values (${sid(`batch:${r.id}:${p.sku_code}`)}, ${T}, ${r.id}, ${p.sku_code}, ${`SEED-${p.sku_code}-R1`},
                    ${qty}, now() + interval '365 days')
            on conflict (warehouse_id, sku_code, batch_number) do nothing`;
        }
      }

      // 15 outlets in the Ojodu/Ikeja box; the first 8 are Ojodu's, the rest Omole's
      const kinds = ["Provisions", "Supermarket", "Stores", "Mini Mart", "Wholesale Depot"];
      const density = ["HIGH_DENSITY", "MARKET_SQUARE", "SUBURBAN", "HIGH_DENSITY", "EVENT_CENTER"] as const;
      for (let i = 0; i < 15; i++) {
        const id = sid(`shop:${i}`);
        const territory = i < 8 ? SEED.ojoduTerritoryId : SEED.omoleTerritoryId;
        const lat = faker.location.latitude({ min: 6.615, max: 6.645, precision: 6 });
        const lng = faker.location.longitude({ min: 3.345, max: 3.375, precision: 6 });
        await tx`
          insert into public.retail_shops (id, shop_name, contact_phone, density_category, location, address_text)
          values (${id}, ${`${faker.person.lastName()} ${kinds[i % kinds.length]}`},
                  ${`+23480${faker.string.numeric(8)}`}, ${density[i % density.length]},
                  extensions.st_setsrid(extensions.st_makepoint(${lng}, ${lat}), 4326),
                  ${`${faker.number.int({ min: 1, max: 120 })} ${faker.location.street()}, ${i < 8 ? "Ojodu" : "Omole"}, Lagos`})
          on conflict (id) do nothing`;
        await tx`
          insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
          values (${T}, ${id}, ${territory}, ${ids.manager})
          on conflict (tenant_id, retail_shop_id) do update set territory_id = excluded.territory_id`;
      }

      // Monvelo (A6): TEAFAIR opts in; an ASA works the Ojodu Central area under rep1 (the TM);
      // a MONVELO_OPERATOR is platform staff with no tenant. LAGOSFMCG stays opted out.
      await tx`insert into public.monvelo_tenant_settings (tenant_id, enabled) values (${T}, true)
               on conflict (tenant_id) do update set enabled = true`;
      await tx`insert into public.areas (id, tenant_id, territory_id, area_name)
               values (${SEED.ojoduAreaId}, ${T}, ${SEED.ojoduTerritoryId}, 'Ojodu Central')
               on conflict (id) do nothing`;
      const rep1Tu = (await tx<{ id: string }[]>`
        select id from public.tenant_users where tenant_id = ${T} and profile_id = ${ids.rep1}`)[0].id;
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, area_id, reports_to_id, is_primary, status)
        values (${sid("tu:asa")}, ${T}, ${ids.asa}, 'ASA', ${SEED.ojoduTerritoryId}, ${SEED.ojoduAreaId}, ${rep1Tu}, true, 'ACTIVE')
        on conflict (tenant_id, profile_id) do update set role = 'ASA', territory_id = excluded.territory_id,
                                                         area_id = excluded.area_id, reports_to_id = excluded.reports_to_id,
                                                         status = 'ACTIVE'`;
      await tx`update public.areas set asa_id = ${ids.asa} where id = ${SEED.ojoduAreaId}`;

      // B8a: the direct and affinity channel in Ojodu-Berger: a DSM under rep1
      // (the TM) and a DSA under the DSM, each with PIN 2580
      for (const m of [
        { id: sid("tu:dsm"), profile: ids.dsm, role: "DSM", reportsTo: rep1Tu },
        { id: sid("tu:dsa"), profile: ids.dsa, role: "DSA", reportsTo: sid("tu:dsm") },
      ]) {
        await tx`
          insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, is_primary, status, pin_hash)
          values (${m.id}, ${T}, ${m.profile}, ${m.role}, ${SEED.ojoduTerritoryId}, ${m.reportsTo}, true, 'ACTIVE',
                  extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
          on conflict (tenant_id, profile_id) do update
            set role = excluded.role, territory_id = excluded.territory_id, reports_to_id = excluded.reports_to_id,
                is_primary = true, status = 'ACTIVE', pin_hash = excluded.pin_hash,
                pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
      }
      // B8b: the STOCKIST of the Ojodu Stockist Depot (password, PIN 2580). Ojodu's cash and
      // transfer trade orders route there (territories.trade_warehouse_id; on the remote the
      // CSM sets both with set_warehouse_stockist and set_trade_stockist, citing a decision)
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, is_primary, status, pin_hash)
        values (${sid("tu:stockist")}, ${T}, ${ids.stockist}, 'STOCKIST', ${SEED.ojoduTerritoryId}, true, 'ACTIVE',
                extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
        on conflict (tenant_id, profile_id) do update
          set role = 'STOCKIST', territory_id = excluded.territory_id, zone_id = null, area_id = null,
              reports_to_id = null, is_primary = true, status = 'ACTIVE', pin_hash = excluded.pin_hash,
              pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
      await tx`update public.warehouses set manager_id = ${ids.stockist} where id = ${SEED.ojoduDepotId}`;
      await tx`update public.territories set trade_warehouse_id = ${SEED.ojoduDepotId} where id = ${SEED.ojoduTerritoryId}`;
      // the depot stocks PureRigin too (the trade catalogue's brand): 200ml plenty, 100ml under a carton
      for (const [sku, qty] of [["PURERIGIN-COCONUT-OIL-200ML", 120], ["PURERIGIN-COCONUT-OIL-100ML", 18]] as const) {
        await tx`
          insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at)
          values (${sid(`batch:${SEED.ojoduDepotId}:${sku}`)}, ${T}, ${SEED.ojoduDepotId}, ${sku}, ${`SEED-${sku}-S1`},
                  ${qty}, now() + interval '365 days')
          on conflict (warehouse_id, sku_code, batch_number) do nothing`;
      }

      await tx`update public.profiles set platform_role = 'MONVELO_OPERATOR' where id = ${ids.monveloOps}`;
      await tx`update public.profiles set platform_role = 'PLATFORM_SUPER_ADMIN' where id = ${ids.platformAdmin}`;

      // the ZSA works the zone and reports to its ZSM (tenant_users_zsa_anchor)
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, zone_id, reports_to_id, is_primary, status)
        values (${sid("tu:zsa")}, ${T}, ${ids.zsa}, 'ZSA', ${SEED.zoneId}, ${managerTu}, true, 'ACTIVE')
        on conflict (tenant_id, profile_id) do update set role = 'ZSA', zone_id = excluded.zone_id, territory_id = null,
                                                         area_id = null, reports_to_id = excluded.reports_to_id,
                                                         status = 'ACTIVE'`;

      // B7: trade orders and Monvelo requests are new app work (A6 §18.4), so Lagos is
      // switched on for the platform and TEAFAIR opts in, citing a seed DISTRIBUTION
      // decision on a seed contact report (local only; the remote does this through
      // set_state_operational and set_tenant_operational_state).
      await tx`
        insert into public.contact_reports (id, tenant_id, reference, met_at, channel, attendees, summary, filed_by)
        values (${sid("contact-report:lagos")}, ${T}, 'CR-SEEDLAGS', now() - interval '1 day', 'MEETING',
                '["seed"]'::jsonb, 'Seed: TEAFAIR distributes in Lagos.', ${ids.manager})
        on conflict (id) do nothing`;
      await tx`
        insert into public.contact_report_decisions (id, tenant_id, report_id, seq, subject, decision_text)
        values (${sid("decision:lagos")}, ${T}, ${sid("contact-report:lagos")}, 1, 'DISTRIBUTION',
                'Seed: TEAFAIR trades in the app in Lagos.')
        on conflict (id) do nothing`;
      await tx`
        insert into public.operational_states (state_code, app_enabled) values ('LA', true)
        on conflict (state_code) do update set app_enabled = true`;
      await tx`
        insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, decision_id)
        values (${T}, 'LA', true, ${sid("decision:lagos")})
        on conflict (tenant_id, state_code) do update set app_enabled = true`;

      // B7: the ASA and the ZSA order from the catalogue on a device; each gets a TEAFAIR PIN
      await tx`
        update public.tenant_users
           set pin_hash = extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)),
               pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null
         where id in (${sid("tu:asa")}, ${sid("tu:zsa")})`;

      // the shop owner owns the first Ojodu outlet (the owner reads it under retail_shops_select_network)
      await tx`update public.retail_shops set owner_id = ${ids.shopOwner}, shop_name = ${SEED.ownedShopName} where id = ${SEED.ownedShopId}`;
      // ...and is an ACTIVE RETAIL_SHOP_OWNER of TEAFAIR (primary, PIN 2580), so the
      // universal email sign-in lands on Restock: the buyer reads (B4d) and the
      // catalogue (B7) assert that role live, and the owner's Monvelo RPCs
      // (withdraw consent, reject a repayment) need it too. No territory: the
      // catalogue takes the territory from the owned outlet's coverage.
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, is_primary, status, pin_hash)
        values (${sid("tu:shop-owner")}, ${T}, ${ids.shopOwner}, 'RETAIL_SHOP_OWNER', true, 'ACTIVE',
                extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
        on conflict (tenant_id, profile_id) do update
          set role = 'RETAIL_SHOP_OWNER', status = 'ACTIVE', is_primary = true,
              pin_hash = excluded.pin_hash, pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;

      // 2026-12-09: a second owner whose Ojodu outlet is not enrolled, so the
      // Monvelo consent step at checkout can be seen and tested on a device
      await tx`update public.retail_shops set owner_id = ${ids.newShopOwner}, shop_name = ${SEED.newOwnedShopName} where id = ${SEED.newOwnedShopId}`;
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, is_primary, status, pin_hash)
        values (${sid("tu:new-shop-owner")}, ${T}, ${ids.newShopOwner}, 'RETAIL_SHOP_OWNER', true, 'ACTIVE',
                extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
        on conflict (tenant_id, profile_id) do update
          set role = 'RETAIL_SHOP_OWNER', status = 'ACTIVE', is_primary = true,
              pin_hash = excluded.pin_hash, pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
      await tx`delete from public.monvelo_shop_enrolments where tenant_id = ${T} and shop_id = ${SEED.newOwnedShopId}`;

      // B7: that outlet is ready for Monvelo at checkout (local only). The owner
      // consented (a consumed challenge; the seed draws no code), every day is a
      // supply day in Ojodu Central, Purerigin has approved terms citing a seed
      // BRAND_TERMS decision, and TEAFAIR opens each brand at ₦200,000 (on the
      // remote these come from start_monvelo_consent, set_monvelo_supply_day,
      // approve_monvelo_brand_terms and set_monvelo_tenant_settings).
      await tx`update public.monvelo_tenant_settings set opening_limit = 200000 where tenant_id = ${T}`;
      await tx`
        insert into public.monvelo_consent_challenges (id, tenant_id, shop_id, area_id, code_hash, expires_at, consumed_at, issued_by)
        values (${sid("consent:owned-shop")}, ${T}, ${SEED.ownedShopId}, ${SEED.ojoduAreaId}, 'seed-no-code',
                now() - interval '1 day', now() - interval '1 day', ${ids.asa})
        on conflict (id) do nothing`;
      await tx`
        insert into public.monvelo_shop_enrolments (tenant_id, shop_id, area_id, recruited_by, consent_at, consent_version, consent_challenge_id)
        values (${T}, ${SEED.ownedShopId}, ${SEED.ojoduAreaId}, ${ids.asa}, now() - interval '1 day', 'MV-SHARE-2026-10',
                ${sid("consent:owned-shop")})
        on conflict do nothing`;
      for (let day = 1; day <= 7; day++) {
        await tx`
          insert into public.monvelo_supply_days (tenant_id, area_id, day_of_week, set_by)
          values (${T}, ${SEED.ojoduAreaId}, ${day}, ${ids.asa})
          on conflict do nothing`;
      }
      await tx`
        insert into public.contact_report_decisions (id, tenant_id, report_id, seq, subject, decision_text)
        values (${sid("decision:purerigin-terms")}, ${T}, ${sid("contact-report:lagos")}, 2, 'BRAND_TERMS',
                'Seed: Purerigin is financed through Monvelo at a 3% rebate, 30 days interest-free.')
        on conflict (id) do nothing`;
      await tx`
        insert into public.monvelo_brand_terms (id, tenant_id, brand, rebate_bps, valid_from, status,
                                                proposed_by, approved_by, approved_at, approval_decision_id)
        values (${sid("terms:purerigin")}, ${T}, 'Purerigin', 300, current_date - 1, 'APPROVED',
                ${ids.manager}, ${ids.manager}, now(), ${sid("decision:purerigin-terms")})
        on conflict (id) do nothing`;

      // an ACTIVE POS agent the ASA recruited and the operator approved (stands in for
      // monvelo-agent-register + approve_monvelo_agent), with the fintech agent as its staff.
      // The account number is a fixture: it never leaves the local stack.
      await tx`
        insert into public.monvelo_agents (id, business_name, pos_network, network_agent_id, contact_phone, location,
                                           address_text, settlement_account_number, settlement_account_last4,
                                           settlement_bank_code, settlement_account_name, network_kyc_reference,
                                           recruited_by, status, approved_by, approved_at)
        values (${SEED.monveloAgentId}, 'Ojodu Liquidity Point (seed)', 'MONIEPOINT', ${SEED.monveloAgentNetworkId},
                '+2348000000908',
                extensions.st_setsrid(extensions.st_makepoint(${SEED.ojoduGps.lng}, ${SEED.ojoduGps.lat}), 4326)::extensions.geography,
                '2 Ojodu-Berger Road, Ojodu, Lagos', '9000000001', '0001', '058', 'OJODU LIQUIDITY POINT',
                'SEED-KYC-0001', ${ids.asa}, 'ACTIVE', ${ids.monveloOps}, now())
        on conflict (id) do update set status = 'ACTIVE', recruited_by = excluded.recruited_by,
                                       approved_by = excluded.approved_by`;
      await tx`
        insert into public.monvelo_agent_members (agent_id, profile_id, status)
        values (${SEED.monveloAgentId}, ${ids.fintechAgent}, 'ACTIVE')
        on conflict (agent_id, profile_id) do update set status = 'ACTIVE'`;

      // a second tenant with no members: nothing of it may reach a TEAFAIR rep
      const O = SEED.otherTenantId;
      await tx`insert into public.tenants (id, name, code) values (${O}, 'Lagos FMCG Distribution (seed)', 'LAGOSFMCG')
               on conflict (id) do nothing`;
      await tx`insert into public.tenant_settings (tenant_id) values (${O}) on conflict (tenant_id) do nothing`;
      await tx`insert into public.zones (id, tenant_id, zone_name, state_code)
               values (${SEED.otherZoneId}, ${O}, 'Ikeja', 'LA') on conflict (id) do nothing`;
      await tx`insert into public.territories (id, tenant_id, zone_id, territory_name)
               values (${SEED.otherTerritoryId}, ${O}, ${SEED.otherZoneId}, 'Ikeja Central') on conflict (id) do nothing`;
      await tx`insert into public.warehouses (id, tenant_id, name, kind, territory_id)
               values (${SEED.otherDepotId}, ${O}, 'Ikeja Central Depot', 'STOCKIST', ${SEED.otherTerritoryId})
               on conflict (id) do nothing`;
      for (const [n, s] of OTHER_SKUS.entries()) {
        await tx`
          insert into public.central_products (tenant_id, sku_code, product_name, brand, category, sale_category,
                                               nafdac_number, unit_price, wholesale_price, carton_units, is_active)
          values (${O}, ${s.code}, ${s.name}, ${s.brand}, ${s.category}, ${s.sale}, ${`SEED-B1-${6000 + n}`},
                  ${s.retail}, ${s.wholesale}, ${s.carton}, true)
          on conflict (tenant_id, sku_code) do nothing`;
        await tx`
          insert into public.inventory_batches (id, tenant_id, warehouse_id, sku_code, batch_number, quantity)
          values (${sid(`batch:${SEED.otherDepotId}:${s.code}`)}, ${O}, ${SEED.otherDepotId}, ${s.code},
                  ${`SEED-${s.code}-B1`}, 300)
          on conflict (warehouse_id, sku_code, batch_number) do nothing`;
      }

      // LAGOSFMCG members for cross-tenant tests: a TM and an ASA under them. LAGOSFMCG has no
      // monvelo_tenant_settings row, so it is not opted in and its ASA is refused by Monvelo.
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, is_primary, status)
        values (${sid("tu:lagos-tm")}, ${O}, ${ids.lagosTm}, 'TM', ${SEED.otherTerritoryId}, true, 'ACTIVE')
        on conflict (tenant_id, profile_id) do update set role = 'TM', territory_id = excluded.territory_id, status = 'ACTIVE'`;
      const lagosTmTu = (await tx<{ id: string }[]>`
        select id from public.tenant_users where tenant_id = ${O} and profile_id = ${ids.lagosTm}`)[0].id;
      await tx`insert into public.areas (id, tenant_id, territory_id, area_name)
               values (${SEED.otherAreaId}, ${O}, ${SEED.otherTerritoryId}, 'Allen') on conflict (id) do nothing`;
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, area_id, reports_to_id, is_primary, status)
        values (${sid("tu:lagos-asa")}, ${O}, ${ids.lagosAsa}, 'ASA', ${SEED.otherTerritoryId}, ${SEED.otherAreaId},
                ${lagosTmTu}, true, 'ACTIVE')
        on conflict (tenant_id, profile_id) do update set role = 'ASA', territory_id = excluded.territory_id,
                                                         area_id = excluded.area_id, reports_to_id = excluded.reports_to_id,
                                                         status = 'ACTIVE'`;

      // redmiTm: a TM in TEAFAIR (primary) and SUREACH, each membership with its own PIN.
      // SUREACH's zone is upserted on its state, so a hand-made Lagos zone is reused.
      const S = SEED.sureachTenantId;
      await tx`insert into public.territories (id, tenant_id, zone_id, territory_name)
               values (${SEED.redmiTeafairTerritoryId}, ${T}, ${SEED.zoneId}, 'Redmi territory') on conflict (id) do nothing`;
      const [sureachZone] = await tx<{ id: string }[]>`
        insert into public.zones (id, tenant_id, zone_name, state_code)
        values (${SEED.sureachZoneId}, ${S}, 'Lagos', 'LA')
        on conflict (tenant_id, state_code) do update set zone_name = public.zones.zone_name
        returning id`;
      await tx`insert into public.territories (id, tenant_id, zone_id, territory_name)
               values (${SEED.redmiSureachTerritoryId}, ${S}, ${sureachZone.id}, 'Redmi territory') on conflict (id) do nothing`;
      // a hand-made primary elsewhere would break the one-primary rule once TEAFAIR is primary
      await tx`update public.tenant_users set is_primary = false where profile_id = ${ids.redmiTm} and tenant_id <> ${T}`;
      for (const m of [
        { tenant: T, territory: SEED.redmiTeafairTerritoryId, reportsTo: managerTu, primary: true, pin: SEED.redmiPins.teafair },
        { tenant: S, territory: SEED.redmiSureachTerritoryId, reportsTo: null, primary: false, pin: SEED.redmiPins.sureach },
      ]) {
        await tx`
          insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, is_primary, status,
                                           pin_hash)
          values (${sid(`tu:redmi-tm:${m.tenant}`)}, ${m.tenant}, ${ids.redmiTm}, 'TM', ${m.territory}, ${m.reportsTo},
                  ${m.primary}, 'ACTIVE', extensions.crypt(${m.pin}, extensions.gen_salt('bf', 10)))
          on conflict (tenant_id, profile_id) do update
            set role = 'TM', territory_id = excluded.territory_id, reports_to_id = excluded.reports_to_id,
                zone_id = null, area_id = null, is_primary = excluded.is_primary, status = 'ACTIVE',
                pin_hash = excluded.pin_hash, pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
        await tx`update public.territories set tm_id = ${ids.redmiTm} where id = ${m.territory}`;
      }

      // B8c: the logistics manager (every Central/Regional warehouse, reporting to
      // the ZSM) and the finance officer, each tenant-wide with PIN 2580
      for (const m of [
        { id: sid("tu:warehouse"), profile: ids.warehouse, role: "LOGISTICS_MANAGER", reportsTo: managerTu },
        { id: sid("tu:finance"), profile: ids.finance, role: "FINANCE_OFFICER", reportsTo: null },
        // B8d: the tenant's read-only admin (Stockists, Transfers, close of business)
        { id: sid("tu:tenant-admin"), profile: ids.tenantAdmin, role: "TENANT_ADMIN", reportsTo: null },
      ]) {
        await tx`
          insert into public.tenant_users (id, tenant_id, profile_id, role, reports_to_id, is_primary, status, pin_hash)
          values (${m.id}, ${T}, ${m.profile}, ${m.role}, ${m.reportsTo}, true, 'ACTIVE',
                  extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
          on conflict (tenant_id, profile_id) do update
            set role = excluded.role, reports_to_id = excluded.reports_to_id, zone_id = null, territory_id = null,
                area_id = null, is_primary = true, status = 'ACTIVE', pin_hash = excluded.pin_hash,
                pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
      }
      // the Omole outlet's owner (a verified email, so the delivery code can be sent)
      await tx`update public.retail_shops set owner_id = ${ids.omoleOwner}, shop_name = ${SEED.omoleOwnedShopName} where id = ${SEED.omoleOwnedShopId}`;
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, is_primary, status, pin_hash)
        values (${sid("tu:omole-owner")}, ${T}, ${ids.omoleOwner}, 'RETAIL_SHOP_OWNER', true, 'ACTIVE',
                extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
        on conflict (tenant_id, profile_id) do update
          set role = 'RETAIL_SHOP_OWNER', status = 'ACTIVE', is_primary = true,
              pin_hash = excluded.pin_hash, pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;

      // B8c: two bank transfer orders at the Omole Regional Warehouse, placed by rep2
      // (Omole's TM): one Finance cleared (ready to confirm), one awaiting Finance (the
      // gate). A re-seed first cancels the previous run's demo orders still waiting.
      const staleWh = await tx<{ id: string }[]>`
        select o.id from public.orders o
         where o.tenant_id = ${T} and o.fulfilment_warehouse_id = ${SEED.omoleRegionalId} and o.placed_by = ${ids.rep2}
           and o.status = 'PENDING' and o.settlement_method = 'BANK_TRANSFER'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)`;
      for (const o of staleWh) {
        await tx`update public.orders set status = 'CANCELLED' where id = ${o.id}`;
        await tx`select public.stock_release_order(${T}, ${o.id}, 'CANCELLED')`;
      }
      for (const cleared of [true, false]) {
        const [o] = await tx<{ id: string }[]>`
          insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                     territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
          values (${T}, 'FIELD_SALES', ${SEED.omoleOwnedShopId}, ${ids.rep2}, ${ids.rep2}, ${cleared ? 24000 : 12000}, 'PENDING',
                  ${SEED.omoleTerritoryId}, ${SEED.omoleRegionalId}, 'BANK_TRANSFER', ${ids.rep2})
          returning id`;
        await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
                 values (${T}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${cleared ? 6 : 3}, 4000)`;
        await tx`select public.stock_reserve_order(o, ((now() at time zone 'Africa/Lagos')::date + 2)::timestamp at time zone 'Africa/Lagos')
                   from public.orders o where o.id = ${o.id}`;
        if (cleared) {
          // as approve_trade_order_payment would (a fixture: the seed writes as postgres)
          await tx`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
                   values (${o.id}, ${T}, ${"SEED-GTB-" + o.id.replace(/-/g, "").slice(0, 8).toUpperCase()}, 24000, ${ids.finance})`;
          await tx`select public.stock_hold_order(${T}, ${o.id}, now() + interval '7 days')`;
        }
      }

      // B8d (2026-12-14): the Ojodu depot is a consignment centre under an SLA citing the
      // Lagos DISTRIBUTION decision (on the remote the CSM agrees it with set_stockist_sla):
      // ₦100 a unit handled on each verified delivery, 0.5% shrinkage tolerance
      await tx`
        insert into public.stockist_slas (tenant_id, warehouse_id, stockist_id, starts_on, custody_terms,
                                          shrinkage_tolerance_bps, handling_fee_kind, handling_fee_per_unit,
                                          decision_id, recorded_by)
        select ${T}, ${SEED.ojoduDepotId}, ${ids.stockist}, (now() at time zone 'Africa/Lagos')::date - 7,
               'Seed: the stockist holds Teafair''s consignment stock at the Ojodu depot, counted weekly, and releases only dual-approved orders.',
               50, 'PER_UNIT', 100, ${sid("decision:lagos")}, ${ids.manager}
         where not exists (select 1 from public.stockist_slas s
                            where s.warehouse_id = ${SEED.ojoduDepotId} and s.status = 'ACTIVE')`;

      // B8d: customers pay Teafair directly, so the depot's orders are bank transfers, one in
      // each state of the two gates, placed by the ASA: awaiting Finance; cleared, awaiting the
      // LM's release; cleared and released (Funke's shop: the code can be sent); and the same
      // for an outlet with no owner account (dispatch is refused: no code can be sent). A
      // re-seed first cancels the previous run's demo orders not yet confirmed (B8b's cash
      // orders included), releasing their stock.
      const stale = await tx<{ id: string }[]>`
        select o.id from public.orders o
         where o.tenant_id = ${T} and o.fulfilment_warehouse_id = ${SEED.ojoduDepotId} and o.placed_by = ${ids.asa}
           and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)`;
      for (const o of stale) {
        await tx`update public.orders set status = 'CANCELLED' where id = ${o.id}`;
        await tx`select public.stock_release_order(${T}, ${o.id}, 'CANCELLED')`;
      }
      for (const d of [
        { shop: SEED.ownedShopId, cleared: false, released: false },
        { shop: SEED.ownedShopId, cleared: true, released: false },
        { shop: SEED.ownedShopId, cleared: true, released: true },
        { shop: sid("shop:5"), cleared: true, released: true },
      ]) {
        const [o] = await tx<{ id: string }[]>`
          insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                     territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
          values (${T}, 'FIELD_SALES', ${d.shop}, ${ids.asa}, ${ids.asa}, 24000, 'PENDING', ${SEED.ojoduTerritoryId},
                  ${SEED.ojoduDepotId}, 'BANK_TRANSFER', ${ids.asa})
          returning id`;
        await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
                 values (${T}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 6, 4000)`;
        await tx`select public.stock_reserve_order(o, ((now() at time zone 'Africa/Lagos')::date + 2)::timestamp at time zone 'Africa/Lagos')
                   from public.orders o where o.id = ${o.id}`;
        if (d.cleared) {
          // as approve_trade_order_payment and approve_trade_stock_release would (the seed writes as postgres)
          await tx`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
                   values (${o.id}, ${T}, ${"SEED-GTB-" + o.id.replace(/-/g, "").slice(0, 8).toUpperCase()}, 24000, ${ids.finance})`;
          await tx`select public.stock_hold_order(${T}, ${o.id}, now() + interval '7 days')`;
        }
        if (d.released) {
          await tx`insert into public.trade_stock_releases (order_id, tenant_id, warehouse_id, logistics_approved_by)
                   values (${o.id}, ${T}, ${SEED.ojoduDepotId}, ${ids.warehouse})`;
        }
      }

      // B8d: yesterday the depot lost one bottle (a STOCK adjustment, once per database), so
      // yesterday's close of business shows shrinkage over the 0.5% tolerance for the LM to
      // sign off with a note; today's is provisional
      await tx`
        insert into public.contact_report_decisions (id, tenant_id, report_id, seq, subject, decision_text)
        values (${sid("decision:stock")}, ${T}, ${sid("contact-report:lagos")}, 3, 'STOCK',
                'Seed: stock adjustments at the Ojodu depot are recorded against this decision.')
        on conflict (id) do nothing`;
      const shrink = await tx<{ id: string }[]>`
        insert into public.stock_movements (id, tenant_id, kind, warehouse_id, sku_code, batch_number, quantity, reason,
                                            decision_id, recorded_by, created_at)
        values (${sid("movement:ojodu-shrinkage")}, ${T}, 'ADJUSTMENT', ${SEED.ojoduDepotId}, 'PURERIGIN-COCONUT-OIL-200ML',
                'SEED-PURERIGIN-COCONUT-OIL-200ML-S1', -1, 'Seed: one bottle found broken at the count',
                ${sid("decision:stock")}, ${ids.warehouse},
                (((now() at time zone 'Africa/Lagos')::date - 1) + time '12:00') at time zone 'Africa/Lagos')
        on conflict (id) do nothing
        returning id`;
      if (shrink.length > 0) {
        await tx`update public.inventory_batches set quantity = quantity - 1
                  where id = ${sid(`batch:${SEED.ojoduDepotId}:PURERIGIN-COCONUT-OIL-200ML`)}`;
      }
      for (const back of [1, 0]) {
        await tx`select public.stockist_cob_compute(${T}, ${SEED.ojoduDepotId},
                   (now() at time zone 'Africa/Lagos')::date - ${back}::int, ${ids.warehouse})`;
      }

      // 2026-12-15: the first-time invitee: an INVITED DSA with no password and no PIN
      await tx`update auth.users set encrypted_password = '' where id = ${ids.invitee}`;
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, is_primary, status)
        values (${sid("tu:invitee")}, ${T}, ${ids.invitee}, 'DSA', ${SEED.ojoduTerritoryId}, ${sid("tu:dsm")}, false, 'INVITED')
        on conflict (tenant_id, profile_id) do update
          set role = 'DSA', territory_id = excluded.territory_id, zone_id = null, area_id = null,
              reports_to_id = excluded.reports_to_id, is_primary = false, status = 'INVITED', pin_hash = null,
              pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;

      // B9 (2026-12-14): the premise retailer under the Ojodu DSA (on the remote the DSA
      // registers them with register_premise_retailer and they accept the invitation)
      const resellerTu = sid("tu:reseller");
      await tx`
        insert into public.tenant_users (id, tenant_id, profile_id, role, territory_id, reports_to_id, is_primary, status, pin_hash)
        values (${resellerTu}, ${T}, ${ids.reseller}, 'PREMISE_RETAILER', ${SEED.ojoduTerritoryId}, ${sid("tu:dsa")}, true, 'ACTIVE',
                extensions.crypt(${SEED.fieldPin}, extensions.gen_salt('bf', 10)))
        on conflict (tenant_id, profile_id) do update
          set role = 'PREMISE_RETAILER', territory_id = excluded.territory_id, zone_id = null, area_id = null,
              reports_to_id = excluded.reports_to_id, is_primary = true, status = 'ACTIVE', pin_hash = excluded.pin_hash,
              pin_failed_attempts = 0, pin_locked_until = null, pin_pass_at = null`;
      await tx`
        insert into public.dsa_premise_retailers (id, tenant_id, retailer_member_id, retailer_id, dsa_member_id, dsa_id,
                                                  territory_id, premise_name, premise_kind, address_text, assigned_by)
        values (${sid("premise:reseller")}, ${T}, ${resellerTu}, ${ids.reseller}, ${sid("tu:dsa")}, ${ids.dsa},
                ${SEED.ojoduTerritoryId}, 'Amaka''s Corner Kiosk', 'MARKET', 'Stall 14, Ojodu Berger Market, Lagos', ${ids.dsa})
        on conflict (id) do nothing`;
      // paired with Funke Akande Provisions (shop pickups from Funke's shelf)
      await tx`
        insert into public.retailer_shop_pairings (id, tenant_id, retailer_member_id, retailer_id, retail_shop_id, territory_id, paired_by)
        values (${sid("pairing:reseller-funke")}, ${T}, ${resellerTu}, ${ids.reseller}, ${SEED.ownedShopId},
                ${SEED.ojoduTerritoryId}, ${ids.dsa})
        on conflict (id) do nothing`;
      // a re-seed cancels the previous run's premise orders not yet handed over
      const stalePremise = await tx<{ id: string }[]>`
        select o.id from public.orders o
         where o.tenant_id = ${T} and o.premise_retailer_id = ${ids.reseller} and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)`;
      for (const o of stalePremise) {
        await tx`update public.orders set status = 'CANCELLED' where id = ${o.id}`;
        await tx`select public.stock_release_order(${T}, ${o.id}, 'CANCELLED')`;
      }
      // the retailer books three orders through the real RPC (as the retailer, like PostgREST):
      // a shop pickup Finance cleared (Funke hands it over with the code), a shop pickup
      // awaiting Finance, and a direct dispatch from the depot awaiting Finance
      const premiseOrders: { id: string; mode: string; cleared: boolean }[] = [];
      for (const b of [
        { mode: "SHOP_PICKUP", shop: SEED.ownedShopId, qty: 3, cleared: true },
        { mode: "SHOP_PICKUP", shop: SEED.ownedShopId, qty: 6, cleared: false },
        { mode: "DIRECT_DISPATCH", shop: null, qty: 6, cleared: false },
      ]) {
        await tx`select set_config('role', 'authenticated', true),
                        set_config('request.jwt.claims', ${JSON.stringify({
                          sub: ids.reseller, role: "authenticated", amr: [{ method: "password" }],
                          app_metadata: { active_tenant_id: T },
                        })}, true)`;
        const [r] = await tx<{ id: string }[]>`
          select (public.place_premise_order(${crypto.randomUUID()}::uuid,
                    ${tx.json([{ sku_code: "PURERIGIN-COCONUT-OIL-200ML", qty: b.qty }])},
                    ${b.mode}, ${b.shop}::uuid) ->> 'order_id') as id`;
        await tx`select set_config('role', 'postgres', true), set_config('request.jwt.claims', '', true)`;
        premiseOrders.push({ id: r.id, mode: b.mode, cleared: b.cleared });
        if (b.cleared) {
          // as approve_trade_order_payment would
          await tx`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
                   values (${r.id}, ${T}, ${"SEED-GTB-" + r.id.replace(/-/g, "").slice(0, 8).toUpperCase()}, ${b.qty * 4000}, ${ids.finance})`;
        }
      }

      // mark_order_dispatched checks the gateway proof against Vault; a db reset wipes Vault
      const [v] = await tx<{ id: string }[]>`select id from vault.secrets where name = 'gateway_secret'`;
      if (v) await tx`select vault.update_secret(${v.id}::uuid, ${gatewaySecret})`;
      else await tx`select vault.create_secret(${gatewaySecret}, 'gateway_secret')`;
    });

    // one PAID web order per territory, each with a buyer contact (A2: ZSM and the order's TM only)
    const o1 = await createPaidWebOrder(sql, {
      orderId: SEED.rep1OrderId, territoryId: SEED.ojoduTerritoryId, warehouseId: SEED.ojoduDepotId,
      teafairAgentId: ids.rep1, items: [{ sku: "SB-VEG-OIL-1L", qty: 6 }, { sku: "TFS-SUGAR-500G", qty: 10 }],
      contact: { name: "Kemi Adeyemi", phone: "+2348000000911", address: "14 Ojodu Road, Ojodu, Lagos" },
    });
    const o2 = await createPaidWebOrder(sql, {
      orderId: SEED.rep2OrderId, territoryId: SEED.omoleTerritoryId, warehouseId: SEED.omoleDepotId,
      teafairAgentId: ids.rep2, items: [{ sku: "GH-RICE-LG-5KG", qty: 2 }, { sku: "MD-EVAP-MILK-160G", qty: 24 }],
      contact: { name: "Chinedu Eze", phone: "+2348000000912", address: "3 Omole Phase 1, Lagos" },
    });

    const [c] = await sql<{ shops: number; skus: number; batches: number }[]>`
      select (select count(*)::int from public.tenant_shop_coverage where tenant_id = ${T}) as shops,
             (select count(*)::int from public.central_products where tenant_id = ${T} and sku_code in ${sql(SKUS.map((s) => s.code))}) as skus,
             (select count(*)::int from public.inventory_batches where warehouse_id in ${sql([SEED.ojoduDepotId, SEED.omoleDepotId])}) as batches`;
    console.log(`TEAFAIR: zone Lagos Mainland North, territories Ojodu-Berger and Omole-Agidingbi`);
    console.log(`outlets covered: ${c.shops}, seed SKUs: ${c.skus}, depot batches: ${c.batches}`);
    console.log(`paid orders: ${o1.publicReference} (Ojodu), ${o2.publicReference} (Omole)`);
    console.log("Monvelo: TEAFAIR opted in; ASA, ZSA, operator, shop owner, 1 ACTIVE POS agent with 1 staff member");
    console.log("second tenant LAGOSFMCG: 1 zone, 1 territory, 1 area, 1 depot, 2 SKUs, a TM and an ASA, Monvelo off");
    console.log("device persona redmi-tm@rtm.local: TM in TEAFAIR (primary, PIN 2580) and SUREACH (PIN 1590)");
    console.log(`B8a: staff sign in with the seed password; dsm@rtm.local (Direct Sales Manager, the dashboard) and dsa@rtm.local (Direct Sales Agent, a placeholder home), PIN ${SEED.fieldPin}`);
    console.log(`B8c: warehouse@rtm.local (LOGISTICS_MANAGER, every Central/Regional warehouse) and finance@rtm.local (FINANCE_OFFICER), password, PIN ${SEED.fieldPin}; at the Omole Regional Warehouse one bank transfer order Finance cleared (ready to confirm) and one awaiting Finance, for "${SEED.omoleOwnedShopName}" (owner omole-owner@rtm.local gets the code by email)`);
    console.log(`B8b/B8d: stockist@rtm.local (STOCKIST, password, PIN ${SEED.fieldPin}) runs the Ojodu Stockist Depot under an SLA (₦100 a unit, 0.5% shrinkage); four bank transfer orders there: one awaiting Finance, one awaiting the LM's release, two released (one for "${SEED.ownedShopName}", whose owner gets the code by email; one for an outlet with no owner account)`);
    console.log(`B8d: tenant-admin@rtm.local (TENANT_ADMIN, password, PIN ${SEED.fieldPin}) reads Stockists and COB; yesterday's Ojodu COB shows one bottle of shrinkage for warehouse@rtm.local to sign off`);
    console.log(`B9: reseller@rtm.local (PREMISE_RETAILER, password, PIN ${SEED.fieldPin}) under dsa@rtm.local, paired with "${SEED.ownedShopName}": a shop pickup Finance cleared (Funke hands it over on the Pickups tab; the code goes to the reseller's email), a shop pickup and a direct dispatch awaiting Finance`);
    console.log("first-time invitee invitee@rtm.local: INVITED DSA (Ojodu-Berger, under dsm@rtm.local), no password and no PIN yet: Sign in with password -> Set or reset password -> the emailed code");
    console.log("platform admin platform-admin@rtm.local: PLATFORM_SUPER_ADMIN, no tenant; the platform RPCs need two-factor sign-in (aal2), so enrol an authenticator first");
    console.log(`shop owner shop-owner@rtm.local: RETAIL_SHOP_OWNER in TEAFAIR (PIN ${SEED.fieldPin}), owns "${SEED.ownedShopName}", lands on Restock`);
    console.log(`shop owner new-shop-owner@rtm.local (PIN ${SEED.fieldPin}): owns "${SEED.newOwnedShopName}" (Ojodu), not in Monvelo: the consent step at checkout, once; a re-seed clears the consent`);
    console.log(`catalogue (B7): asa@rtm.local, zsa@rtm.local and shop-owner@rtm.local order from TEAFAIR (PIN ${SEED.fieldPin}); regional warehouses in Ojodu and Omole; the owner's outlet is Monvelo-ready for Purerigin`);
    console.log("vault gateway_secret: set");
  } finally {
    await sql.end();
  }
}

function loadGatewaySecret(): string {
  const parsed: Record<string, string> = {};
  loadEnv({ path: path.join(SUPABASE_DIR, "functions", ".env"), processEnv: parsed, quiet: true });
  const s = parsed.GATEWAY_SECRET ?? process.env.GATEWAY_SECRET ?? "";
  if (!s) throw new Error("GATEWAY_SECRET is missing from supabase/functions/.env (it must equal the Vault gateway_secret)");
  return s;
}

if (typeof require !== "undefined" && require.main === module) {
  main().catch((e) => {
    // message only: a driver error's detail can echo a row
    console.error(`seed failed: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
