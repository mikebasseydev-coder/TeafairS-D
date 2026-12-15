// The persona guides (user, 2026-12-15): for every tenant role, how they sign
// in, who they report to, who they are responsible for, their workflow in
// the app, the compliance and privacy guardrails, and a sandbox practice
// task. One source: the Account → Training guide screen reads it, and the
// 60–90 s onboarding video scripts in docs/onboarding-scripts/ are generated
// from it (script-doc.ts; a unit test fails when they drift apart).
//
// Facts only from the shipped slices: sign-in (B8a), the shells (B3, B9),
// the payment gates (B8c, B8d), pickups and credit (B9), Monvelo (A6, B7).
import type { TenantRole } from "@/shared/tokens";

export type AuthMode = "PASSWORD_PIN" | "EMAIL_CODE_PIN";

export type SandboxOption = { label: string; correct: boolean; feedback: string };
export type SandboxStep = { prompt: string; options: SandboxOption[] };

export type Persona = {
  role: TenantRole;
  title: string;
  /** One line: what this person does for the brand. */
  summary: string;
  auth: AuthMode;
  upline: string;
  downline: string;
  /** In app order; each starts with the tab or button the person taps. */
  workflow: string[];
  guardrails: string[];
  sandbox: { title: string; steps: SandboxStep[] };
};

export const AUTH_WORDS: Record<AuthMode, { title: string; detail: string }> = {
  PASSWORD_PIN: {
    title: "Email and password, then your 4-digit PIN",
    detail:
      "Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone.",
  },
  EMAIL_CODE_PIN: {
    title: "A 6-digit code by email, then your 4-digit PIN",
    detail:
      "Type your email and Teafair sends a 6-digit sign-in code to it; no password. Then your 4-digit PIN unlocks the app on this phone. Never share either with anyone, Teafair staff included.",
  },
};

export const SANDBOX_BANNER = "SANDBOX — NO LIVE STOCK OR MONEY MOVED";

/** Every persona's shared rules, shown after their own. */
export const COMMON_GUARDRAILS = [
  "Your PIN and sign-in codes are yours alone: Teafair never asks for them.",
  "Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it.",
  "Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused.",
];

const yes = (label: string, feedback: string): SandboxOption => ({ label, correct: true, feedback });
const no = (label: string, feedback: string): SandboxOption => ({ label, correct: false, feedback });

