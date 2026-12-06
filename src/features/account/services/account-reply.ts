// The manager account and the Action Inbox (B6): the replies of
// get_manager_account and get_my_inbox, parsed strictly, and the words the
// screens show for them. Pure.
//
// Data minimisation: the account reply holds the person's own name and
// sign-in email, places by name and counts; the inbox holds fixed copy, a
// reference and an expiry. Neither ever carries a phone number (pgTAP 093),
// and nothing here is stored on the device.
import { z } from "zod";

/** The roles whose header Account button opens this screen (user, 2026-12-05). */
export const ACCOUNT_ROLES = ["ZSM", "TM", "ASA"] as const;
export type AccountRole = (typeof ACCOUNT_ROLES)[number];

export function hasAccountScreen(role: string | null | undefined): role is AccountRole {
  return !!role && (ACCOUNT_ROLES as readonly string[]).includes(role);
}

const n = z.number().int().nonnegative();

const accountShape = z.object({
  role: z.enum(ACCOUNT_ROLES),
  tenant: z.object({ name: z.string(), code: z.string() }),
  person: z.object({ full_name: z.string(), email: z.string().nullable() }),
  member_since: z.string(),
  scope: z.object({ kind: z.enum(["zones", "territory", "area"]), labels: z.array(z.string()), territories: n }),
  footprint: z.object({ shops: n, pos_agents: n, team: z.object({ active: n, invited: n }) }),
  inbox: z.object({ unread: n }),
});
export type ManagerAccount = z.infer<typeof accountShape>;

export function parseAccount(raw: unknown): ManagerAccount {
  return accountShape.parse(raw);
}

export const CATEGORIES = ["monvelo", "delivery", "support", "chat", "team", "other"] as const;
export type InboxCategory = (typeof CATEGORIES)[number];

const itemShape = z.object({
  id: z.string().uuid(),
  kind: z.string(),
  category: z.enum(CATEGORIES).catch("other"),
  title: z.string(),
  body: z.string().nullable(),
  created_at: z.string(),
  read: z.boolean(),
  reference: z.string().nullable(),
  expires_at: z.string().nullable(),
});
export type InboxItem = z.infer<typeof itemShape>;

const inboxShape = z.object({ unread: n, items: z.array(itemShape) });
export type Inbox = z.infer<typeof inboxShape>;

export function parseInbox(raw: unknown): Inbox {
  return inboxShape.parse(raw);
}

// ── words ───────────────────────────────────────────────────────────────

/** "Ekiti zone", "Ekiti and Ogun zones", "Ikeja territory", "Allen, Ikeja area". */
export function scopeWords(scope: ManagerAccount["scope"]): string {
  const l = scope.labels;
  if (l.length === 0) return scope.kind === "zones" ? "No zone assigned yet" : scope.kind === "territory" ? "No territory assigned yet" : "No area assigned yet";
  if (scope.kind === "zones") {
    const names = l.length === 1 ? l[0] : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
    return `${names} zone${l.length === 1 ? "" : "s"}`;
  }
  const word = scope.kind === "territory" ? "territory" : "area";
  const names = l.join(", ");
  // a place already named "... territory" is not "... territory territory"
  return names.toLowerCase().endsWith(` ${word}`) ? names : `${names} ${word}`;
}

/** The team cell's note: how much ground the team covers, and who has not joined yet. */
export function teamNote(a: ManagerAccount): string {
  const parts: string[] = [];
  if (a.scope.kind === "zones") parts.push(`${a.scope.territories} territor${a.scope.territories === 1 ? "y" : "ies"}`);
  else if (a.role === "ASA") parts.push("report to you");
  else parts.push("in your territory");
  if (a.footprint.team.invited) parts.push(`${a.footprint.team.invited} invited`);
  return parts.join(" · ");
}

export function shopsNote(a: ManagerAccount): string {
  return `${a.footprint.shops} shop${a.footprint.shops === 1 ? "" : "s"} · ${a.footprint.pos_agents} POS`;
}

/** "Member since Mar 2026", in Lagos. */
export function memberSince(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `Member since ${d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "Africa/Lagos" })}`;
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "4 Dec". */
export function whenWords(iso: string, now: number): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 172_800) return "Yesterday";
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });
}

/** "Decide by 14:05" while a hold's window is open; null otherwise. */
export function expiryWords(iso: string | null, now: number): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t) || t <= now) return null;
  return `Decide by ${new Date(t).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}`;
}

export const CATEGORY_WORDS: Record<InboxCategory, string> = {
  monvelo: "Monvelo",
  delivery: "Delivery",
  support: "Support",
  chat: "Chat",
  team: "Team",
  other: "Update",
};

/** The inbox's filter: the three the brief names, plus everything. */
export const FILTERS = [
  { key: "all", label: "All" },
  { key: "monvelo", label: "Monvelo" },
  { key: "delivery", label: "Deliveries" },
  { key: "support", label: "Support" },
] as const;
export type InboxFilter = (typeof FILTERS)[number]["key"];

export function filterItems(items: InboxItem[], f: InboxFilter): InboxItem[] {
  return f === "all" ? items : items.filter((i) => i.category === f);
}

/** The display name the database accepts: 2 to 80 characters, no digits or @ (update_my_display_name). */
export function nameRefusal(raw: string): string | null {
  const v = raw.trim().replace(/\s+/g, " ");
  if (v.length < 2 || v.length > 80) return "A name is 2 to 80 characters.";
  if (/[@0-9]/.test(v)) return "A name has no digits or @.";
  return null;
}
