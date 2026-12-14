// The words and layout of each tab (Spec B §4.1, §10). B3 builds the frames;
// each tab says plainly what arrives in it. Dashboards are Bento (the field
// manager's home, the agent's overview); queues and lists are list and detail.
import type { AgentTab, ShellTab } from "./shells";

export type TabLayout = "list" | "dashboard" | "summary";

export type TabCopy = {
  /** The tab bar label: one or two short words. */
  label: string;
  title: string;
  layout: TabLayout;
  /** What this tab will hold, said once in its empty state. */
  coming: string;
  /** The detail pane's prompt on a tablet. */
  detail?: string;
};

export const TAB_COPY: Record<ShellTab | AgentTab, TabCopy> = {
  home: { label: "Home", title: "Overview", layout: "dashboard", coming: "Your team's orders, visits and approvals at a glance." },
  team: { label: "Team", title: "Team", layout: "list", coming: "The people who report to you, and where they are today.", detail: "Select a person to see their day." },
  territories: { label: "Areas", title: "Territories", layout: "list", coming: "Your zones, territories and areas, with their shops.", detail: "Select a territory to see its shops." },
  approvals: { label: "Approvals", title: "Approvals", layout: "list", coming: "Requests waiting for your decision.", detail: "Select a request to decide it." },
  chat: { label: "Chat", title: "Chat", layout: "list", coming: "Messages with your team.", detail: "Select a conversation." },
  monvelo: { label: "Monvelo", title: "Monvelo", layout: "list", coming: "Trade financing: requests, holds and supply days.", detail: "Select a request to see its financing." },
  today: { label: "Today", title: "Today's route", layout: "list", coming: "The shops on your route today, in visiting order.", detail: "Select a shop to start the visit." },
  shops: { label: "Shops", title: "Shops", layout: "list", coming: "Your shops, their stock and their orders.", detail: "Select a shop to see it." },
  orders: { label: "Orders", title: "Orders", layout: "list", coming: "Orders you have taken, and where each one is.", detail: "Select an order to see its lines." },
  dispatch: { label: "Dispatch", title: "Dispatch queue", layout: "list", coming: "Orders ready to leave the warehouse.", detail: "Select an order to dispatch it." },
  deliveries: { label: "Deliveries", title: "Deliveries", layout: "list", coming: "Orders on the road and their delivery codes.", detail: "Select a delivery to confirm it." },
  pickups: { label: "Pickups", title: "Pickups and credit", layout: "list", coming: "Paired retailers' pickups from your shelf, and your stock credit.", detail: "Select a pickup to hand it over." },
  codes: { label: "Codes", title: "Referral codes", layout: "list", coming: "Your referral codes and what they have earned.", detail: "Select a code to see its orders." },
  lookup: { label: "Lookup", title: "Order lookup", layout: "list", coming: "Find an order by its reference to help a buyer.", detail: "Select an order to see it." },
  restock: { label: "Restock", title: "Restock", layout: "dashboard", coming: "Your orders on their way, what to buy again and your invoices." },
  stock: { label: "Stock", title: "Stock", layout: "list", coming: "What your depot or warehouse holds, and what is running low." },
  profile: { label: "Account", title: "Account", layout: "list", coming: "Your account, PIN and payout details." },
  transfers: { label: "Transfers", title: "Transfers to clear", layout: "list", coming: "Bank transfers waiting for Finance to clear them." },
  stockists: { label: "Stockists", title: "Stockist depots", layout: "list", coming: "Each stockist depot's consignment stock and its close of business." },
  cob: { label: "COB", title: "Close of business", layout: "list", coming: "Each depot's daily stock against cleared credits." },
  book: { label: "Book", title: "Book an order", layout: "list", coming: "Order for your premise: a nearby shop, the depot or a dispatch." },
  retailers: { label: "Retailers", title: "Retailers", layout: "list", coming: "Your premise retailers and the shops they collect from." },
  summary: { label: "Summary", title: "Summary", layout: "summary", coming: "Your work is in TeafairWeb, on a computer." },
  overview: { label: "Overview", title: "Overview", layout: "dashboard", coming: "Your exposure, pledges and reconciliation at a glance." },
  offers: { label: "Offers", title: "Offers", layout: "list", coming: "Financing offers open to you.", detail: "Select an offer to see its terms." },
  pledges: { label: "Pledges", title: "Pledges", layout: "list", coming: "The amounts you have pledged.", detail: "Select a pledge to see it." },
  fundings: { label: "Fundings", title: "Fundings", layout: "list", coming: "Orders you have funded, and their state.", detail: "Select a funding to see it." },
  repayments: { label: "Repayments", title: "Repayments", layout: "list", coming: "Repayments due to you and received.", detail: "Select a repayment to see it." },
};
