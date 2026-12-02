// The greeting by the hour in Lagos. Africa/Lagos is UTC+1 all year (no
// daylight saving), so the hour is taken from UTC rather than from Intl time
// zones, which Hermes supports only in part. A device set to another zone does
// not change it: the business day is Lagos's.

export type Greeting = "Good morning" | "Good afternoon" | "Good evening";

const LAGOS_UTC_OFFSET_HOURS = 1;

export function lagosHour(now: Date = new Date()): number {
  return (now.getUTCHours() + LAGOS_UTC_OFFSET_HOURS) % 24;
}

/** 05:00–11:59 morning, 12:00–16:59 afternoon, otherwise evening (Lagos). */
export function greetingFor(now: Date = new Date()): Greeting {
  const h = lagosHour(now);
  if (h >= 5 && h < 12) return "Good morning";
  if (h >= 12 && h < 17) return "Good afternoon";
  return "Good evening";
}
