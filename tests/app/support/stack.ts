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

/** Every test person's password (B8a: staff sign in with one; shop owners and POS agents ignore it). */
export const TEST_PASSWORD = "Password123!";

/** A fresh, confirmed account that has never signed in. */
export async function createPerson(label: string): Promise<{ id: string; email: string }> {
  const email = `b2-${label}-${randomUUID().slice(0, 8)}@rtm.local`;
  const { data, error } = await admin().auth.admin.createUser({ email, email_confirm: true, password: TEST_PASSWORD });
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

/**
 * B5: a territory of its own in the Playwright zone, so its chat room (made
 * by the territories trigger) holds only this test's messages. Returns the
 * territory and its room.
 */
export async function chatTerritory(label: string, tenantId = TEAFAIR_TENANT_ID): Promise<{ territoryId: string; roomId: string; title: string }> {
  await testTerritory(tenantId); // makes the zone
  const db = sql();
  try {
    const name = `PW ${label} ${randomUUID().slice(0, 6)}`;
    const [t] = await db<{ id: string }[]>`
      insert into public.territories (tenant_id, zone_id, territory_name)
      select ${tenantId}, z.id, ${name} from public.zones z where z.tenant_id = ${tenantId} and z.state_code = 'AB'
      returning id`;
    const [room] = await db<{ id: string }[]>`
      select id from public.chat_channels where tenant_id = ${tenantId} and channel_type = 'TERRITORY' and territory_id = ${t.id}`;
    return { territoryId: t.id, roomId: room.id, title: `${name} territory` };
  } finally {
    await db.end();
  }
}

/**
 * B5: a direct room between `profileId` and a DSA colleague whose membership
 * then ended, so posting there is the database's own P0001 "this person is
 * no longer available".
 */
export async function directRoomWithLeaver(profileId: string, territoryId: string, reportsTo: string): Promise<{ roomId: string; title: string }> {
  const other = await createPerson("b5-leaver");
  const title = `Leaver ${randomUUID().slice(0, 6)}`;
  const db = sql();
  try {
    await db`update public.profiles set full_name = ${title} where id = ${other.id}`;
    const [tu] = await db<{ id: string }[]>`
      insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, reports_to_id, territory_id)
      values (${TEAFAIR_TENANT_ID}, ${other.id}, 'DSA', true, 'ACTIVE', ${reportsTo}, ${territoryId})
      returning id`;
    const [low, high] = [profileId, other.id].sort();
    const [room] = await db<{ id: string }[]>`
      insert into public.chat_channels (tenant_id, channel_type, direct_low_id, direct_high_id)
      values (${TEAFAIR_TENANT_ID}, 'DIRECT', ${low}, ${high})
      returning id`;
    await db`update public.tenant_users set status = 'DISABLED' where id = ${tu.id}`;
    return { roomId: room.id, title };
  } finally {
    await db.end();
  }
}

/** B5: the messages in a room with this body, read as postgres. */
export async function messagesWithBody(roomId: string, body: string): Promise<number> {
  const db = sql();
  try {
    const [r] = await db<{ n: number }[]>`select count(*)::int as n from public.chat_messages where channel_id = ${roomId} and body = ${body}`;
    return r.n;
  } finally {
    await db.end();
  }
}

/** B5a: `n` earlier messages from `senderId` in a room, so a new one lands below the fold on a phone. */
export async function fillRoom(roomId: string, senderId: string, n: number, tenantId = TEAFAIR_TENANT_ID): Promise<void> {
  const db = sql();
  try {
    await db`
      insert into public.chat_messages (tenant_id, channel_id, sender_id, body, created_at)
      select ${tenantId}, ${roomId}, ${senderId}, 'Earlier message ' || g, now() - make_interval(mins => ${n} - g)
        from generate_series(1, ${n}) g`;
  } finally {
    await db.end();
  }
}

/**
 * B5b: the Vault `gateway_secret` the A5 dispatch and resend RPCs demand
 * (R16), equal to the functions' GATEWAY_SECRET. `db reset` wipes Vault, so
 * the test makes it from the app env file; the value is never printed.
 */
export async function ensureGatewaySecret(): Promise<void> {
  const { readFileSync } = await import("node:fs");
  const line = readFileSync("supabase/functions/.env.app.local", "utf8")
    .split(/\r?\n/)
    .find((l) => /^\s*GATEWAY_SECRET\s*=/.test(l));
  const value = line?.split("=").slice(1).join("=").trim().replace(/^"|"$/g, "");
  if (!value) throw new Error("supabase/functions/.env.app.local has no GATEWAY_SECRET");
  const db = sql();
  try {
    const [row] = await db<{ id: string }[]>`select id from vault.secrets where name = 'gateway_secret'`;
    if (row) await db`select vault.update_secret(${row.id}::uuid, ${value})`;
    else await db`select vault.create_secret(${value}, 'gateway_secret')`;
  } finally {
    await db.end();
  }
}

/**
 * B5b: two TEAFAIR web orders for an LM's Deliveries: one PAID with its stock
 * reserved (to dispatch) and one IN_TRANSIT whose buyer code is `code` (to
 * confirm). Their own warehouse and territory; the references are returned.
 */
export async function webOrdersForFulfilment(
  lmId: string,
  code = "4821",
): Promise<{ paid: { id: string; ref: string }; transit: { id: string; ref: string } }> {
  const territoryId = await testTerritory();
  const db = sql();
  const suffix = () => Array.from({ length: 6 }, () => "0123456789ABCDEFGHJKMNPQRSTVWXYZ"[Math.floor(Math.random() * 32)]).join("");
  const paidRef = `TF-${suffix()}`;
  const transitRef = `TF-${suffix()}`;
  try {
    return await db.begin(async (tx) => {
      const [w] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW B5b " + randomUUID().slice(0, 8)}, 'REGIONAL', ${territoryId})
        returning id`;
      await tx`set local session_replication_role = replica`;
      const orders = await tx<{ id: string; public_reference: string }[]>`
        insert into public.orders (tenant_id, channel, teafair_agent_id, total_amount, status, payment_route, public_reference,
                                   territory_id, fulfilment_warehouse_id, delivery_lga_id, policy_version_tag, policy_accepted_at, created_at)
        values (${TEAFAIR_TENANT_ID}, 'ONLINE', ${lmId}, 5000, 'PAID', 'PAYSTACK_WEB', ${paidRef}, ${territoryId}, ${w.id},
                md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now(), now() - interval '1 hour'),
               (${TEAFAIR_TENANT_ID}, 'ONLINE', ${lmId}, 5000, 'IN_TRANSIT', 'PAYSTACK_WEB', ${transitRef}, ${territoryId}, ${w.id},
                md5('ng_lga:LA:Ikeja')::uuid, 'v2.0-food-cosmetics', now(), now() - interval '3 hours')
        returning id, public_reference`;
      const paid = orders.find((o) => o.public_reference === paidRef)!;
      const transit = orders.find((o) => o.public_reference === transitRef)!;
      for (const o of [paid, transit]) {
        await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
                 values (${TEAFAIR_TENANT_ID}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 1, 5000)`;
        await tx`insert into public.order_contacts (order_id, tenant_id, territory_id, customer_name, customer_phone)
                 values (${o.id}, ${TEAFAIR_TENANT_ID}, ${territoryId}, 'PW buyer', ${"+23480" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0")})`;
        await tx`insert into public.payments (tenant_id, order_id, teafair_agent_id, amount, payment_status, paystack_reference)
                 values (${TEAFAIR_TENANT_ID}, ${o.id}, ${lmId}, 5000, 'SUCCESS', ${"pw-b5b-" + randomUUID().slice(0, 12)})`;
      }
      await tx`insert into public.order_fulfilments (order_id, tenant_id, dispatched_by, delivery_pin_hash, pin_sent_at)
               values (${transit.id}, ${TEAFAIR_TENANT_ID}, ${lmId}, extensions.crypt(${code}, extensions.gen_salt('bf', 10)), now() - interval '2 hours')`;
      await tx`set local session_replication_role = origin`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity)
               values (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + randomUUID().slice(0, 8)}, 10)`;
      await tx`select public.stock_reserve_order(o, null) from public.orders o where o.id = ${paid.id}`;
      return { paid: { id: paid.id, ref: paidRef }, transit: { id: transit.id, ref: transitRef } };
    });
  } finally {
    await db.end();
  }
}

/** B5b: an order's status, for the Deliveries checks. */
export async function orderStatus(orderId: string): Promise<string> {
  const db = sql();
  try {
    const [o] = await db<{ status: string }[]>`select status from public.orders where id = ${orderId}`;
    return o.status;
  } finally {
    await db.end();
  }
}

/** B5b: a message posted into a room by someone else, as the database would store it. */
export async function postAs(roomId: string, senderId: string, body: string, tenantId = TEAFAIR_TENANT_ID): Promise<void> {
  const db = sql();
  try {
    await db`insert into public.chat_messages (tenant_id, channel_id, sender_id, body) values (${tenantId}, ${roomId}, ${senderId}, ${body})`;
  } finally {
    await db.end();
  }
}

/** B6: a notification for a person, as a trigger in the database would write it. Returns its id. */
export async function notify(
  userId: string,
  n: { kind: string; title: string; body: string; reference?: string; expiresAt?: Date; tenantId?: string | null },
): Promise<string> {
  const db = sql();
  try {
    const payload: Record<string, string> = {};
    if (n.reference) payload[n.reference.startsWith("MV-") ? "financing_reference" : "public_reference"] = n.reference;
    if (n.expiresAt) payload.expires_at = n.expiresAt.toISOString();
    const tenant = n.tenantId === undefined ? TEAFAIR_TENANT_ID : n.tenantId;
    const [row] = await db<{ id: string }[]>`
      insert into public.notifications (tenant_id, user_id, kind, title, body, payload)
      values (${tenant}, ${userId}, ${n.kind}, ${n.title}, ${n.body}, ${db.json(payload)})
      returning id`;
    return row.id;
  } finally {
    await db.end();
  }
}

/** B6: how many of a person's notifications in a tenant are still unread. */
export async function unreadCount(userId: string, tenantId = TEAFAIR_TENANT_ID): Promise<number> {
  const db = sql();
  try {
    const [r] = await db<{ n: number }[]>`
      select count(*)::int as n from public.notifications where user_id = ${userId} and tenant_id = ${tenantId} and read_at is null`;
    return r.n;
  } finally {
    await db.end();
  }
}

/** B6: a person's display name, and a phone number on their profile (to prove it never reaches the app). */
export async function profileName(userId: string): Promise<string> {
  const db = sql();
  try {
    const [r] = await db<{ full_name: string }[]>`select full_name from public.profiles where id = ${userId}`;
    return r.full_name;
  } finally {
    await db.end();
  }
}

export async function setProfile(userId: string, fullName: string, phone: string): Promise<void> {
  const db = sql();
  try {
    await db`update public.profiles set full_name = ${fullName}, phone_number = ${phone} where id = ${userId}`;
  } finally {
    await db.end();
  }
}

/**
 * B7: a catalogue territory of its own in the Playwright zone (Abia): an area,
 * a REGIONAL warehouse with 240 bottles of PureRigin 200ml and 18 of 100ml,
 * and one covered shop (optionally owned; `assignedBy` records who covered it). Abia is switched on for the app and
 * TEAFAIR opted in (the decision FK skipped, as pgTAP 012 does). The shop's
 * phone is test-only and must never reach the screen. B8c: cash and transfer
 * on delivery need a stockist, so the territory also has an ACTIVE stockist's
 * depot holding the same stock, as its trade depot; Monvelo still ships from
 * the REGIONAL warehouse.
 */
export async function catalogueTerritory(
  label: string,
  assignedBy: string,
  ownerId: string | null = null,
): Promise<{ territoryId: string; areaId: string; shopId: string; shopName: string; phone: string }> {
  const stockist = await createPerson(`${label}-stk`);
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      // workers make the shared zone at once: either unique key may fire, so no target, then read it
      await tx`insert into public.zones (tenant_id, zone_name, state_code) values (${TEAFAIR_TENANT_ID}, 'Playwright zone', 'AB')
               on conflict do nothing`;
      const [zone] = await tx<{ id: string }[]>`
        select id from public.zones where tenant_id = ${TEAFAIR_TENANT_ID} and state_code = 'AB'`;
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name)
        values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW catalogue " + tag}) returning id`;
      const [a] = await tx<{ id: string }[]>`
        insert into public.areas (tenant_id, territory_id, area_name) values (${TEAFAIR_TENANT_ID}, ${t.id}, ${"PW " + label}) returning id`;
      await tx`insert into public.operational_states (state_code, app_enabled) values ('AB', true)
               on conflict (state_code) do update set app_enabled = true`;
      await tx`set local session_replication_role = replica`;
      await tx`insert into public.tenant_operational_states (tenant_id, state_code, app_enabled, web_enabled, decision_id)
               values (${TEAFAIR_TENANT_ID}, 'AB', true, false, ${randomUUID()})
               on conflict (tenant_id, state_code) do update set app_enabled = true`;
      await tx`set local session_replication_role = origin`;
      const [w] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW regional " + tag}, 'REGIONAL', ${t.id}) returning id`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + tag + "-1"}, 240, now() + interval '1 year'),
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-100ML', ${"PW-" + tag + "-2"}, 18, now() + interval '1 year')`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
               values (${TEAFAIR_TENANT_ID}, ${stockist.id}, 'STOCKIST', true, 'ACTIVE', ${t.id})`;
      const [dep] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id, manager_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW catalogue depot " + tag}, 'STOCKIST', ${t.id}, ${stockist.id}) returning id`;
      await tx`update public.territories set trade_warehouse_id = ${dep.id} where id = ${t.id}`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
                 (${TEAFAIR_TENANT_ID}, ${dep.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + tag + "-3"}, 240, now() + interval '1 year'),
                 (${TEAFAIR_TENANT_ID}, ${dep.id}, 'PURERIGIN-COCONUT-OIL-100ML', ${"PW-" + tag + "-4"}, 18, now() + interval '1 year')`;
      const phone = "+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
      const shopName = "PW Catalogue Shop " + tag;
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, address_text, owner_id)
        values (${shopName}, ${phone}, 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326),
                '7 Playwright Street, Aba', ${ownerId})
        returning id`;
      await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${t.id}, ${assignedBy})`;
      return { territoryId: t.id, areaId: a.id, shopId: shop.id, shopName, phone };
    });
  } finally {
    await db.end();
  }
}

/** Who answers for a shop's orders and who placed them (B7 owner orders, 2026-12-08). */
export async function shopOrderAgents(shopId: string): Promise<{ teafair_agent_id: string; placed_by: string | null }[]> {
  const db = sql();
  try {
    return await db<{ teafair_agent_id: string; placed_by: string | null }[]>`
      select teafair_agent_id, placed_by from public.orders where retail_shop_id = ${shopId} order by created_at`;
  } finally {
    await db.end();
  }
}

/** B7: the trade orders placed for a shop, with their settlement and total. */
export async function shopOrders(shopId: string): Promise<{ settlement_method: string | null; total_amount: string; channel: string }[]> {
  const db = sql();
  try {
    return await db`
      select settlement_method, total_amount::text, channel from public.orders
       where tenant_id = ${TEAFAIR_TENANT_ID} and retail_shop_id = ${shopId} order by created_at`;
  } finally {
    await db.end();
  }
}

/**
 * B8a: what a staff session that did not start with a password can do. It
 * mints a sign-in code with the admin API (no email; the hook would refuse
 * one), signs in with it, and returns the token's flag and the database's
 * answer to an ordinary read (get_my_pin_status).
 */
export async function codeSessionFor(email: string): Promise<{ setupRequired: unknown; tenantIds: unknown; rpcCode: string | null }> {
  const env = stackEnv();
  const link = await admin().auth.admin.generateLink({ type: "magiclink", email });
  const otp = link.data?.properties?.email_otp;
  if (link.error || !otp) throw new Error(`generateLink failed: ${link.error?.message}`);
  const anon = createClient(env.API_URL, env.ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await anon.auth.verifyOtp({ email, token: otp, type: "email" });
  if (error || !data.session) throw new Error(`verifyOtp failed: ${error?.message}`);
  const payload = JSON.parse(Buffer.from(data.session.access_token.split(".")[1], "base64url").toString("utf8"));
  const rpc = await anon.rpc("get_my_pin_status");
  return {
    setupRequired: payload.app_metadata?.password_setup_required,
    tenantIds: payload.app_metadata?.tenant_ids,
    rpcCode: rpc.error?.code ?? null,
  };
}

/**
 * B8b: a STOCKIST running a fresh STOCKIST depot in its own territory of the
 * Playwright zone, PureRigin stock in it, and one cash trade order placed by
 * a TM for a shop whose owner has a verified email (the code goes there).
 * The order is PENDING with its stock reserved, waiting to be confirmed.
 */
export async function stockistDepot(label: string): Promise<{
  stockist: { id: string; email: string };
  owner: { id: string; email: string };
  orderId: string;
  reference: string;
  shopName: string;
  phone: string;
}> {
  const stockist = await createPerson(`${label}-stk`);
  const owner = await createPerson(`${label}-owner`);
  const asa = await createPerson(`${label}-asa`);
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      await tx`insert into public.zones (tenant_id, zone_name, state_code) values (${TEAFAIR_TENANT_ID}, 'Playwright zone', 'AB')
               on conflict do nothing`;
      const [zone] = await tx<{ id: string }[]>`
        select id from public.zones where tenant_id = ${TEAFAIR_TENANT_ID} and state_code = 'AB'`;
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name)
        values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW depot " + tag}) returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
               values (${TEAFAIR_TENANT_ID}, ${stockist.id}, 'STOCKIST', true, 'ACTIVE', ${t.id})`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
               values (${TEAFAIR_TENANT_ID}, ${asa.id}, 'TM', true, 'ACTIVE', ${t.id})`;
      const [w] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id, manager_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW Stockist Depot " + tag}, 'STOCKIST', ${t.id}, ${stockist.id}) returning id`;
      await tx`update public.territories set trade_warehouse_id = ${w.id} where id = ${t.id}`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + tag + "-1"}, 120, now() + interval '1 year'),
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-100ML', ${"PW-" + tag + "-2"}, 18, now() + interval '1 year')`;
      const phone = "+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
      const shopName = "PW Depot Shop " + tag;
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, address_text, owner_id)
        values (${shopName}, ${phone}, 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326),
                '9 Playwright Street, Aba', ${owner.id})
        returning id`;
      await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${t.id}, ${asa.id})`;
      const [o] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                   territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
        values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${shop.id}, ${asa.id}, ${asa.id}, 24000, 'PENDING', ${t.id}, ${w.id},
                'BANK_TRANSFER', ${asa.id})
        returning id`;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
               values (${TEAFAIR_TENANT_ID}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 6, 4000)`;
      await tx`select public.stock_reserve_order(o, now() + interval '1 day') from public.orders o where o.id = ${o.id}`;
      // B8d: customers pay Teafair directly; the depot ships only what Finance cleared and the LM released
      await tx`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
               values (${o.id}, ${TEAFAIR_TENANT_ID}, ${"PW-GTB-" + tag.toUpperCase()}, 24000, ${asa.id})`;
      await tx`insert into public.trade_stock_releases (order_id, tenant_id, warehouse_id, logistics_approved_by)
               values (${o.id}, ${TEAFAIR_TENANT_ID}, ${w.id}, ${asa.id})`;
      return { stockist, owner, orderId: o.id, reference: "TR-" + o.id.replace(/-/g, "").slice(0, 6).toUpperCase(), shopName, phone };
    });
  } finally {
    await db.end();
  }
}

