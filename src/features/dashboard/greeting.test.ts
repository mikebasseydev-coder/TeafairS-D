import { greetingFor, lagosHour } from "./greeting";

// Lagos is UTC+1, so 04:00Z is 05:00 in Lagos.
const at = (utc: string) => new Date(`2026-12-02T${utc}:00Z`);

describe("greetingFor (Africa/Lagos)", () => {
  it("reads the hour in Lagos, not UTC", () => {
    expect(lagosHour(at("23:30"))).toBe(0);
    expect(lagosHour(at("10:00"))).toBe(11);
  });
  it("is morning from 05:00 to 11:59", () => {
    expect(greetingFor(at("04:00"))).toBe("Good morning");
    expect(greetingFor(at("10:59"))).toBe("Good morning");
  });
  it("is afternoon from 12:00 to 16:59", () => {
    expect(greetingFor(at("11:00"))).toBe("Good afternoon");
    expect(greetingFor(at("15:59"))).toBe("Good afternoon");
  });
  it("is evening from 17:00 to 04:59", () => {
    expect(greetingFor(at("16:00"))).toBe("Good evening");
    expect(greetingFor(at("23:30"))).toBe("Good evening");
    expect(greetingFor(at("03:59"))).toBe("Good evening");
  });
});
