#!/usr/bin/env node
// pnpm test:deps: the app's import rules, checked with the TypeScript compiler
// already installed (no madge, no dependency-cruiser: user ruling 2026-12-04).
// It reads every .ts/.tsx file under src/, builds the import graph from the
// AST, and fails on:
//
//   1. cycle       an import cycle; `import type` and `export type` edges are
//                  ignored (they vanish at runtime).
//   2. feature     a feature importing another feature, except the public
//                  barrels of the core features (auth, tenant, shell; user
//                  ruling 2026-12-04); src/shared importing any feature.
//   3. ui          a reusable component kept in a feature: the same component
//                  name declared in two or more features (it belongs in
//                  src/shared/ui), or a feature's components/ file reached by
//                  another feature through its barrel.
//   4. orphan      a file under src/ that no Expo Router entry (src/app/**)
//                  reaches; tests (*.test.ts[x]) and declarations (*.d.ts)
//                  are exempt.
//   5. store       a feature with neither a store/ folder (store/*-store.ts)
//                  nor a "Stateless:" line in its barrel saying why
//                  (Spec B §5; user ruling 2026-12-04).
//
// Usage: node scripts/check-deps.mjs [root]   (root defaults to the repo)
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

export const CORE_FEATURES = ["auth", "tenant", "shell"];
const EXTS = [".ts", ".tsx"];

const posix = (p) => p.split(sep).join("/");

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (EXTS.some((e) => name.endsWith(e))) out.push(p);
  }
  return out;
}

const isTest = (f) => /\.test\.tsx?$/.test(f);
const isDecl = (f) => f.endsWith(".d.ts");

/** Every import, export-from, require() and import() in one file, each marked type-only or not. */
export function importsOf(file, text) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const c = node.importClause;
      let typeOnly = false;
      if (c) {
        if (c.isTypeOnly) typeOnly = true;
        else if (!c.name && c.namedBindings && ts.isNamedImports(c.namedBindings))
          typeOnly = c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly);
      }
      const names = c?.namedBindings && ts.isNamedImports(c.namedBindings) ? c.namedBindings.elements.map((e) => (e.propertyName ?? e.name).text) : [];
      out.push({ spec: node.moduleSpecifier.text, typeOnly, names });
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      const els = node.exportClause && ts.isNamedExports(node.exportClause) ? node.exportClause.elements : null;
      const typeOnly = node.isTypeOnly || (els !== null && els.length > 0 && els.every((e) => e.isTypeOnly));
      out.push({ spec: node.moduleSpecifier.text, typeOnly, names: els ? els.map((e) => (e.propertyName ?? e.name).text) : [] });
    } else if (ts.isCallExpression(node) && node.arguments.length === 1 && ts.isStringLiteral(node.arguments[0])) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require"))
        out.push({ spec: node.arguments[0].text, typeOnly: false, names: [] });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { sf, imports: out };
}

/**
 * Code that loads a screen later, in a chunk of its own: an `import()` call
 * or `lazy(...)` / `React.lazy(...)`. A `typeof import("x")` type and a
 * plain require() are not loads; they are in the one bundle.
 */