/** B8b: a trade order's fulfilment stage and the audit rows of its contact reads (never the number). */
export async function tradeState(orderId: string): Promise<{ status: string | null; contactReads: number; auditHasPhone: boolean }> {
  const db = sql();
  try {
    const [f] = await db<{ status: string }[]>`select status from public.trade_fulfilments where order_id = ${orderId}`;
    const rows = await db<{ after: unknown }[]>`
      select after from public.audit_logs where operation = 'TRADE_DELIVERY_CONTACT_VIEWED' and after->>'order_id' = ${orderId}`;
    return { status: f?.status ?? null, contactReads: rows.length, auditHasPhone: JSON.stringify(rows).includes("+234") };
  } finally {
    await db.end();
  }
}

/**
 * B8c: a Central/Regional warehouse in a territory with no stockist, its
 * logistics manager (reporting to a ZSM, as in B5b) and a finance officer, and a bank
 * transfer order Finance has not cleared, for a shop whose owner has a
 * verified email. The LM is tenant-wide, so the previous runs' warehouse
 * orders still waiting are cancelled first (each read shows at most 50).
 */
export async function warehouseDesk(label: string): Promise<{
  lm: { id: string; email: string };
  finance: { id: string; email: string };
  owner: { id: string; email: string };
  warehouseId: string;
  orderId: string;
  reference: string;
  shopName: string;
  phone: string;
}> {
  const lm = await createPerson(`${label}-lm`);
  const finance = await createPerson(`${label}-fin`);
  const zsm = await createPerson(`${label}-zsm`);
  const owner = await createPerson(`${label}-owner`);
  const tm = await createPerson(`${label}-tm`);
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      const stale = await tx<{ id: string }[]>`
        select o.id from public.orders o join public.warehouses w on w.id = o.fulfilment_warehouse_id
         where o.tenant_id = ${TEAFAIR_TENANT_ID} and w.name like 'PW Regional %' and o.status in ('PENDING', 'IN_TRANSIT')`;
      for (const s of stale) {
        await tx`update public.orders set status = 'CANCELLED' where id = ${s.id}`;
        await tx`select public.stock_release_order(${TEAFAIR_TENANT_ID}, ${s.id}, 'CANCELLED')`;
      }
      const [zsmTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
        values (${TEAFAIR_TENANT_ID}, ${zsm.id}, 'ZSM', true, 'ACTIVE') returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, reports_to_id)
               values (${TEAFAIR_TENANT_ID}, ${lm.id}, 'LOGISTICS_MANAGER', true, 'ACTIVE', ${zsmTu.id})`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
               values (${TEAFAIR_TENANT_ID}, ${finance.id}, 'FINANCE_OFFICER', true, 'ACTIVE')`;
      await tx`insert into public.zones (tenant_id, zone_name, state_code) values (${TEAFAIR_TENANT_ID}, 'Playwright zone', 'AB')
               on conflict do nothing`;
      const [zone] = await tx<{ id: string }[]>`
        select id from public.zones where tenant_id = ${TEAFAIR_TENANT_ID} and state_code = 'AB'`;
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name)
        values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW warehouse " + tag}) returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
               values (${TEAFAIR_TENANT_ID}, ${tm.id}, 'TM', true, 'ACTIVE', ${t.id})`;
      const [w] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW Regional " + tag}, 'REGIONAL', ${t.id}) returning id`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + tag + "-1"}, 120, now() + interval '1 year')`;
      const phone = "+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
      const shopName = "PW Warehouse Shop " + tag;
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, address_text, owner_id)
        values (${shopName}, ${phone}, 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326),
                '12 Playwright Street, Aba', ${owner.id})
        returning id`;
      await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${t.id}, ${tm.id})`;
      const [o] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                   territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
        values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${shop.id}, ${tm.id}, ${tm.id}, 24000, 'PENDING', ${t.id}, ${w.id},
                'BANK_TRANSFER', ${tm.id})
        returning id`;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
               values (${TEAFAIR_TENANT_ID}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 6, 4000)`;
      await tx`select public.stock_reserve_order(o, now() + interval '2 days') from public.orders o where o.id = ${o.id}`;
      return { lm, finance, owner, warehouseId: w.id, orderId: o.id, reference: "TR-" + o.id.replace(/-/g, "").slice(0, 6).toUpperCase(), shopName, phone };
    });
  } finally {
    await db.end();
  }
}

/**
 * B8d: a stockist depot under an SLA (₦100 a unit, 0.5% shrinkage) in a new
 * territory, its STOCKIST, a tenant-wide logistics manager (reporting to a
 * ZSM), a finance officer and a TENANT_ADMIN, and a bank transfer order
 * waiting for Finance, for a shop whose owner has a verified email. Earlier
 * runs' depot orders still waiting are cancelled first, so the LM's list
 * (oldest first, at most 50) shows this one.
 */
export async function consignmentDesk(label: string): Promise<{
  lm: { id: string; email: string };
  finance: { id: string; email: string };
  admin: { id: string; email: string };
  stockist: { id: string; email: string };
  owner: { id: string; email: string };
  warehouseId: string;
  orderId: string;
  reference: string;
  phone: string;
}> {
  const lm = await createPerson(`${label}-lm`);
  const finance = await createPerson(`${label}-fin`);
  const admin = await createPerson(`${label}-admin`);
  const zsm = await createPerson(`${label}-zsm`);
  const stockist = await createPerson(`${label}-stk`);
  const owner = await createPerson(`${label}-owner`);
  const tm = await createPerson(`${label}-tm`);
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      const stale = await tx<{ id: string }[]>`
        select o.id from public.orders o join public.warehouses w on w.id = o.fulfilment_warehouse_id
         where o.tenant_id = ${TEAFAIR_TENANT_ID} and w.name like 'PW Consignment %' and o.status = 'PENDING'
           and not exists (select 1 from public.trade_fulfilments f where f.order_id = o.id)`;
      for (const s of stale) {
        await tx`update public.orders set status = 'CANCELLED' where id = ${s.id}`;
        await tx`select public.stock_release_order(${TEAFAIR_TENANT_ID}, ${s.id}, 'CANCELLED')`;
      }
      const [zsmTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
        values (${TEAFAIR_TENANT_ID}, ${zsm.id}, 'ZSM', true, 'ACTIVE') returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, reports_to_id)
               values (${TEAFAIR_TENANT_ID}, ${lm.id}, 'LOGISTICS_MANAGER', true, 'ACTIVE', ${zsmTu.id})`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
               values (${TEAFAIR_TENANT_ID}, ${finance.id}, 'FINANCE_OFFICER', true, 'ACTIVE'),
                      (${TEAFAIR_TENANT_ID}, ${admin.id}, 'TENANT_ADMIN', true, 'ACTIVE')`;
      await tx`insert into public.zones (tenant_id, zone_name, state_code) values (${TEAFAIR_TENANT_ID}, 'Playwright zone', 'AB')
               on conflict do nothing`;
      const [zone] = await tx<{ id: string }[]>`
        select id from public.zones where tenant_id = ${TEAFAIR_TENANT_ID} and state_code = 'AB'`;
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name)
        values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW consignment " + tag}) returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
               values (${TEAFAIR_TENANT_ID}, ${stockist.id}, 'STOCKIST', true, 'ACTIVE', ${t.id}),
                      (${TEAFAIR_TENANT_ID}, ${tm.id}, 'TM', true, 'ACTIVE', ${t.id})`;
      const [w] = await tx<{ id: string }[]>`
        insert into public.warehouses (tenant_id, name, kind, territory_id, manager_id)
        values (${TEAFAIR_TENANT_ID}, ${"PW Consignment " + tag}, 'STOCKIST', ${t.id}, ${stockist.id}) returning id`;
      await tx`update public.territories set trade_warehouse_id = ${w.id} where id = ${t.id}`;
      const [decision] = await tx<{ id: string }[]>`
        select id from public.contact_report_decisions
         where tenant_id = ${TEAFAIR_TENANT_ID} and subject = 'DISTRIBUTION' order by id limit 1`;
      await tx`insert into public.stockist_slas (tenant_id, warehouse_id, stockist_id, starts_on, custody_terms, shrinkage_tolerance_bps,
                                                 handling_fee_kind, handling_fee_per_unit, decision_id, recorded_by)
               values (${TEAFAIR_TENANT_ID}, ${w.id}, ${stockist.id}, (now() at time zone 'Africa/Lagos')::date,
                       'Playwright: consignment custody, counted weekly',
                       50, 'PER_UNIT', 100, ${decision.id}, ${zsm.id})`;
      await tx`insert into public.inventory_batches (tenant_id, warehouse_id, sku_code, batch_number, quantity, expires_at) values
                 (${TEAFAIR_TENANT_ID}, ${w.id}, 'PURERIGIN-COCONUT-OIL-200ML', ${"PW-" + tag + "-1"}, 120, now() + interval '1 year')`;
      const phone = "+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, address_text, owner_id)
        values (${"PW Consignment Shop " + tag}, ${phone}, 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326),
                '14 Playwright Street, Aba', ${owner.id})
        returning id`;
      await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${t.id}, ${tm.id})`;
      const [o] = await tx<{ id: string }[]>`
        insert into public.orders (tenant_id, channel, retail_shop_id, agent_id, teafair_agent_id, total_amount, status,
                                   territory_id, fulfilment_warehouse_id, settlement_method, placed_by)
        values (${TEAFAIR_TENANT_ID}, 'FIELD_SALES', ${shop.id}, ${tm.id}, ${tm.id}, 24000, 'PENDING', ${t.id}, ${w.id},
                'BANK_TRANSFER', ${tm.id})
        returning id`;
      await tx`insert into public.order_items (tenant_id, order_id, sku_code, qty, unit_price)
               values (${TEAFAIR_TENANT_ID}, ${o.id}, 'PURERIGIN-COCONUT-OIL-200ML', 6, 4000)`;
      await tx`select public.stock_reserve_order(o, now() + interval '2 days') from public.orders o where o.id = ${o.id}`;
      return { lm, finance, admin, stockist, owner, warehouseId: w.id, orderId: o.id,
               reference: "TR-" + o.id.replace(/-/g, "").slice(0, 6).toUpperCase(), phone };
    });
  } finally {
    await db.end();
  }
}

