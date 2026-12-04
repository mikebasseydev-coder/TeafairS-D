// A tenant switch is refused while the active tenant's queue holds writes
// (Spec B §5, §9.4): they were made under that tenant and must land there
// before its stores reset.
export function switchRefusal(pending: number): string | null {
  if (pending <= 0) return null;
  const n = pending === 1 ? "1 change is" : `${pending} changes are`;
  return `${n} still waiting to send. Switch when they have synced.`;
}
