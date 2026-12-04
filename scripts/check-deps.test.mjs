// node --test scripts/check-deps.test.mjs: each rule of check-deps.mjs fails
// on a small made-up tree and passes on a clean one.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import assert from "node:assert/strict";
import { checkDeps } from "./check-deps.mjs";

const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** A repo with the given files under src/; every feature gets a barrel unless one is given. */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "check-deps-"));
  made.push(root);
  for (const [path, text] of Object.entries(files)) {
    const full = join(root, "src", path);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, text);
  }
  return root;
}

const rules = (root) => checkDeps(root).problems.map((p) => p.rule);
const STATELESS = "// Stateless: test\n";

const clean = {
  "app/index.tsx": 'import { Home } from "@/features/home";\nimport { Button } from "@/shared/ui";\nexport default function I() { return Home() ?? Button(); }\n',
  "features/home/index.ts": STATELESS + 'export { Home } from "./screens/Home";\n',
  "features/home/screens/Home.tsx": 'import { useSession } from "@/features/auth";\nexport function Home() { return useSession(); }\n',
  "features/auth/index.ts": 'export { useSession } from "./store/session-store";\n',
  "features/auth/store/session-store.ts": "export const useSession = () => null;\n",
  "shared/ui/index.ts": 'export { Button } from "./Button";\n',
  "shared/ui/Button.tsx": "export function Button() { return null; }\n",
};

describe("check-deps", () => {
  it("passes a clean tree", () => {
    assert.deepEqual(checkDeps(tree(clean)).problems, []);
  });

  it("finds a runtime cycle and ignores a type-only one", () => {
    const loop = {
      ...clean,
      "shared/ui/Button.tsx": 'import { b } from "./b";\nexport function Button() { return b; }\n',
      "shared/ui/b.ts": 'import { Button } from "./Button";\nexport const b = Button;\n',
    };
    assert.ok(rules(tree(loop)).includes("cycle"));
    const typed = {
      ...clean,
      "shared/ui/Button.tsx": 'import { b } from "./b";\nexport type P = { x: 1 };\nexport function Button() { return b; }\n',
      "shared/ui/b.ts": 'import type { P } from "./Button";\nexport const b: P | null = null;\n',
    };
    assert.ok(!rules(tree(typed)).includes("cycle"));
  });

  it("refuses a domain feature importing another, a core feature's internals, and shared importing a feature", () => {
    const cross = {
      ...clean,
      "features/home/screens/Home.tsx": 'import { Other } from "@/features/other";\nexport function Home() { return Other(); }\n',
      "features/other/index.ts": STATELESS + "export const Other = () => null;\n",
    };
    assert.ok(rules(tree(cross)).includes("feature"));
    const inner = { ...clean, "features/home/screens/Home.tsx": 'import { useSession } from "@/features/auth/store/session-store";\nexport function Home() { return useSession(); }\n' };
    assert.ok(rules(tree(inner)).includes("feature"));
    const up = { ...clean, "shared/ui/Button.tsx": 'import { useSession } from "@/features/auth";\nexport function Button() { return useSession(); }\n' };
    assert.ok(rules(tree(up)).includes("feature"));
  });

  it("refuses the same component in two features, and a core component handed to another feature", () => {
    const twice = {
      ...clean,
      "features/home/screens/Home.tsx": 'import { useSession } from "@/features/auth";\nconst Caption = () => null;\nexport function Home() { return useSession() ?? Caption(); }\n',
      "features/auth/components/Note.tsx": "const Caption = () => null;\nexport function Note() { return Caption(); }\n",
      "features/auth/index.ts": 'export { useSession } from "./store/session-store";\nexport { Note } from "./components/Note";\n',
      "app/note.tsx": 'import { Note } from "@/features/auth";\nexport default Note;\n',
    };
    assert.ok(rules(tree(twice)).includes("ui"));
    const handed = {
      ...clean,
      "features/auth/components/Pill.tsx": "export function Pill() { return null; }\n",
      "features/auth/index.ts": 'export { useSession } from "./store/session-store";\nexport { Pill } from "./components/Pill";\n',
      "features/home/screens/Home.tsx": 'import { Pill } from "@/features/auth";\nexport function Home() { return Pill(); }\n',
    };
    assert.ok(rules(tree(handed)).includes("ui"));
  });

  it("finds an orphan, but not a test or a file only types reach", () => {
    const stray = { ...clean, "shared/ui/Old.tsx": "export function Old() { return null; }\n", "shared/ui/Button.test.tsx": "test.skip('x', () => {});\n" };
    const found = checkDeps(tree(stray)).problems.filter((p) => p.rule === "orphan").map((p) => p.file);
    assert.deepEqual(found, ["src/shared/ui/Old.tsx"]);
    const typesOnly = {
      ...clean,
      "shared/ui/types.ts": "export type T = 1;\n",
      "shared/ui/Button.tsx": 'import type { T } from "./types";\nexport function Button(): T | null { return null; }\n',
    };
    assert.ok(!rules(tree(typesOnly)).includes("orphan"));
  });

  it("asks every feature for a store or a written reason, never both", () => {
    const silent = { ...clean, "features/home/index.ts": 'export { Home } from "./screens/Home";\n' };
    assert.ok(rules(tree(silent)).includes("store"));
    const both = { ...clean, "features/auth/index.ts": STATELESS + 'export { useSession } from "./store/session-store";\n' };
    assert.ok(rules(tree(both)).includes("store"));
  });

  it("keeps every screen in the one bundle: no import(), no React.lazy, asyncRoutes false", () => {
    const dyn = { ...clean, "app/later.tsx": 'export default function L() { void import("@/features/home"); return null; }\n' };
    assert.ok(rules(tree(dyn)).includes("eager"));
    const lazy = { ...clean, "app/later.tsx": 'import React from "react";\nconst H = React.lazy(() => null as never);\nexport default function L() { return H; }\n' };
    assert.ok(rules(tree(lazy)).includes("eager"));
    // a typeof import() type and a require() are not lazy loads
    const typeOnly = {
      ...clean,
      "app/later.tsx": 'const X: typeof import("@/shared/ui").Button | null = __DEV__ ? require("@/shared/ui").Button : null;\nexport default function L() { return X; }\n',
    };
    assert.ok(!rules(tree(typeOnly)).includes("eager"));

    const withApp = (plugins) => {
      const root = tree(clean);
      writeFileSync(join(root, "app.json"), JSON.stringify({ expo: { plugins } }));
      return rules(root);
    };
    assert.ok(withApp(["expo-router"]).includes("eager"));
    assert.ok(withApp([["expo-router", { asyncRoutes: "development" }]]).includes("eager"));
    assert.ok(!withApp([["expo-router", { asyncRoutes: false }]]).includes("eager"));
  });
});
