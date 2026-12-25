// Supabase Auth gives this hook 5 s, a new worker's build included. Building
// one with the Sentry SDK, Upstash Redis and supabase-js in its graph took 4-8 s on the
// local stack (2026-12-25), so a cold worker failed sign-in, MFA verification
// and token refresh with "Failed to reach hook within maximum time". This
// walks the hook's static imports and fails if either comes back.
import { assert, assertEquals } from "jsr:@std/assert@1";

const SPECIFIER = /(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*["']([^"']+)["']|\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;

/** Every specifier reachable from `entry` through relative imports. */
async function moduleGraph(entry: URL): Promise<{ files: string[]; external: Set<string> }> {
  const seen = new Set<string>();
  const external = new Set<string>();
  const queue = [entry];
  while (queue.length) {
    const url = queue.pop()!;
    if (seen.has(url.href)) continue;
    seen.add(url.href);
    const src = await Deno.readTextFile(url);
    for (const m of src.matchAll(SPECIFIER)) {
      const spec = m[1] ?? m[2];
      if (spec.startsWith(".")) queue.push(new URL(spec, url));
      else external.add(spec);
    }
  }
  return { files: [...seen], external };
}

const HEAVY = [/^npm:@sentry\//, /^npm:@upstash\//, /^npm:@supabase\/supabase-js/];

Deno.test("auth-verify-claims never has the Sentry SDK, Upstash Redis or supabase-js in its module graph", async () => {
  const { files, external } = await moduleGraph(new URL("./index.ts", import.meta.url));
  assert(files.some((f) => f.endsWith("/_shared/core/rest-rpc.ts")), "the walk follows the hook's imports");
  assertEquals([...external].filter((s) => HEAVY.some((h) => h.test(s))), []);
  assertEquals(files.filter((f) => /\/_shared\/core\/(observability|deps-sentry|deps-redis|db)\.ts$/.test(f)), []);
});

Deno.test("the walk sees through observability.ts to the Sentry SDK (the check above can fail)", async () => {
  const { external } = await moduleGraph(new URL("../_shared/core/observability.ts", import.meta.url));
  assert([...external].some((s) => s.startsWith("npm:@sentry/")));
});

Deno.test("only the deps*.ts files name an npm or jsr version in _shared", async () => {
  const offenders: string[] = [];
  async function walk(dir: URL) {
    for await (const e of Deno.readDir(dir)) {
      const url = new URL(e.name + (e.isDirectory ? "/" : ""), dir);
      if (e.isDirectory) await walk(url);
      else if (e.name.endsWith(".ts") && !/\.(test|integration)\.ts$/.test(e.name) && !/^deps(-[a-z]+)?\.ts$/.test(e.name)) {
        const src = await Deno.readTextFile(url);
        if (/["'](npm|jsr):/.test(src)) offenders.push(url.pathname);
      }
    }
  }
  await walk(new URL("../_shared/", import.meta.url));
  assertEquals(offenders, []);
});
