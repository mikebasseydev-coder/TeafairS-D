import { EMPTY_REGISTER, parseDsaWorkspace, registerRefusal, shopsToPair, stageLabel } from "./dsa-reply";

const U = (n: number) => `0d000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const workspace = () =>
  parseDsaWorkspace({
    role: "DSA",
    dsas: [{ tenant_user_id: U(1), name: "Musa Danladi", territory: "Ojodu-Berger" }],
    retailers: [
      {
        tenant_user_id: U(2),
        retailer_name: "Amaka Obi",
        member_status: "ACTIVE",
        premise_id: U(3),
        premise_name: "Amaka's Corner Kiosk",
        premise_kind: "MARKET",
        address: "Stall 14",
        territory: "Ojodu-Berger",
        dsa_member_id: U(1),
        dsa_name: "Musa Danladi",
        pairings: [{ pairing_id: U(4), shop_id: U(5), shop_name: "Funke Akande Provisions", address: null }],
      },
    ],
    shops: [
      { shop_id: U(5), shop_name: "Funke Akande Provisions", address: null, territory_id: U(9) },
      { shop_id: U(6), shop_name: "Kemi Lawal Supermarket", address: null, territory_id: U(9) },
    ],
    orders: [
      {
        order_id: U(7),
        reference: "TR-0D0000",
        fulfilment_mode: "SHOP_PICKUP",
        stage: "COMPLETED",
        total_amount: 12000,
        placed_at: "2026-12-14T09:00:00Z",
        premise_name: "Amaka's Corner Kiosk",
        location: "Funke Akande Provisions",
        units: "3.000",
        attribution_status: "EARNED",
        my_commission: "240.00",
      },
    ],
    earnings: { pending: 0, earned: "240.00", pending_value: 0, earned_value: "12000.00", orders_earned: 1 },
  });

describe("the DSA workspace (B9)", () => {
  it("parses with no phone", () => {
    const w = workspace();
    expect(w.earnings.earned).toBe("240.00");
    expect(JSON.stringify(w)).not.toMatch(/\+?234\d{8}/);
  });

  it("offers only the shops not yet paired", () => {
    const w = workspace();
    expect(shopsToPair(w, w.retailers[0]).map((s) => s.shop_name)).toEqual(["Kemi Lawal Supermarket"]);
  });

  it("checks a registration before it is sent; a DSM names the DSA", () => {
    const d = { ...EMPTY_REGISTER, contact: "amaka@example.com", premiseName: "Kiosk", kind: "MALL" as const, address: "12 Unity Road" };
    expect(registerRefusal(d, "DSA")).toBeNull();
    expect(registerRefusal(d, "DSM")).toBe("Choose the DSA who will supervise this retailer.");
    expect(registerRefusal({ ...d, contact: "not an email" }, "DSA")).toMatch(/email/);
    expect(registerRefusal({ ...d, kind: null }, "DSA")).toBe("Choose the kind of premise.");
  });

  it("names the stages", () => {
    expect([stageLabel("AWAITING_FINANCE"), stageLabel("SOMETHING")]).toEqual(["Awaiting Finance", "SOMETHING"]);
  });
});
