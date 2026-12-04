// The chat reads' replies (B5, migration 20261207120000): parsed, keeping
// only what the screens show. A room's title and a sender's name, never a
// phone or an email, never a profile id.
import { z } from "zod";

/** The roles A4 gives chat (post_chat_message, my_chat_channel_ids). */
export const CHAT_ROLES = ["ZSM", "TM", "ASM", "DSM", "DSA"] as const;

export const CHANNEL_KINDS = ["TERRITORY", "ZONE", "ANNOUNCEMENT", "DIRECT"] as const;
export type ChannelKind = (typeof CHANNEL_KINDS)[number];

export const KIND_WORDS: Record<ChannelKind, string> = {
  TERRITORY: "Territory room",
  ZONE: "Zone room",
  ANNOUNCEMENT: "Announcements",
  DIRECT: "Direct message",
};

const Channel = z.object({
  channel_id: z.string().uuid(),
  kind: z.enum(CHANNEL_KINDS),
  title: z.string(),
  can_post: z.boolean(),
  last_message_at: z.string().nullable(),
  unread: z.number().int().nonnegative(),
});
export type ChatChannel = z.infer<typeof Channel>;

const Inbox = z.object({ channels: z.array(Channel) });
export type ChatInbox = z.infer<typeof Inbox>;

const Message = z.object({
  id: z.string().uuid(),
  mine: z.boolean(),
  sender: z.string(),
  body: z.string().nullable(),
  hidden: z.boolean(),
  created_at: z.string(),
});
export type ChatMessage = z.infer<typeof Message>;

const Thread = z.object({
  channel_id: z.string().uuid(),
  can_post: z.boolean(),
  read_up_to: z.string().nullable(),
  messages: z.array(Message),
});
export type ChatThread = z.infer<typeof Thread>;

/** Throws on a reply of the wrong shape: the read then shows its error. */
export const parseInbox = (raw: unknown): ChatInbox => Inbox.parse(raw);
export const parseThread = (raw: unknown): ChatThread => Thread.parse(raw);

export const MAX_BODY = 2000;