export function lazyLoadsOf(sf) {
  const out = [];
  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const c = node.expression;
      const line = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
      if (c.kind === ts.SyntaxKind.ImportKeyword) out.push({ line, what: "import()" });
      else if ((ts.isIdentifier(c) && c.text === "lazy") || (ts.isPropertyAccessExpression(c) && c.name.text === "lazy" && ts.isIdentifier(c.expression) && c.expression.text === "React"))
        out.push({ line, what: "React.lazy()" });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

/** expo-router's asyncRoutes as app.json sets it, or undefined when it is not set. */
export function asyncRoutesOf(appJson) {
  const plugins = appJson?.expo?.plugins ?? [];
  for (const p of plugins) if (Array.isArray(p) && p[0] === "expo-router") return p[1]?.asyncRoutes;
  return undefined;
}

/** Component names a .tsx file declares at its top level: PascalCase functions and arrow consts. */
export function componentsOf(sf) {
  const names = [];
  for (const st of sf.statements) {
    if (ts.isFunctionDeclaration(st) && st.name && /^[A-Z]/.test(st.name.text)) names.push(st.name.text);
    if (ts.isVariableStatement(st))
      for (const d of st.declarationList.declarations)
        if (ts.isIdentifier(d.name) && /^[A-Z][a-z]/.test(d.name.text) && d.initializer && (ts.isArrowFunction(d.initializer) || ts.isFunctionExpression(d.initializer)))
          names.push(d.name.text);
  }
  return names;
}

/** Which file each name a barrel re-exports comes from: { Name: "./components/X" }. */
function barrelSources(sf) {
  const map = new Map();
  for (const st of sf.statements)
    if (ts.isExportDeclaration(st) && st.moduleSpecifier && ts.isStringLiteral(st.moduleSpecifier) && st.exportClause && ts.isNamedExports(st.exportClause))
      for (const e of st.exportClause.elements) map.set(e.name.text, st.moduleSpecifier.text);
  return map;
}

function resolver(srcDir) {
  return (fromFile, spec) => {
    let base;
    if (spec.startsWith("@/")) base = join(srcDir, spec.slice(2));
    else if (spec.startsWith(".")) base = resolve(dirname(fromFile), spec);
    else return null; // a package
    for (const c of [base, ...EXTS.map((e) => base + e), ...EXTS.map((e) => join(base, "index" + e))])
      if (existsSync(c) && statSync(c).isFile() && EXTS.some((e) => c.endsWith(e))) return c;
    return null; // an asset (.png) or a file that does not exist; tsc reports the latter
  };
}

/** Where a file sits: { kind: "feature", name } | { kind: "shared" } | { kind: "app" } | { kind: "other" }. */
function placeOf(srcDir, file) {
  const r = posix(relative(srcDir, file));
  const m = /^features\/([^/]+)\//.exec(r);
  if (m) return { kind: "feature", name: m[1], rel: r };
  if (r.startsWith("shared/")) return { kind: "shared", rel: r };
  if (r.startsWith("app/")) return { kind: "app", rel: r };
  return { kind: "other", rel: r };
}

/** Tarjan's strongly connected components over the runtime edges; each component of 2+ files (or a self-import) is a cycle. */
function cycles(graph) {
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const stack = [];
  const on = new Set();
  const found = [];
  const strong = (v) => {
    idx.set(v, index);
    low.set(v, index);
    index++;
    stack.push(v);
    on.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w)));
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        on.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1 || (graph.get(v) ?? new Set()).has(v)) found.push(comp);
    }
  };
  for (const v of graph.keys()) if (!idx.has(v)) strong(v);
  return found;
}

/** One concrete loop inside a strongly connected component, for the message. */
function loopIn(comp, graph) {
  const inComp = new Set(comp);
  const start = comp.slice().sort()[0];
  const path = [start];
  const seen = new Set([start]);
  let cur = start;
  for (;;) {
    const next = [...(graph.get(cur) ?? [])].filter((w) => inComp.has(w)).sort();
    if (next.includes(start) && path.length > 0) return [...path, start];
    const step = next.find((w) => !seen.has(w));
    if (!step) return [...path, start];
    path.push(step);
    seen.add(step);
    cur = step;
  }
}

