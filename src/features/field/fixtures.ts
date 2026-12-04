// Made-up figures for the gallery's B4c samples (never a real shop or
// person). Shaped like get_field_agent_today's reply, so they go through the
// same parser as the live read.

export const ASA_TODAY_FIXTURE = {
  role: "ASA",
  date: "2026-12-04",
  scope: { kind: "area", label: "Allen" },
  route: { assigned: true, status: "IN_PROGRESS", stops: 9, visited: 4 },
  orders_today: { count: 3, total: "142000.00" },
  shops_covered: { count: 27, in: "territory" },
};

export const ZSA_TODAY_FIXTURE = {
  role: "ZSA",
  date: "2026-12-04",
  scope: { kind: "zone", label: "Ekiti" },
  route: { assigned: true, status: "PLANNED", stops: 12, visited: 0 },
  orders_today: { count: 11, total: "1284600.00" },
  shops_covered: { count: 164, in: "zone" },
};

export const NO_ROUTE_FIXTURE = { ...ASA_TODAY_FIXTURE, route: { assigned: false } };
