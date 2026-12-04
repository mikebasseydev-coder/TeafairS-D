// The local stack for the Playwright app run (Spec B §11). Test process only:
// it reads the stack's keys from `supabase status` and makes its own fixtures
// with the Admin API and SQL. Nothing here reaches src/. No key, code or
// address is printed.
import { execSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

export const TEAFAIR_TENANT_ID = "7eaf0000-0000-4000-8000-000000000001";
export const SUREACH_TENANT_ID = "5eac0000-0000-4000-8000-000000000001";
const FAKE_RESEND = `http://127.0.0.1:${process.env.FAKE_RESEND_PORT ?? 8097}`;

let cached: Record<string, string> | null = null;
function stackEnv(): Record<string, string> {
  if (cached) return cached;
  const out = execSync("supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  cached = Object.fromEntries(
    out
      .split(/\r?\n/)
      .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/))
      .filter((m): m is RegExpMatchArray => !!m)
      .map((m) => [m[1], m[2]]),
  );
  return cached;
}

function admin() {
  const env = stackEnv();
  return createClient(env.API_URL, env.SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
}

function sql() {
  return postgres(stackEnv().DB_URL, { max: 1, onnotice: () => {} });
}

/** A fresh, confirmed account that has never signed in. */
export async function createPerson(label: string): Promise<{ id: string; email: string }> {
  const email = `b2-${label}-${randomUUID().slice(0, 8)}@rtm.local`;
  const { data, error } = await admin().auth.admin.createUser({ email, email_confirm: true });
  if (error || !data.user) throw new Error(`createUser failed: ${error?.message}`);
  return { id: data.user.id, email };
}

/** An INVITED membership: TENANT_ADMIN needs no zone, territory or manager. */
export async function invite(profileId: string, tenantId = TEAFAIR_TENANT_ID): Promise<string> {
  const db = sql();
  try {
    const [row] = await db<{ id: string }[]>`
      insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
      values (${tenantId}, ${profileId}, 'TENANT_ADMIN', false, 'INVITED')
      returning id`;
    return row.id;
  } finally {
    await db.end();
  }
}

/**
 * An ACTIVE membership, as if the invitation was accepted (B3). Pass
 * `territoryId` for TM and POS_AGENT (see `testTerritory`) and `reportsTo`
 * for LOGISTICS_MANAGER. `primary` makes it the active tenant in the next token.
 */
export async function addMembership(
  profileId: string,
  role: string,
  opts: { tenantId?: string; primary?: boolean; reportsTo?: string; territoryId?: string } = {},
): Promise<string> {
  const db = sql();
  try {
    const [row] = await db<{ id: string }[]>`
      insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, reports_to_id, territory_id)
      values (${opts.tenantId ?? TEAFAIR_TENANT_ID}, ${profileId}, ${role}, ${opts.primary ?? true}, 'ACTIVE', ${opts.reportsTo ?? null}, ${opts.territoryId ?? null})
      returning id`;
    return row.id;
  } finally {
    await db.end();
  }
}

/**
 * The test zone (Abia) and its territory in a tenant, made once and reused:
 * zones are unique per tenant and state. No manager is needed to exist.
 */
export async function testTerritory(tenantId = TEAFAIR_TENANT_ID): Promise<string> {
  const db = sql();
  try {
    const [zone] = await db<{ id: string }[]>`
      insert into public.zones (tenant_id, zone_name, state_code)
      values (${tenantId}, 'Playwright zone', 'AB')
      on conflict (tenant_id, state_code) do update set zone_name = excluded.zone_name
      returning id`;
    const found = await db<{ id: string }[]>`
      select id from public.territories where tenant_id = ${tenantId} and zone_id = ${zone.id} and territory_name = 'Playwright territory'`;
    if (found[0]) return found[0].id;
    const [t] = await db<{ id: string }[]>`
      insert into public.territories (tenant_id, zone_id, territory_name)
      values (${tenantId}, ${zone.id}, 'Playwright territory')
      returning id`;
    return t.id;
  } finally {
    await db.end();
  }
}

/** The six-digit code of the newest sign-in email the hook sent to this address. */
export async function latestCode(email: string, after = 0): Promise<string> {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${FAKE_RESEND}/__emails?to=${encodeURIComponent(email)}`);
    const mails = (await res.json()) as { text: string; at: number }[];
    const fresh = mails.filter((m) => m.at > after).at(-1);
    const code = fresh?.text.match(/\b(\d{6})\b/)?.[1];
    if (code) return code;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("no sign-in email arrived at the fake Resend");
}

/**
 * Boots the two Auth hooks' workers before the run. Locally Auth waits 5 s
 * for a hook, and a cold edge-runtime worker can take longer; unsigned calls
 * are refused by the hooks, but they start the workers.
 */
export async function warmAuthHooks(workers = 3): Promise<void> {
  const base = `${stackEnv().API_URL}/functions/v1`;
  // concurrent calls, so the runtime boots one worker per parallel project
  const calls = ["auth-verify-claims", "send-auth-email"].flatMap((fn) =>
    Array.from({ length: workers }, () => fetch(`${base}/${fn}`, { method: "POST", body: "{}" }).catch(() => undefined)),
  );
  await Promise.all(calls);
}

/**
 * B4b: Monvelo on for TEAFAIR, and a fresh territory and area in the
 * Playwright zone holding one FUNDED financing of `principal`, written
 * directly (triggers and keys off, as pgTAP does). Its own territory, so a
 * TM's figures are this test's alone. No shop, owner or lender is real.
 */
export async function monveloTerritory(raisedBy: string, principal = 12345): Promise<{ territoryId: string; areaId: string }> {
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      await tx`insert into public.monvelo_tenant_settings (tenant_id, enabled) values (${TEAFAIR_TENANT_ID}, true)
               on conflict (tenant_id) do update set enabled = true`;
      const [zone] = await tx<{ id: string }[]>`
        insert into public.zones (tenant_id, zone_name, state_code) values (${TEAFAIR_TENANT_ID}, 'Playwright zone', 'AB')
        on conflict (tenant_id, state_code) do update set zone_name = excluded.zone_name returning id`;
      const tag = randomUUID().slice(0, 8);
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name) values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW Monvelo " + tag}) returning id`;
      const [a] = await tx<{ id: string }[]>`
        insert into public.areas (tenant_id, territory_id, area_name) values (${TEAFAIR_TENANT_ID}, ${t.id}, ${"PW area " + tag}) returning id`;
      const ref = "MV-" + Array.from({ length: 8 }, () => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[Math.floor(Math.random() * 32)]).join("");
      await tx`set local session_replication_role = replica`;
      await tx`insert into public.monvelo_financings
                 (tenant_id, reference, shop_id, order_id, area_id, territory_id, raised_by, principal, supply_date,
                  approval_required, status, funder_agent_id, funded_at)
               values (${TEAFAIR_TENANT_ID}, ${ref}, ${randomUUID()}, ${randomUUID()}, ${a.id}, ${t.id}, ${raisedBy}, ${principal},
                       current_date, false, 'FUNDED', ${randomUUID()}, now())`;
      return { territoryId: t.id, areaId: a.id };
    });
  } finally {
    await db.end();
  }
}