export const PERSONAS: Record<TenantRole, Persona> = {
  PREMISE_RETAILER: {
    role: "PREMISE_RETAILER",
    title: "Premise retailer",
    summary: "You sell at a premise (a kiosk, mall, school or office) without holding stock, and book each order for your customers.",
    auth: "PASSWORD_PIN",
    upline: "Your Direct Sales Agent (DSA), who registered your premise and paired it with nearby shops.",
    downline: "No team. Your customers are served in person; their phone numbers never enter the app.",
    workflow: [
      "Today: check your premise, your DSA and your earnings (pending until each code is verified).",
      "Book: choose how the goods reach you: a paired shop's shelf, the stockist depot, or a dispatch to your premise.",
      "Book: add whole packs at the wholesale price and place the order; with no signal it waits on the phone and sends itself.",
      "Pay Teafair by bank transfer with the TR- reference shown on the order; Finance clears it before anything moves.",
      "Orders: when it is ready, the 6-digit pickup code arrives in your email; read it aloud at the counter or to the driver.",
      "Account: keep your payout details (phone, BVN, bank) current for your commission.",
    ],
    guardrails: [
      "Customers pay Teafair directly by bank transfer; never collect cash on Teafair's behalf.",
      "Read a pickup code aloud only at the hand-over; never send it ahead by chat.",
      "Monvelo credit is not offered on your own orders.",
    ],
    sandbox: {
      title: "Book a practice shop pickup",
      steps: [
        {
          prompt: "A customer wants 3 bottles today and your paired shop has them. How should the order reach you?",
          options: [
            yes("Nearby shop pickup", "Right: the paired shop hands it over from its shelf."),
            no("Direct dispatch to my premise", "That works, but it takes longer than a paired shop that already has the stock."),
          ],
        },
        {
          prompt: "How is the practice order paid?",
          options: [
            yes("Bank transfer to Teafair with the TR- reference", "Right: Finance matches the reference and clears the order."),
            no("Cash to the shop owner", "No: customers pay Teafair directly; the shop owner never takes the money."),
          ],
        },
        {
          prompt: "At the counter the shop owner asks for the pickup code.",
          options: [
            yes("Read the 6-digit code from my email aloud", "Right: the owner types it, and only then is the order complete."),
            no("Send it to the owner on WhatsApp beforehand", "No: a code shared early can be used by someone else."),
          ],
        },
      ],
    },
  },
  RETAIL_SHOP_OWNER: {
    role: "RETAIL_SHOP_OWNER",
    title: "Shop owner",
    summary: "You run a registered retail shop: restock it, receive deliveries, and hand over pickups for paired premise retailers.",
    auth: "EMAIL_CODE_PIN",
    upline: "The Area Sales Agent (ASA) of your shop's area, else the territory's Territory Manager (TM); they are accountable for your orders.",
    downline: "No team. Premise retailers paired with your shop collect their customers' orders from your shelf.",
    workflow: [
      "Restock: see what is on the way and buy again from your past orders.",
      "Restock → Browse: order whole packs for your shop and pay by bank transfer, or by Monvelo once you have consented.",
      "When a delivery arrives, read the 6-digit code from your email to the driver; it completes the delivery.",
      "Pickups: when Finance has cleared a premise order, put it on the counter, then type the code the collector reads out.",
      "Pickups: your stock credit (the full wholesale value plus the handling fee) appears once the code is verified; use it on your next restock.",
    ],
    guardrails: [
      "Hand goods over only after the collector's code is accepted.",
      "Never give a delivery code to anyone but the driver at your door.",
      "Monvelo needs your own consent in the app; nobody can give it for you.",
    ],
    sandbox: {
      title: "Hand over a practice pickup",
      steps: [
        {
          prompt: "A pickup shows \"Awaiting Finance\". A collector is at your counter. What do you do?",
          options: [
            yes("Wait: nothing is handed over before Finance clears it", "Right: the app will not let it go before the transfer is cleared."),
            no("Hand it over and settle later", "No: the goods would leave unpaid, and no credit would be earned."),
          ],
        },
        {
          prompt: "It is cleared and on the counter. The collector reads out a code.",
          options: [
            yes("Type it under the pickup and confirm", "Right: your credit is earned the moment it is accepted."),
            no("Write it down and confirm tomorrow", "No: confirm at the hand-over, so the record matches the goods."),
          ],
        },
        {
          prompt: "Where does your stock credit go?",
          options: [
            yes("Towards my next bank transfer restock", "Right: it covers all or part of the next order."),
            no("Paid out in cash", "No: it is stock credit, redeemed on your own restock."),
          ],
        },
      ],
    },
  },
  POS_AGENT: {
    role: "POS_AGENT",
    title: "POS agent",
    summary: "You run a POS business; as a Monvelo partner you fund shop orders and are repaid with a rebate.",
    auth: "EMAIL_CODE_PIN",
    upline: "Teafair's Monvelo operations team, and the field agent (ZSA or ASA) who recruited you.",
    downline: "No team. You serve the shops near you; their owners confirm each delivery and repayment with their own codes.",
    workflow: [
      "Codes and Lookup: answer a shop's question about an order with its code; no customer details are shown.",
      "Fundings: claim a request you can fund, then pay Teafair by bank transfer from your registered account.",
      "The shop owner confirms delivery with their emailed code; your repayment clock starts then.",
      "Repayments: record what the shop repaid; the owner confirms it with their code.",
      "Restock (if you also own a registered shop): order for your shop like any shop owner.",
    ],
    guardrails: [
      "Fund only from the bank account registered with Teafair; another payer is flagged and refunded.",
      "Never ask a shop owner for their code before the goods or the money change hands.",
      "Your exposure has a ceiling; the app refuses a claim above it.",
    ],
    sandbox: {
      title: "Fund a practice request",
      steps: [
        {
          prompt: "You claimed a request. How do you fund it?",
          options: [
            yes("Bank transfer from my registered account", "Right: the sender's name and account must match your registration."),
            no("Transfer from a friend's account", "No: a mismatched payer is flagged and the funding refunded."),
          ],
        },
        {
          prompt: "The goods are delivered. Who confirms it?",
          options: [
            yes("The shop owner, with their emailed code", "Right: the owner reads it out to whoever delivers."),
            no("I mark it delivered myself", "No: delivery needs the owner's code."),
          ],
        },
      ],
    },
  },
  DSA: {
    role: "DSA",
    title: "Direct Sales Agent",
    summary: "You recruit and look after premise retailers in your territory, and pair them with nearby shops.",
    auth: "PASSWORD_PIN",
    upline: "Your Direct Sales Manager (DSM).",
    downline: "The premise retailers you registered.",
    workflow: [
      "Home: your retailers, their orders and your commission at a glance.",
      "Retailers: register a premise retailer by their verified email, premise name, kind and address.",
      "Retailers: pair each retailer with nearby verified shops so they can book shop pickups.",
      "Orders: follow each retailer's order from Finance to the code; your commission is earned when the code is verified.",
      "Account: keep your payout details current.",
    ],
    guardrails: [
      "Register only a person you have met at their premise, by their own verified email.",
      "Pair a shop only with its owner's agreement; ending a pairing needs a reason.",
      "Never collect money from a retailer: they pay Teafair by bank transfer.",
    ],
    sandbox: {
      title: "Register and pair a practice retailer",
      steps: [
        {
          prompt: "A kiosk owner wants to join. What do you need?",
          options: [
            yes("Their verified email, premise name, kind and address", "Right: they get an invitation and sign in with a password."),
            no("Their phone number only", "No: sign-in is by a verified email."),
          ],
        },
        {
          prompt: "Which shop can you pair with the kiosk?",
          options: [
            yes("A shop in your territory whose owner is active", "Right: that owner hands over the kiosk's pickups."),
            no("Any shop in the state", "No: only shops in your territory."),
          ],
        },
      ],
    },
  },
  DSM: {
    role: "DSM",
    title: "Direct Sales Manager",
    summary: "You lead the direct sales channel in your territory: the DSAs and, through them, the premise retailers.",
    auth: "PASSWORD_PIN",
    upline: "The Territory Manager (TM) of your territory.",
    downline: "Your Direct Sales Agents (DSAs) and their premise retailers.",
    workflow: [
      "Home: the direct sales dashboard for your channel.",
      "Retailers: register a retailer for one of your DSAs, or move a retailer to another DSA.",
      "Orders: every premise order in your channel, with its stage.",
      "Chat: your team's room.",
    ],
    guardrails: [
      "Move a retailer only between DSAs of your own team.",
      "Commission rates are set by a governed decision, never by hand.",
    ],
    sandbox: {
      title: "Reassign a practice retailer",
      steps: [
        {
          prompt: "A DSA leaves. What happens to their retailers?",
          options: [
            yes("Reassign each to another DSA of my team", "Right: the retailer keeps its premise and pairings."),
            no("Delete the retailers", "No: they keep trading; only their DSA changes."),
          ],
        },
      ],
    },
  },
  ZSA: {
    role: "ZSA",
    title: "Zonal Sales Agent",
    summary: "You sell to shops across your zone, place their orders and enrol them in Monvelo.",
    auth: "PASSWORD_PIN",
    upline: "The Zonal Sales Manager (ZSM) of your zone.",
    downline: "The shops of your zone and the Monvelo partners you recruit.",
    workflow: [
      "Today: your route, orders today, shops covered, holds to decide and what is waiting to send.",
      "Shops → Order: pick the shop, add whole packs, choose bank transfer or Monvelo, and submit; it queues with no signal.",
      "Monvelo: decide holds within 15 minutes and follow the partners in your zone.",
      "Account: keep your payout details current.",
    ],
    guardrails: [
      "Enrol a shop in Monvelo only with the owner's own emailed code.",
      "Never decide a hold on a request you raised yourself.",
    ],
    sandbox: {
      title: "Place a practice order offline",
      steps: [
        {
          prompt: "You are in a market with no signal. The shop wants 2 cartons.",
          options: [
            yes("Place it: it waits in the queue and sends once", "Right: the key made now stops a double order."),
            no("Write it on paper and type it later", "No need: the queue keeps it safely."),
          ],
        },
      ],
    },
  },
  ASA: {
    role: "ASA",
    title: "Area Sales Agent",
    summary: "You sell to the shops of your area, place their orders and look after their Monvelo credit.",
    auth: "PASSWORD_PIN",
    upline: "The Territory Manager (TM) of your territory.",
    downline: "The shops of your area and the Monvelo partners there.",
    workflow: [
      "Today: your route, orders today, shops covered, holds to decide and what is waiting to send.",
      "Shops → Order: build the order in whole packs and submit; it queues with no signal.",
      "Monvelo: decide holds in your area within 15 minutes.",
      "Account: your Action inbox, payout details, PIN and theme.",
    ],
    guardrails: [
      "Enrol a shop in Monvelo only with the owner's own emailed code.",
      "Never decide a hold on a request you raised yourself.",
    ],
    sandbox: {
      title: "Decide a practice hold",
      steps: [
        {
          prompt: "A partner's claim is held above the exposure cap. What do you need to allow it?",
          options: [
            yes("A reason of at least 10 characters", "Right: the allow is recorded with your reason."),
            no("Nothing: tap Allow", "No: every allow needs a written reason."),
          ],
        },
      ],
    },
  },
  TM: {
    role: "TM",
    title: "Territory Manager",
    summary: "You run a territory: its field team, its shops and its Monvelo approvals.",
    auth: "PASSWORD_PIN",
    upline: "The Zonal Sales Manager (ZSM) of your zone.",
    downline: "The ASAs and DSMs of your territory, and its shops.",
    workflow: [
      "Home: your territory's dashboard.",
      "Monvelo: approve requests above a shop's limit, and oversee your territory's financing (counts, never a partner's name).",
      "Home → Deliveries: dispatch and deliver web orders in your territory.",
      "Account: Action inbox, payout details and PIN.",
    ],
    guardrails: [
      "Approve credit above a limit only on the shop's record.",
      "You never see which partner funds a shop.",
    ],
    sandbox: {
      title: "Approve a practice request",
      steps: [
        {
          prompt: "A request is above the shop's limit and arrives after 15:00 for tomorrow.",
          options: [
            yes("It is closed: the cutoff is 15:00 the day before", "Right: the approval window closes with the order window."),
            no("Approve it anyway", "No: the app refuses it after the cutoff."),
          ],
        },
      ],
    },
  },
  ASM: {
    role: "ASM",
    title: "Area Sales Manager",
    summary: "You manage the field teams your ZSM assigns you, from the manager dashboard.",
    auth: "PASSWORD_PIN",
    upline: "The Zonal Sales Manager (ZSM).",
    downline: "The territories and field teams your ZSM assigns you.",
    workflow: [
      "Home: the field manager dashboard (orders, visits and approvals at a glance).",
      "Chat: your team and zone rooms.",
      "Team, Territories and Approvals open as their screens arrive; your ZSM assigns your scope.",
    ],
    guardrails: ["You have no Monvelo screen; credit questions go to the TM."],
    sandbox: {
      title: "Read a practice dashboard",
      steps: [
        {
          prompt: "A tile says \"Unavailable offline\". What does it mean?",
          options: [
            yes("The phone is offline, so no old figure is shown", "Right: figures come back when you reconnect."),
            no("Sales were zero", "No: offline figures are hidden, not zero."),
          ],
        },
      ],
    },
  },
  ZSM: {
    role: "ZSM",
    title: "Zonal Sales Manager",
    summary: "You are the Teafair official over one or more zones (states), across the brands you serve.",
    auth: "PASSWORD_PIN",
    upline: "A Teafair platform administrator, who appoints you and sets your zones.",
    downline: "The TMs, ASMs, ZSAs, ASAs and stockists of your zones.",
    workflow: [
      "Home: your zones' dashboard (orders, visits and approvals at a glance).",
      "Home → Deliveries: dispatch and deliver web orders in your zones.",
      "Account: the Action inbox (Monvelo holds you oversee, deliveries, tickets), the offline queue, payout details and PIN.",
      "Outside the app, through Teafair's admin: invite TMs, ASMs, ZSAs, ASAs and stockists in your zones, and review contact reports.",
    ],
    guardrails: [
      "Your powers cover only the zones you are assigned.",
      "Watch Monvelo holds; your field agents decide them unless none is eligible.",
    ],
    sandbox: {
      title: "Invite a practice team member",
      steps: [
        {
          prompt: "You cover two zones and invite a TM. What must the invitation name?",
          options: [
            yes("A territory in one of my zones", "Right: the TM belongs to that territory."),
            no("Nothing else", "No: with two zones the territory decides where they work."),
          ],
        },
      ],
    },
  },
  STOCKIST: {
    role: "STOCKIST",
    title: "Stockist",
    summary: "You run a consignment depot under an SLA: hold Teafair stock and fulfil released orders in your territory.",
    auth: "PASSWORD_PIN",
    upline: "The Logistics Manager (LM), who releases orders to you; Teafair's CSM agrees your SLA.",
    downline: "No team. You deliver to shops and hand over to premise retailers.",
    workflow: [
      "Today: what is waiting, in transit and the handling fees earned today.",
      "Orders: confirm a released order, or refuse it with a reason.",
      "Orders: dispatch it; the owner's 6-digit code goes to their email.",
      "In transit: \"Call shop\" shows the number just in time, and the call is recorded.",
      "At the door: type the code the owner reads out; your handling fee is earned on that delivery.",
      "Stock: your depot's stock, held and available.",
    ],
    guardrails: [
      "Ship only what Finance has cleared and the LM has released; the app refuses anything else.",
      "Never take money from a customer: they pay Teafair directly.",
      "Shrinkage beyond your SLA tolerance shows at the daily close of business.",
    ],
    sandbox: {
      title: "Dispatch a practice order",
      steps: [
        {
          prompt: "An order is paid but shows \"Awaiting logistics\".",
          options: [
            yes("Wait for the LM's release", "Right: both gates must be open before you ship."),
            no("Ship it, the money is in", "No: the LM's release is the second gate."),
          ],
        },
        {
          prompt: "At the shop the owner reads you a code.",
          options: [
            yes("Type it to complete the delivery", "Right: that verifies the delivery and accrues your fee."),
            no("Skip it, the owner signed paper", "No: only the code completes a delivery."),
          ],
        },
      ],
    },
  },
  LOGISTICS_MANAGER: {
    role: "LOGISTICS_MANAGER",
    title: "Logistics Manager",
    summary: "You run the Central and Regional warehouses and release stock to the stockist depots.",
    auth: "PASSWORD_PIN",
    upline: "Teafair's Client Service Manager (CSM) for the brand.",
    downline: "The stockists running the brand's depots.",
    workflow: [
      "Today: warehouse orders, deliveries and stock at a glance.",
      "Orders: confirm and dispatch cleared bank transfer orders from the warehouse.",
      "Stock → Stockists: release cleared depot orders to their stockist.",
      "Stock → Close of business: run and sign off each depot's daily reconciliation; a variance needs a note.",
      "Deliveries: web orders' dispatch and delivery.",
    ],
    guardrails: [
      "You never clear a payment; Finance does. You never release your own order.",
      "Sign off a variance only with a note that explains it.",
    ],
    sandbox: {
      title: "Release and close a practice day",
      steps: [
        {
          prompt: "A depot order is not yet cleared by Finance. Can you release it?",
          options: [
            yes("No: release only after Finance clears it", "Right: the release waits for the payment gate."),
            no("Yes, Finance will catch up", "No: the app refuses a release before clearance."),
          ],
        },
        {
          prompt: "Yesterday's close shows shrinkage over tolerance.",
          options: [
            yes("Investigate, then sign off with a note", "Right: the note is part of the record Finance reads."),
            no("Sign off without a note", "No: a variance needs a note of at least 10 characters."),
          ],
        },
      ],
    },
  },
  FINANCE_OFFICER: {
    role: "FINANCE_OFFICER",
    title: "Finance officer",
    summary: "You clear bank transfers so paid orders can move, and read each depot's daily close.",
    auth: "PASSWORD_PIN",
    upline: "The brand's TENANT_ADMIN; Teafair's CSM appoints you.",
    downline: "No team.",
    workflow: [
      "Transfers: each order waiting with its TR- reference and the amount to pay (less any shop credit).",
      "Clear an order with the bank's own transfer reference once the money is in the account.",
      "Close of business: read each depot's reconciliation and its variances.",
    ],
    guardrails: [
      "Clear only against the bank statement; a reference clears one order only.",
      "Never clear an order you placed or sold.",
    ],
    sandbox: {
      title: "Clear a practice transfer",
      steps: [
        {
          prompt: "An order for ₦12,000 waits. The statement shows ₦12,000 with reference GTB-0001.",
          options: [
            yes("Clear it with GTB-0001", "Right: the order can now move."),
            no("Clear it with the order's TR- reference", "No: use the bank's own reference from the statement."),
          ],
        },
      ],
    },
  },
  TENANT_ADMIN: {
    role: "TENANT_ADMIN",
    title: "Tenant admin",
    summary: "You are the brand's own login: you watch the business and clear transfers, and Teafair runs the field for you.",
    auth: "PASSWORD_PIN",
    upline: "Your brand's leadership; Teafair's CSM represents your brand day to day.",
    downline: "Your Finance officers.",
    workflow: [
      "Summary: the brand's figures.",
      "Monvelo: the financing portfolio (never a lender's name).",
      "Transfers: clear bank transfers, like Finance.",
      "Stockists: the depots' live stock and their daily close.",
    ],
    guardrails: [
      "You read; agreements (prices, terms, commission rates) change only through a decision your CSM records.",
      "Commission rates change only by a governed decision: meeting, ZSM approval and written instruction.",
    ],
    sandbox: {
      title: "Request a practice rate change",
      steps: [
        {
          prompt: "You want the retailer commission at 6%. What do you do?",
          options: [
            yes("Agree it at a meeting; the CSM records the governed change", "Right: the ZSM's approval and your written instruction are cited."),
            no("Edit the rate in the app", "No: no screen edits a rate."),
          ],
        },
      ],
    },
  },
  CLIENT_SERVICE_MANAGER: {
    role: "CLIENT_SERVICE_MANAGER",
    title: "Client Service Manager",
    summary: "You represent a brand inside Teafair: you record its decisions and appoint its office staff.",
    auth: "PASSWORD_PIN",
    upline: "A Teafair platform administrator.",
    downline: "The brand's Logistics Managers, Finance officers and TENANT_ADMIN.",
    workflow: [
      "Summary and Monvelo: in the app, the brand's figures and financing portfolio (read only).",
      "Outside the app, through Teafair's admin: record each meeting as a contact report; a decision is citable once a ZSM reviewed it and the signed copy is uploaded.",
      "Outside the app: apply governed changes (terms, SLAs, commission rates) citing those decisions.",
    ],
    guardrails: [
      "Every agreement cites a recorded decision: no backdoors.",
      "A commission rate change needs six references of at least 10 characters.",
    ],
    sandbox: {
      title: "Record a practice decision",
      steps: [
        {
          prompt: "The brand agreed new rates on a call. Can you apply them now?",
          options: [
            yes("After the meeting reference, ZSM approval and written instruction are in hand", "Right: the change records all six references."),
            no("Yes, the call is enough", "No: a governed change needs its references."),
          ],
        },
      ],
    },
  },
};

/** The order the onboarding scripts are listed in. */
export const SCRIPT_ORDER: TenantRole[] = [
  "PREMISE_RETAILER",
  "RETAIL_SHOP_OWNER",
  "POS_AGENT",
  "DSA",
  "ASA",
  "DSM",
  "ASM",
  "ZSM",
  "STOCKIST",
  "LOGISTICS_MANAGER",
  "FINANCE_OFFICER",
  "TENANT_ADMIN",
  "ZSA",
  "TM",
  "CLIENT_SERVICE_MANAGER",
];

export function personaFor(role: TenantRole | null | undefined): Persona | null {
  return role ? PERSONAS[role] : null;
}
