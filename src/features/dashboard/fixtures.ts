// Fixture figures for the dashboard preview. No RPC backs this screen yet:
// `get_field_manager_dashboard(p_bucket)` waits on the B4 plan
// (docs/superpowers/plans/2026-12-02-b4-dashboard-design.md). The shape
// mirrors the one reply that plan proposes, one slice per tile.
import type { SemanticTone } from "@/shared/tokens";

export type Bucket = "today" | "7d" | "30d";

export const BUCKETS: { key: Bucket; label: string; previous: string }[] = [
  { key: "today", label: "Today", previous: "yesterday" },
  { key: "7d", label: "7 days", previous: "the previous 7 days" },
  { key: "30d", label: "30 days", previous: "the previous 30 days" },
];

export type PipelineStage = { key: string; label: string; count: number; tone: SemanticTone };

export type RecentOrder = { ref: string; area: string; amount: number; status: { tone: SemanticTone; label: string } };

export type DashboardFixture = {
  sales: { total: number; orders: number; deltaPct: number; current: number[]; previous: number[]; ticks: string[] };
  delivered: { count: number; of: number };
  awaitingDispatch: { count: number; overdue: number };
  pipeline: PipelineStage[];
  lowStock: number;
  waitingOnYou: number;
  openTickets: number;
  team: { active: number; invited: number };
  recent: RecentOrder[];
};

const RECENT: RecentOrder[] = [
  { ref: "ORD-24817", area: "Allen Avenue, Ikeja", amount: 186_400, status: { tone: "info", label: "In transit" } },
  { ref: "ORD-24816", area: "Opebi Road, Ikeja", amount: 92_750, status: { tone: "success", label: "Delivered" } },
  { ref: "ORD-24812", area: "Toyin Street, Ikeja", amount: 48_000, status: { tone: "warning", label: "Paid, not dispatched" } },
  { ref: "ORD-24809", area: "Awolowo Way, Ikeja", amount: 311_200, status: { tone: "success", label: "Delivered" } },
];

const pipeline = (pending: number, paid: number, transit: number, delivered: number, cancelled: number): PipelineStage[] => [
  { key: "pending", label: "Pending", count: pending, tone: "pending" },
  { key: "paid", label: "Paid", count: paid, tone: "warning" },
  { key: "transit", label: "In transit", count: transit, tone: "info" },
  { key: "delivered", label: "Delivered", count: delivered, tone: "success" },
  { key: "cancelled", label: "Cancelled", count: cancelled, tone: "neutral" },
];

export const FIXTURES: Record<Bucket, DashboardFixture> = {
  today: {
    sales: {
      total: 1_284_600,
      orders: 37,
      deltaPct: 8,
      current: [0, 42, 118, 260, 410, 655, 840, 1010, 1180, 1284],
      previous: [0, 60, 140, 230, 380, 560, 700, 880, 1050, 1190],
      ticks: ["08", "10", "12", "14", "16", "18"],
    },
    delivered: { count: 21, of: 37 },
    awaitingDispatch: { count: 3, overdue: 1 },
    pipeline: pipeline(4, 3, 9, 21, 0),
    lowStock: 2,
    waitingOnYou: 5,
    openTickets: 2,
    team: { active: 14, invited: 2 },
    recent: RECENT,
  },
  "7d": {
    sales: {
      total: 8_912_300,
      orders: 246,
      deltaPct: 12,
      current: [1020, 1180, 1340, 1210, 1460, 1390, 1312],
      previous: [980, 1100, 1060, 1250, 1180, 1120, 1270],
      ticks: ["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"],
    },
    delivered: { count: 214, of: 246 },
    awaitingDispatch: { count: 3, overdue: 1 },
    pipeline: pipeline(9, 3, 20, 214, 4),
    lowStock: 2,
    waitingOnYou: 5,
    openTickets: 6,
    team: { active: 14, invited: 2 },
    recent: RECENT,
  },
  "30d": {
    sales: {
      total: 36_480_900,
      orders: 1_018,
      deltaPct: -4,
      current: [7900, 8650, 8120, 8912],
      previous: [8400, 9100, 9050, 8930],
      ticks: ["Wk 1", "Wk 2", "Wk 3", "Wk 4"],
    },
    delivered: { count: 961, of: 1_018 },
    awaitingDispatch: { count: 3, overdue: 1 },
    pipeline: pipeline(12, 3, 20, 961, 22),
    lowStock: 2,
    waitingOnYou: 5,
    openTickets: 11,
    team: { active: 14, invited: 2 },
    recent: RECENT,
  },
};