/** B8d: an order's release (and its audit row) and the SLA handling fee accrued on delivery. */
export async function consignmentState(orderId: string): Promise<{ released: boolean; audited: boolean; fee: string | null }> {
  const db = sql();
  try {
    const r = await db`select 1 from public.trade_stock_releases where order_id = ${orderId}`;
    const a = await db`select 1 from public.audit_logs where operation = 'approve_trade_stock_release' and entity_id = ${orderId}`;
    const [f] = await db<{ fee_amount: string }[]>`select fee_amount::text from public.stockist_handling_fees where order_id = ${orderId}`;
    return { released: r.length === 1, audited: a.length === 1, fee: f?.fee_amount ?? null };
  } finally {
    await db.end();
  }
}

/** B8c: whether Finance cleared an order, and the clearance's audit row. */
export async function clearanceState(orderId: string): Promise<{ cleared: boolean; audited: boolean }> {
  const db = sql();
  try {
    const c = await db`select 1 from public.trade_payment_clearances where order_id = ${orderId}`;
    const a = await db`select 1 from public.audit_logs where operation = 'approve_trade_order_payment' and entity_id = ${orderId}`;
    return { cleared: c.length === 1, audited: a.length === 1 };
  } finally {
    await db.end();
  }
}

/**
 * B9: a premise retailer under a fresh DSA (and DSM) in a new territory of the
 * seeded Lagos zone (switched on for the app), paired with a fresh verified
 * shop owner's shop; a finance officer clears its transfers.
 */
