// Made-up accounts and updates for the gallery and the unit tests (B6).
// Names, places and references are invented; no phone number appears.
import type { Inbox, ManagerAccount } from "./services/account-reply";

export function accountFixture(role: ManagerAccount["role"] = "TM"): ManagerAccount {
  const scope: ManagerAccount["scope"] =
    role === "ZSM"
      ? { kind: "zones", labels: ["Lagos", "Ogun"], territories: 6 }
      : role === "TM"
        ? { kind: "territory", labels: ["Ikeja"], territories: 1 }
        : { kind: "area", labels: ["Allen, Ikeja"], territories: 1 };
  return {
    role,
    tenant: { name: "Teafair", code: "TEAFAIR" },
    person: { full_name: role === "ZSM" ? "Ngozi Adeyemi" : role === "TM" ? "Tunde Bakare" : "Amaka Eze", email: `${role.toLowerCase()}.sample@rtm.local` },
    member_since: "2026-03-14T09:00:00Z",
    scope,
    footprint:
      role === "ZSM"
        ? { shops: 214, pos_agents: 18, team: { active: 23, invited: 2 } }
        : role === "TM"
          ? { shops: 48, pos_agents: 5, team: { active: 7, invited: 1 } }
          : { shops: 48, pos_agents: 5, team: { active: 0, invited: 0 } },
    inbox: { unread: 3 },
  };
}

export function inboxFixture(now: number): Inbox {
  const ago = (min: number) => new Date(now - min * 60_000).toISOString();
  return {
    unread: 3,
    items: [
      {
        id: "b6f00000-0000-4000-8000-000000000001",
        kind: "MONVELO_HOLD",
        category: "monvelo",
        title: "Monvelo claim held for you",
        body: "Request MV-K7M2QXBA is blocked only by the exposure cap. Allow or decline it before the window closes.",
        created_at: ago(2),
        read: false,
        reference: "MV-K7M2QXBA",
        expires_at: new Date(now + 13 * 60_000).toISOString(),
      },
      {
        id: "b6f00000-0000-4000-8000-000000000002",
        kind: "DELIVERY_LOCKED",
        category: "delivery",
        title: "Delivery code locked",
        body: "Order TF-B3N8TZ needs a ZSM to resend its delivery code.",
        created_at: ago(26),
        read: false,
        reference: "TF-B3N8TZ",
        expires_at: null,
      },
      {
        id: "b6f00000-0000-4000-8000-000000000003",
        kind: "SUPPORT_TICKET_ACTIVITY",
        category: "support",
        title: "New support message",
        body: "Ticket TK-4H7QW2 needs a reply.",
        created_at: ago(95),
        read: false,
        reference: "TK-4H7QW2",
        expires_at: null,
      },
      {
        id: "b6f00000-0000-4000-8000-000000000004",
        kind: "WEB_ORDER_PAID",
        category: "delivery",
        title: "Web order paid",
        body: "Order TF-K7M2QX is paid and ready to ship.",
        created_at: ago(60 * 22),
        read: true,
        reference: "TF-K7M2QX",
        expires_at: null,
      },
      {
        id: "b6f00000-0000-4000-8000-000000000005",
        kind: "CHAT_MESSAGE",
        category: "chat",
        title: "New message",
        body: "You have a new message.",
        created_at: ago(60 * 30),
        read: true,
        reference: null,
        expires_at: null,
      },
    ],
  };
}