/** An ACTIVE ASA of an area, reporting to a manager's membership (the ASA anchor needs both). */
export async function addAsaMembership(profileId: string, territoryId: string, areaId: string, reportsTo: string): Promise<string> {
  const db = sql();
  try {
    const [row] = await db<{ id: string }[]>`
      insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id, area_id, reports_to_id)
      values (${TEAFAIR_TENANT_ID}, ${profileId}, 'ASA', true, 'ACTIVE', ${territoryId}, ${areaId}, ${reportsTo})
      returning id`;
    return row.id;
  } finally {
    await db.end();
  }
}

/**
 * B4c: one field agent's day in a territory: today's IN_PROGRESS route with
 * `stops` stops, `visited` of them checked in inside their geofence, trade
 * orders placed today (written directly, triggers off, as pgTAP 087 does), and
 * `shops` shops covered in the territory. Names and phones are test-only.
 */
export async function fieldDay(
  profileId: string,
  territoryId: string,
  opts: { stops?: number; visited?: number; orders?: number[]; shops?: number } = {},
): Promise<void> {
  const { stops = 5, visited = 2, orders = [42000, 100000], shops = 3 } = opts;
  const db = sql();
  try {
    await db.begin(async (tx) => {
      const [route] = await tx<{ id: string }[]>`
        insert into public.routes (tenant_id, territory_id, assigned_staff_id, route_date, status)
        values (${TEAFAIR_TENANT_ID}, ${territoryId}, ${profileId}, (now() at time zone 'Africa/Lagos')::date, 'IN_PROGRESS')
        returning id`;
      for (let i = 1; i <= stops; i++) {
        const [wp] = await tx<{ id: string }[]>`
          insert into public.route_waypoints (tenant_id, route_id, seq, landmark_name, location)
          values (${TEAFAIR_TENANT_ID}, ${route.id}, ${i}, ${"PW stop " + i},
                  extensions.st_setsrid(extensions.st_makepoint(${3.3 + i / 100}, 6.6), 4326))
          returning id`;
        if (i <= visited) {
          await tx`insert into public.field_check_ins (tenant_id, route_id, waypoint_id, user_id, location, captured_at, within_geofence)
                   values (${TEAFAIR_TENANT_ID}, ${route.id}, ${wp.id}, ${profileId},
                           extensions.st_setsrid(extensions.st_makepoint(${3.3 + i / 100}, 6.6), 4326), now(), true)`;
        }
      }
      for (let i = 0; i < shops; i++) {
        const [shop] = await tx<{ id: string }[]>`
          insert into public.retail_shops (shop_name, contact_phone, density_category, location)
          values (${"PW shop " + randomUUID().slice(0, 8)}, ${"+23480" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0")},
                  'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326))
          returning id`;
        await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
                 values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${territoryId}, ${profileId})`;
      }
      await tx`set local session_replication_role = replica`;
      for (const total of orders) {
        await tx`insert into public.orders (tenant_id, channel, agent_id, teafair_agent_id, territory_id, total_amount, status)
                 values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${profileId}, ${profileId}, ${territoryId}, ${total}, 'PENDING')`;
      }
    });
  } finally {
    await db.end();
  }
}

/**
 * B4d: a registered shop owned by `ownerId`, with one TEAFAIR order on its
 * way (IN_TRANSIT, ₦48,000, two lines) and one delivered and paid (₦12,000),
 * on the seeded Purerigin SKUs. Written directly, triggers off. The shop's
 * name and phone are test-only and must never reach the screen.
 */
export async function shopWithOrders(ownerId: string, territoryId: string): Promise<{ shopId: string }> {
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, owner_id)
        values (${"PW owner shop " + randomUUID().slice(0, 8)}, ${"+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0")},
                'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326), ${ownerId})
        returning id`;
      await tx`set local session_replication_role = replica`;
      const [onWay] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, territory_id, total_amount, status, created_at)
        values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${shop.id}, ${ownerId}, ${ownerId}, ${territoryId}, 48000, 'IN_TRANSIT', now() - interval '1 hour')
        returning id`;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price) values
                 (${TEAFAIR_TENANT_ID}, ${onWay.id}, 'PURERIGIN-COCONUT-OIL-200ML', 6, 4000),
                 (${TEAFAIR_TENANT_ID}, ${onWay.id}, 'PURERIGIN-COCONUT-OIL-100ML', 6, 4000)`;
      const [done] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, territory_id, total_amount, status, created_at, updated_at)
        values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${shop.id}, ${ownerId}, ${ownerId}, ${territoryId}, 12000, 'DELIVERED', now() - interval '3 days', now() - interval '2 days')
        returning id`;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price) values
                 (${TEAFAIR_TENANT_ID}, ${done.id}, 'PURERIGIN-COCONUT-OIL-200ML', 3, 4000)`;
      await tx`insert into public.payments (tenant_id, order_id, teafair_agent_id, amount, payment_status, paystack_reference)
               values (${TEAFAIR_TENANT_ID}, ${done.id}, ${ownerId}, 12000, 'SUCCESS', ${"pw-b4d-" + randomUUID().slice(0, 8)})`;
      return { shopId: shop.id };
    });
  } finally {
    await db.end();
  }
}
