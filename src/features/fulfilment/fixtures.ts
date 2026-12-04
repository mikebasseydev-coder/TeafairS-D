// Made-up Deliveries data for the gallery (B5b): references and totals only,
// as the live read returns them. No buyer, no address, no code.
import type { FulfilmentQueue } from "./services/fulfilment-reply";

const ago = (now: number, min: number) => new Date(now - min * 60_000).toISOString();

export function queueFixture(now: number): FulfilmentQueue {
  return {
    can_dispatch: true,
    to_dispatch: [
      { order_id: "0b5b0000-0000-4000-8000-000000000001", public_reference: "TF-K7M2QX", total_amount: "12750.00", line_count: 3, placed_at: ago(now, 95) },
      { order_id: "0b5b0000-0000-4000-8000-000000000002", public_reference: "TF-P4D9RW", total_amount: "5750.00", line_count: 1, placed_at: ago(now, 40) },
    ],
    out_for_delivery: [
      {
        order_id: "0b5b0000-0000-4000-8000-000000000003",
        public_reference: "TF-B3N8TZ",
        total_amount: "8750.00",
        dispatched_at: ago(now, 180),
        has_tracking: true,
        code_sent: true,
        resends_today: 0,
        locked_until: null,
        needs_zsm: false,
        delivered_via: "FIELD_STAFF",
      },
      {
        order_id: "0b5b0000-0000-4000-8000-000000000004",
        public_reference: "TF-H6C2LV",
        total_amount: "4000.00",
        dispatched_at: ago(now, 60),
        has_tracking: false,
        code_sent: false,
        resends_today: 1,
        locked_until: null,
        needs_zsm: false,
        delivered_via: "FIELD_STAFF",
      },
    ],
  };
}

/** The same orders, one of them locked after five wrong codes. */
export function lockedFixture(now: number): FulfilmentQueue {
  const q = queueFixture(now);
  q.out_for_delivery[0] = { ...q.out_for_delivery[0], locked_until: new Date(now + 22 * 60_000).toISOString() };
  return q;
}
