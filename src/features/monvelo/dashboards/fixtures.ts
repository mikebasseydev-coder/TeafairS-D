// Made-up figures for the gallery's B4b samples (never a real shop, person or
// lender). Shaped like the database replies, so they go through the same
// parsers as the live reads.
const today = "2026-12-03";
const next = "2026-12-04";

export const FIELD_FIXTURE = {
  role: "ASA",
  next_supply_date: next,
  order_cutoff_at: "2026-12-03T14:00:00Z",
  shops: { enrolled: 42, paired: 31, unpaired: 11 },
  nominations_open: 3,
  pipeline: [
    { status: "REQUESTED", count: 4, principal: "186000.00" },
    { status: "OFFERED", count: 2, principal: "96000.00" },
    { status: "HELD", count: 1, principal: "48000.00" },
    { status: "FUNDED", count: 6, principal: "312000.00" },
    { status: "DELIVERED", count: 9, principal: "441000.00" },
  ],
  pledged: [
    { supply_date: today, pledged: "900000.00", remaining: "214000.00" },
    { supply_date: next, pledged: "650000.00", remaining: "650000.00" },
  ],
  holds_awaiting_you: 1,
  my_recruits: [{ status: "ACTIVE" }, { status: "ACTIVE" }, { status: "PENDING" }],
  my_pairings_30d: { paired: 7, unpaired: 1 },
};

const portfolioBase = {
  days: 30,
  next_supply_date: next,
  pipeline: [
    { status: "REQUESTED", count: 6, principal: "264000.00" },
    { status: "AWAITING_APPROVAL", count: 1, principal: "120000.00" },
    // all nine open statuses, the longest Open requests tile (Redmi check 2026-12-03)
    { status: "OFFERED", count: 3, principal: "144000.00" },
    { status: "HELD", count: 1, principal: "48000.00" },
    { status: "CLAIMED", count: 2, principal: "96000.00" },
    { status: "FUNDED", count: 11, principal: "538000.00" },
    { status: "DELIVERED", count: 23, principal: "1104000.00" },
    { status: "DEFAULTED_WITH_LATE_CHARGE", count: 2, principal: "96000.00" },
    { status: "REFUND_DUE", count: 1, principal: "48000.00" },
  ],
  overdue: { count: 2, outstanding: "101000.00", late_charges: "5000.00" },
  refund_due: { count: 1, principal: "48000.00" },
  window: {
    raised: 58,
    raised_principal: "2784000.00",
    funded: 44,
    repaid_on_time: 31,
    repaid_late: 3,
    repaid_principal: "1632000.00",
    closed_by_claim: 0,
    expired: 4,
    cancelled: 2,
  },
  pledged: [
    { supply_date: today, pledged: "2400000.00", remaining: "610000.00" },
    { supply_date: next, pledged: "1800000.00", remaining: "1800000.00" },
  ],
};

export const PORTFOLIO_TENANT_FIXTURE = {
  ...portfolioBase,
  role: "TENANT_ADMIN",
  read_only: true,
  scope: { kind: "tenant", label: "Teafair" },
  exposure: { total: "1689000.00", financings: 36, awaiting_delivery: "538000.00", delivered: "1151000.00" },
  lenders: { count: 9, shares: [{ rank: 1, share_bps: 3120 }, { rank: 2, share_bps: 2210 }, { rank: 3, share_bps: 1480 }, { rank: 4, share_bps: 1190 }, { rank: 5, share_bps: 800 }] },
  territories: [
    { territory_id: "f1000000-0000-4000-8000-000000000001", name: "Ikeja", exposure: "912000.00", open: 21, overdue: 1 },
    { territory_id: "f1000000-0000-4000-8000-000000000002", name: "Ikorodu", exposure: "514000.00", open: 15, overdue: 1 },
    { territory_id: "f1000000-0000-4000-8000-000000000003", name: "Lekki", exposure: "263000.00", open: 8, overdue: 0 },
  ],
};

export const PORTFOLIO_TM_FIXTURE = {
  ...portfolioBase,
  role: "TM",
  read_only: false,
  scope: { kind: "territory", label: "Ikeja" },
  exposure: { total: "912000.00", financings: 19, awaiting_delivery: "288000.00", delivered: "624000.00" },
  lenders: { count: 5, shares: [{ rank: 1, share_bps: 4100 }, { rank: 2, share_bps: 2600 }, { rank: 3, share_bps: 1700 }] },
  territories: [],
};

export const OVERSIGHT_FIXTURE = {
  since: "2026-11-03T00:00:00Z",
  field_agents: [
    {
      profile_id: "f2000000-0000-4000-8000-000000000001",
      full_name: "Adaeze Okafor",
      role: "ASA",
      shops_enrolled: 12,
      partners_recruited: { total: 3, active: 2, pending: 1 },
      pairings: { paired: 7, unpaired: 1 },
      holds_decided: { allowed: 4, declined: 1 },
      financings_raised: { total: 18, open: 6, principal: "864000.00" },
    },
    {
      profile_id: "f2000000-0000-4000-8000-000000000002",
      full_name: "Tunde Bakare",
      role: "ZSA",
      shops_enrolled: 9,
      partners_recruited: { total: 2, active: 2, pending: 0 },
      pairings: { paired: 4, unpaired: 0 },
      holds_decided: { allowed: 2, declined: 0 },
      financings_raised: { total: 11, open: 3, principal: "528000.00" },
    },
  ],
};
