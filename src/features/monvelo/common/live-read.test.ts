import { fromPostgrest, networkError } from "@/shared/network/errors";
import { isMonveloOff } from "./live-read";

jest.mock("expo-network", () => ({ NetworkStateType: { NONE: "NONE" }, useNetworkState: () => ({}) }));

describe("isMonveloOff", () => {
  it("reads the database's switch, not any refusal", () => {
    expect(isMonveloOff(fromPostgrest({ code: "42501", message: "Monvelo is not enabled for this tenant" }, 403))).toBe(true);
    expect(isMonveloOff(fromPostgrest({ code: "42501", message: "role TM may not perform this operation" }, 403))).toBe(false);
    expect(isMonveloOff(networkError())).toBe(false);
  });
});