export async function premiseDesk(label: string): Promise<{
  retailer: { id: string; email: string };
  owner: { id: string; email: string };
  dsa: { id: string; email: string };
  dsm: { id: string; email: string };
  finance: { id: string; email: string };
  shopId: string;
  shopName: string;
  premiseName: string;
  phone: string;
}> {
  const retailer = await createPerson(`${label}-ret`);
  const owner = await createPerson(`${label}-owner`);
  const dsa = await createPerson(`${label}-dsa`);
  const dsm = await createPerson(`${label}-dsm`);
  const tm = await createPerson(`${label}-tm`);
  const finance = await createPerson(`${label}-fin`);
  const db = sql();
  try {
    return await db.begin(async (tx) => {
      const tag = randomUUID().slice(0, 8);
      const [zone] = await tx<{ id: string }[]>`
        select id from public.zones where tenant_id = ${TEAFAIR_TENANT_ID} and state_code = 'LA' order by id limit 1`;
      const [t] = await tx<{ id: string }[]>`
        insert into public.territories (tenant_id, zone_id, territory_name)
        values (${TEAFAIR_TENANT_ID}, ${zone.id}, ${"PW premise " + tag}) returning id`;
      const [tmTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id)
        values (${TEAFAIR_TENANT_ID}, ${tm.id}, 'TM', true, 'ACTIVE', ${t.id}) returning id`;
      const [dsmTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id, reports_to_id)
        values (${TEAFAIR_TENANT_ID}, ${dsm.id}, 'DSM', true, 'ACTIVE', ${t.id}, ${tmTu.id}) returning id`;
      const [dsaTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id, reports_to_id)
        values (${TEAFAIR_TENANT_ID}, ${dsa.id}, 'DSA', true, 'ACTIVE', ${t.id}, ${dsmTu.id}) returning id`;
      const [retTu] = await tx<{ id: string }[]>`
        insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status, territory_id, reports_to_id)
        values (${TEAFAIR_TENANT_ID}, ${retailer.id}, 'PREMISE_RETAILER', true, 'ACTIVE', ${t.id}, ${dsaTu.id}) returning id`;
      await tx`insert into public.tenant_users (tenant_id, profile_id, role, is_primary, status)
               values (${TEAFAIR_TENANT_ID}, ${owner.id}, 'RETAIL_SHOP_OWNER', true, 'ACTIVE'),
                      (${TEAFAIR_TENANT_ID}, ${finance.id}, 'FINANCE_OFFICER', true, 'ACTIVE')`;
      const premiseName = `PW Kiosk ${tag}`;
      await tx`insert into public.dsa_premise_retailers (tenant_id, retailer_member_id, retailer_id, dsa_member_id, dsa_id, territory_id,
                                                         premise_name, premise_kind, address_text, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${retTu.id}, ${retailer.id}, ${dsaTu.id}, ${dsa.id}, ${t.id},
                       ${premiseName}, 'MALL', '3 Playwright Mall, Ikeja', ${dsa.id})`;
      const phone = "+23481" + String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
      const shopName = `PW Pickup Shop ${tag}`;
      const [shop] = await tx<{ id: string }[]>`
        insert into public.retail_shops (shop_name, contact_phone, density_category, location, address_text, owner_id)
        values (${shopName}, ${phone}, 'MARKET_SQUARE', extensions.st_setsrid(extensions.st_makepoint(3.35, 6.6), 4326),
                '9 Playwright Street, Ikeja', ${owner.id})
        returning id`;
      await tx`insert into public.tenant_shop_coverage (tenant_id, retail_shop_id, territory_id, assigned_by)
               values (${TEAFAIR_TENANT_ID}, ${shop.id}, ${t.id}, ${tm.id})`;
      await tx`insert into public.retailer_shop_pairings (tenant_id, retailer_member_id, retailer_id, retail_shop_id, territory_id, paired_by)
               values (${TEAFAIR_TENANT_ID}, ${retTu.id}, ${retailer.id}, ${shop.id}, ${t.id}, ${dsa.id})`;
      // the retailer's own number, read only by the depot's stockist just in time (never in these screens)
      await tx`update public.profiles set phone_number = ${phone.replace("+23481", "+23480")} where id = ${retailer.id}`;
      return { retailer, owner, dsa, dsm, finance, shopId: shop.id, shopName, premiseName, phone };
    });
  } finally {
    await db.end();
  }
}

/** B9: the retailer's newest premise order, and its stock credit lines and attribution. */
export async function premiseState(retailerId: string): Promise<{ orderId: string | null; credits: string[]; attribution: string | null }> {
  const db = sql();
  try {
    const [o] = await db<{ id: string }[]>`
      select id from public.orders where premise_retailer_id = ${retailerId} order by created_at desc limit 1`;
    if (!o) return { orderId: null, credits: [], attribution: null };
    const credits = await db<{ line: string }[]>`
      select kind || ':' || amount as line from public.shop_stock_credits where order_id = ${o.id} order by kind`;
    const [a] = await db<{ status: string }[]>`select status from public.premise_sales_attributions where order_id = ${o.id}`;
    return { orderId: o.id, credits: credits.map((c) => c.line), attribution: a?.status ?? null };
  } finally {
    await db.end();
  }
}

/** B9 (Redmi 1.7): how many orders the retailer has placed. */
export async function premiseOrderCount(retailerId: string): Promise<number> {
  const db = sql();
  try {
    const [r] = await db<{ n: number }[]>`select count(*)::int as n from public.orders where premise_retailer_id = ${retailerId}`;
    return r.n;
  } finally {
    await db.end();
  }
}

/** B9: Finance's clearance of a premise order, as approve_trade_order_payment would (a fixture). */
export async function clearPremiseOrder(orderId: string, financeId: string): Promise<void> {
  const db = sql();
  try {
    await db`insert into public.trade_payment_clearances (order_id, tenant_id, transfer_reference, amount, cleared_by)
             select o.id, o.tenant_id, ${"PW-B9-" + randomUUID().slice(0, 8).toUpperCase()}, o.total_amount, ${financeId}
               from public.orders o where o.id = ${orderId}`;
  } finally {
    await db.end();
  }
}
