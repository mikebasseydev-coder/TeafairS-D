// A screen's clock for "Read 40 s ago", "Updated 2 min ago" and "expires in
// N min": it ticks while the screen is open, so render stays pure (no
// Date.now() in render). One copy for the app (2026-12-04 audit).
import { useEffect, useState } from "react";

export function useNow(intervalMs = 10_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
