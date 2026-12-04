// Made-up chat for the gallery samples and the unit tests: names only,
// never a phone or an email.
import type { ChatInbox, ChatThread } from "./services/chat-reply";

const at = (minutesAgo: number, now: number) => new Date(now - minutesAgo * 60_000).toISOString();

export function inboxFixture(now: number): ChatInbox {
  return {
    channels: [
      { channel_id: "c0000000-0000-4000-8000-000000000001", kind: "TERRITORY", title: "Ikeja territory", can_post: true, last_message_at: at(4, now), unread: 3 },
      { channel_id: "c0000000-0000-4000-8000-000000000002", kind: "ZONE", title: "Lagos zone", can_post: true, last_message_at: at(90, now), unread: 0 },
      { channel_id: "c0000000-0000-4000-8000-000000000003", kind: "ANNOUNCEMENT", title: "Announcements", can_post: false, last_message_at: at(60 * 30, now), unread: 1 },
      { channel_id: "c0000000-0000-4000-8000-000000000004", kind: "DIRECT", title: "Ngozi Adebayo-Okonkwo", can_post: true, last_message_at: null, unread: 0 },
    ],
  };
}

export function threadFixture(now: number, canPost = true): ChatThread {
  return {
    channel_id: "c0000000-0000-4000-8000-000000000001",
    can_post: canPost,
    read_up_to: at(10, now),
    messages: [
      { id: "a0000000-0000-4000-8000-000000000001", mine: false, sender: "Dayo Adeyemi", body: "Stock came in at the Allen depot. Purerigin 200ml, four cartons.", hidden: false, created_at: at(42, now) },
      { id: "a0000000-0000-4000-8000-000000000002", mine: true, sender: "You", body: "Thanks. I'll move two cartons to Ogba this afternoon.", hidden: false, created_at: at(30, now) },
      { id: "a0000000-0000-4000-8000-000000000003", mine: false, sender: "Ada Bello", body: null, hidden: true, created_at: at(12, now) },
      { id: "a0000000-0000-4000-8000-000000000004", mine: false, sender: "Ada Bello", body: "Mama Chika's shop asked for the 100ml again. Can someone visit before Friday?", hidden: false, created_at: at(4, now) },
    ],
  };
}
