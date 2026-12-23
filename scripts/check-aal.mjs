// Fails when any tracked file misspells Supabase Auth's assurance-level claim.
// The only accepted forms are `aal`, `aal1` and `aal2` (lower-case L), and the
// database check `(select auth.jwt()->>'aal') = 'aal2'` (plan v3, Phase A).
// Usage: node scripts/check-aal.mjs   (pnpm check:aal)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const SELF = "scripts/check-aal.mjs";
// aa1, aa12, aa11 (a digit 1 for the L), aaI1/aaI2 (a capital i), aa2 (a missing L)
const BAD = /\baa(?:1[12]?|I[12]|2)\b/g;
// a JWT lookup of the claim under any other key spelling
const BAD_LOOKUP = /jwt\(\)\s*->>\s*'(?!aal')a{1,2}[l1I]{0,2}'/g;

const files = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
  .split("\0")
  .filter((f) => f && f !== SELF && /\.(sql|ts|tsx|js|mjs|md|toml|json|ya?ml)$/.test(f));

const hits = [];
for (const file of files) {
  let text;
  try {
    text = readFileSync(file, "utf8");
  } catch {
    continue;
  }
  text.split(/\r?\n/).forEach((line, i) => {
    const bad = [BAD, BAD_LOOKUP].some((re) => {
      re.lastIndex = 0;
      return re.test(line);
    });
    if (bad) hits.push(`${file}:${i + 1}: ${line.trim().slice(0, 120)}`);
  });
}

if (hits.length) {
  console.error(`check-aal: ${hits.length} misspelt assurance-level claim(s); use aal, aal1 or aal2:`);
  for (const h of hits) console.error(`  ${h}`);
  process.exit(1);
}
console.log(`check-aal: ${files.length} files, no misspelt aal claim`);