export function checkDeps(root) {
  const srcDir = join(root, "src");
  const files = walk(srcDir);
  const resolveSpec = resolver(srcDir);
  const problems = [];
  const add = (rule, file, message) => problems.push({ rule, file: posix(relative(root, file)), message });

  const parsed = new Map();
  for (const f of files) parsed.set(f, importsOf(f, readFileSync(f, "utf8")));

  const runtime = new Map(); // value edges, for cycles
  const all = new Map(); // every edge, for reachability
  for (const f of files) {
    runtime.set(f, new Set());
    all.set(f, new Set());
  }

  for (const [f, { imports }] of parsed) {
    const from = placeOf(srcDir, f);
    for (const imp of imports) {
      const target = resolveSpec(f, imp.spec);
      if (!target || !parsed.has(target)) continue;
      all.get(f).add(target);
      if (!imp.typeOnly) runtime.get(f).add(target);

      // 2. feature boundaries
      const to = placeOf(srcDir, target);
      if (from.kind === "shared" && to.kind === "feature")
        add("feature", f, `src/shared imports the ${to.name} feature (${imp.spec}); shared code never depends on a feature`);
      if (from.kind === "feature" && to.kind === "feature" && from.name !== to.name) {
        const barrel = posix(relative(srcDir, target)) === `features/${to.name}/index.ts`;
        if (!CORE_FEATURES.includes(to.name))
          add("feature", f, `the ${from.name} feature imports the ${to.name} feature (${imp.spec}); only the auth, tenant and shell barrels may be imported, so compose in src/app or move it to src/shared`);
        else if (!barrel) add("feature", f, `the ${from.name} feature reaches into ${to.name}'s internals (${imp.spec}); import "@/features/${to.name}" instead`);
        else {
          // 3. a core barrel handing another feature one of its components/ files
          const sources = barrelSources(parsed.get(target).sf);
          for (const n of imp.names) {
            const src = sources.get(n);
            if (src && /(^|\/)components\/[^/]+$/.test(src) && resolveSpec(target, src)?.endsWith(".tsx"))
              add("ui", f, `${n} comes from ${to.name}/${src.replace(/^\.\//, "")}, a feature component used by the ${from.name} feature; reusable UI lives in src/shared/ui`);
          }
        }
      }
    }
  }

  // 1. cycles
  for (const comp of cycles(runtime)) {
    const loop = loopIn(comp, runtime).map((p) => posix(relative(srcDir, p)));
    add("cycle", comp.slice().sort()[0], `import cycle: ${loop.join(" -> ")}`);
  }

  // 3. the same component declared in two or more features
  const byName = new Map();
  for (const [f, { sf }] of parsed) {
    const place = placeOf(srcDir, f);
    if (place.kind !== "feature" || !f.endsWith(".tsx") || isTest(f)) continue;
    for (const n of componentsOf(sf)) {
      if (!byName.has(n)) byName.set(n, new Map());
      const feats = byName.get(n);
      if (!feats.has(place.name)) feats.set(place.name, f);
    }
  }
  for (const [n, feats] of byName)
    if (feats.size > 1) {
      const where = [...feats.entries()].map(([feat, f]) => `${feat} (${posix(relative(srcDir, f))})`).join(", ");
      add("ui", [...feats.values()][0], `${n} is declared in ${feats.size} features: ${where}; one copy belongs in src/shared/ui`);
    }

  // 4. orphans: unreachable from the Expo Router entries
  const roots = files.filter((f) => placeOf(srcDir, f).kind === "app");
  const reached = new Set(roots);
  const queue = [...roots];
  while (queue.length) for (const w of all.get(queue.pop()) ?? []) if (!reached.has(w)) (reached.add(w), queue.push(w));
  // a test reaches what it tests, but a file only a test reaches is still an orphan
  for (const f of files) if (!reached.has(f) && !isTest(f) && !isDecl(f)) add("orphan", f, "no Expo Router entry (src/app) reaches this file; delete it or import it");

  // 5. a store, or a written reason for none
  const featuresDir = join(srcDir, "features");
  if (existsSync(featuresDir))
    for (const feat of readdirSync(featuresDir)) {
      const dir = join(featuresDir, feat);
      if (!statSync(dir).isDirectory()) continue;
      const storeDir = join(dir, "store");
      const hasStore = existsSync(storeDir) && readdirSync(storeDir).some((n) => /-store\.tsx?$/.test(n) && !isTest(n));
      const barrel = join(dir, "index.ts");
      const stateless = existsSync(barrel) && /^\s*\/\/\s*Stateless:\s*\S/m.test(readFileSync(barrel, "utf8"));
      if (!existsSync(barrel)) add("store", dir, `the ${feat} feature has no barrel (index.ts)`);
      if (hasStore && stateless) add("store", barrel, `the ${feat} feature has a store/ and also says it is stateless; drop one`);
      if (!hasStore && !stateless) add("store", existsSync(barrel) ? barrel : dir, `the ${feat} feature has no store/ and its barrel gives no "// Stateless: <why>" line`);
    }

  // 6. one bundle, loaded at once (user, 2026-12-04): no screen arrives later in a chunk of its own
  for (const [f, { sf }] of parsed) {
    if (isTest(f)) continue;
    for (const l of lazyLoadsOf(sf)) add("eager", f, `line ${l.line}: ${l.what} loads code in a chunk of its own; import it statically so every screen is in the one bundle`);
  }
  const appJsonPath = join(root, "app.json");
  if (existsSync(appJsonPath)) {
    const v = asyncRoutesOf(JSON.parse(readFileSync(appJsonPath, "utf8")));
    if (v !== false) add("eager", appJsonPath, `expo-router asyncRoutes is ${JSON.stringify(v)}; set ["expo-router", { "asyncRoutes": false }] so no route is split into a chunk`);
  }

  return { files: files.length, problems };
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const root = resolve(process.argv[2] ?? join(here, ".."));
  const { files, problems } = checkDeps(root);
  if (problems.length === 0) {
    console.log(`test:deps: ${files} files, no cycle, no cross-feature import, no stray UI, no orphan, every feature's state accounted for, one eager bundle`);
    return;
  }
  const order = ["cycle", "feature", "ui", "orphan", "store", "eager"];
  for (const rule of order) {
    const mine = problems.filter((p) => p.rule === rule);
    if (!mine.length) continue;
    console.error(`\n${rule} (${mine.length})`);
    for (const p of mine) console.error(`  ${p.file}: ${p.message}`);
  }
  console.error(`\ntest:deps: ${problems.length} problem(s) in ${files} files`);
  process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
