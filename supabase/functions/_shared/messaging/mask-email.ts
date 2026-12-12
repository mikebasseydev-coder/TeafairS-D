// "a***@e***.com": enough for a deliverer to tell the owner where to look,
// never the address itself. Shared by the Monvelo and the trade code gateways.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  const host = dot > 0 ? domain.slice(0, dot) : domain;
  const tld = dot > 0 ? domain.slice(dot) : "";
  return `${local[0]}***@${host ? host[0] : ""}***${tld}`;
}
