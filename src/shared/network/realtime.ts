// Supabase Realtime, tenant-scoped (B5b, user ruling 2026-12-04: chat and
// tickets; B6 adds the Action Inbox). The publication carries chat_messages,
// chat_channels, support_tickets, support_messages and notifications; RLS
// decides who receives each event (a notification only its recipient).
// On top of that, every subscription here:
//   - names the active tenant, and filters on the server: a room's messages
//     by channel_id, a ticket's messages by ticket_id, everything else by
//     tenant_id (supabase/CLAUDE.md, A4: "Subscribe with channel_id=eq. and
//     tenant_id=eq. filters");
//   - drops on the client any row whose tenant_id is not that tenant;
//   - is closed on a tenant switch and on sign-out (the reset registry), so
//     nothing from TEAFAIR is heard while SUREACH is active.
// An event is a nudge to read again through the tenant-scoped reads, never
// data shown as it is: the payload is not trusted for display.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { registerReset } from "../storage/reset-registry";
import { log } from "../observability/log";
import { supabase } from "./supabase";

// B8d: trade_live_signals, a data-free nudge for the trade desks (Finance, the LM, the STOCKIST)
export const REALTIME_TABLES = ["chat_messages", "chat_channels", "support_tickets", "support_messages", "notifications", "trade_live_signals"] as const;
export type RealtimeTable = (typeof REALTIME_TABLES)[number];

/** The columns a table may be filtered on; tenant_id always works. */
const FILTER_COLUMNS: Record<RealtimeTable, readonly string[]> = {
  chat_messages: ["channel_id", "tenant_id"],
  chat_channels: ["tenant_id", "id"],
  support_tickets: ["tenant_id", "id"],
  support_messages: ["ticket_id", "tenant_id"],
  // B6: filtered on the recipient; the client still drops another tenant's row
  notifications: ["user_id", "tenant_id"],
  trade_live_signals: ["tenant_id"],
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type RealtimeChange = { table: RealtimeTable; event: "INSERT" | "UPDATE" | "DELETE"; id: string | null };

export type Subscription = {
  table: RealtimeTable;
  tenantId: string;
  /** Defaults to tenant_id = tenantId. */
  filter?: { column: string; value: string };
  onChange: (c: RealtimeChange) => void;
};

type Client = Pick<ReturnType<typeof supabase>, "channel" | "removeChannel">;

const open = new Map<string, { channel: RealtimeChannel; tenantId: string }>();
let seq = 0;
let client: () => Client = supabase;

/** Test-only: a fake client. */
export function __setRealtimeClientForTest(c: (() => Client) | null): void {
  client = c ?? supabase;
}

/** Only rows of the subscribed tenant pass; a row with no tenant never does. */
export function sameTenant(row: unknown, tenantId: string): boolean {
  return !!row && typeof row === "object" && (row as { tenant_id?: unknown }).tenant_id === tenantId;
}

/** Subscribes; returns the unsubscribe. Throws on a bad tenant, table or filter. */
export function subscribe(s: Subscription): () => void {
  if (!UUID.test(s.tenantId)) throw new Error("realtime needs the active tenant id");
  if (!REALTIME_TABLES.includes(s.table)) throw new Error(`${s.table} is not published to realtime`);
  const filter = s.filter ?? { column: "tenant_id", value: s.tenantId };
  if (!FILTER_COLUMNS[s.table].includes(filter.column) || !UUID.test(filter.value)) throw new Error("realtime filter must be a known column and a uuid");
  if (filter.column === "tenant_id" && filter.value !== s.tenantId) throw new Error("realtime never listens to another tenant");

  const name = `rt:${s.tenantId}:${s.table}:${filter.column}:${filter.value}:${++seq}`;
  const channel = client()
    .channel(name)
    .on(
      "postgres_changes" as never,
      { event: "*", schema: "public", table: s.table, filter: `${filter.column}=eq.${filter.value}` },
      (payload: { eventType: RealtimeChange["event"]; new: unknown; old: unknown }) => {
        const row = payload.eventType === "DELETE" ? payload.old : payload.new;
        // DELETE carries only the key unless the table has REPLICA IDENTITY FULL: nudge only for our tenant's rows
        if (!sameTenant(row, s.tenantId)) return;
        const id = (row as { id?: unknown }).id;
        s.onChange({ table: s.table, event: payload.eventType, id: typeof id === "string" ? id : null });
      },
    )
    .subscribe((status: string) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") log.info("realtime.degraded", { table: s.table, status });
    });
  open.set(name, { channel, tenantId: s.tenantId });
  return () => close(name);
}

function close(name: string): void {
  const entry = open.get(name);
  if (!entry) return;
  open.delete(name);
  void Promise.resolve(client().removeChannel(entry.channel)).catch(() => undefined);
}

/** Every open subscription; a tenant switch or sign-out closes them all. */
export function closeAllRealtime(): void {
  for (const name of [...open.keys()]) close(name);
}

export function openRealtimeCount(tenantId?: string): number {
  return tenantId ? [...open.values()].filter((e) => e.tenantId === tenantId).length : open.size;
}

registerReset("tenant", "network.realtime", closeAllRealtime);
registerReset("session", "network.realtime", closeAllRealtime);
