// The account's reads and writes (B6). Reads go live through
// get_manager_account and get_my_inbox (the active tenant only). Marking
// read goes through the offline queue (Spec B §8: queueable, like
// mark_chat_read), so its key is made at enqueue and reused on every resend.
// The display name is online only, a fresh key per try: it is a profile
// change the person waits for.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { newIdempotencyKey } from "@/shared/network/idempotency";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { parseAccount, parseInbox, type Inbox, type ManagerAccount } from "./account-reply";

const MarkSchema = z.object({ p_ids: z.array(z.string().uuid()).min(1).max(200).nullable() });
registerQueueable({ kind: "rpc", operation: "mark_notifications_read", schema: MarkSchema });

function parsed<T>(r: Result<unknown>, parse: (raw: unknown) => T): Result<T> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

export async function readAccount(): Promise<Result<ManagerAccount>> {
  return parsed(await rpc("get_manager_account", {}), parseAccount);
}

export async function readInbox(): Promise<Result<Inbox>> {
  return parsed(await rpc("get_my_inbox", { p_limit: 50 }), parseInbox);
}

/** Queues a read mark: these rows, or every unread one in the active tenant (null). */
export function markRead(ids: string[] | null): string {
  return enqueue(
    "mark_notifications_read",
    { p_ids: ids },
    { label: ids ? (ids.length === 1 ? "Mark one update read" : `Mark ${ids.length} updates read`) : "Mark all updates read", group: "inbox-read" },
  );
}

export async function saveDisplayName(name: string): Promise<Result<{ full_name: string }>> {
  const r = await rpc("update_my_display_name", { p_idempotency_key: newIdempotencyKey(), p_full_name: name });
  return parsed(r, (raw) => z.object({ full_name: z.string() }).parse(raw));
}
