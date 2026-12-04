// Chat's reads and writes (B5). Reads go live through the two B5 RPCs,
// which keep to the active tenant. Writes go through the offline queue
// (Spec B §8: chat posts and mark_chat_read are queueable): each message gets
// its idempotency key at enqueue and keeps it on every resend, and messages
// in one room form one chain, so they land in the order they were written.
import { z } from "zod";
import type { Result } from "@/shared/network/errors";
import { enqueue } from "@/shared/network/queue/engine";
import { registerQueueable } from "@/shared/network/queue/registry";
import { rpc } from "@/shared/network/rpc";
import { MAX_BODY, parseInbox, parseThread, type ChatInbox, type ChatThread } from "./chat-reply";

/** What post_chat_message takes, as the database checks it: trimmed, 1 to 2000 characters. */
export const PostSchema = z.object({
  p_channel_id: z.string().uuid(),
  p_body: z
    .string()
    .transform((s) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, ""))
    .pipe(z.string().min(1, "Write a message first.").max(MAX_BODY, `A message is at most ${MAX_BODY} characters.`)),
});
const ReadSchema = z.object({ p_channel_id: z.string().uuid(), p_read_up_to: z.string().datetime({ offset: true }) });

registerQueueable({ kind: "rpc", operation: "post_chat_message", schema: PostSchema });
registerQueueable({ kind: "rpc", operation: "mark_chat_read", schema: ReadSchema });

async function parsed<T>(r: Result<unknown>, parse: (raw: unknown) => T): Promise<Result<T>> {
  if (!r.ok) return r;
  try {
    return { ok: true, data: parse(r.data) };
  } catch {
    return { ok: false, error: { code: "BAD_REPLY", http: 0, message: "The reply could not be read.", details: null, class: "business", terminal: true } };
  }
}

export async function readInbox(): Promise<Result<ChatInbox>> {
  return parsed(await rpc("get_chat_inbox", {}), parseInbox);
}

export async function readThread(channelId: string): Promise<Result<ChatThread>> {
  return parsed(await rpc("get_chat_thread", { p_channel_id: channelId, p_limit: 50 }), parseThread);
}

export const chatGroup = (channelId: string) => `chat:${channelId}`;

/** Queues a message; throws the schema's words on an empty or too-long one. Returns its key. */
export function sendMessage(channel: { id: string; title: string }, body: string): string {
  const check = PostSchema.safeParse({ p_channel_id: channel.id, p_body: body });
  if (!check.success) throw new Error(check.error.issues[0]?.message ?? "This message cannot be sent.");
  const text = check.data.p_body;
  return enqueue(
    "post_chat_message",
    check.data,
    { label: `Message to ${channel.title}`, preview: text.length > 120 ? `${text.slice(0, 120).trimEnd()} (more)` : text, group: chatGroup(channel.id) },
  );
}

/** Queues "read up to here" for a room; its own chain, so it never waits on a message. */
export function markRead(channel: { id: string; title: string }, upTo: string): string {
  return enqueue("mark_chat_read", { p_channel_id: channel.id, p_read_up_to: upTo }, { label: `Read receipt for ${channel.title}`, group: `chat-read:${channel.id}` });
}
