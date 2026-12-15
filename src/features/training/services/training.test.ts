// The Training guide & sandbox (user, 2026-12-15): every role has a guide,
// every script stays 60–90 s and matches the guide, the sandbox only moves
// forward on a right answer, and the feature can never send anything.
import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { TENANT_ROLES } from "@/shared/tokens";
import { PERSONAS, SCRIPT_ORDER } from "./personas";
import { advance, startRun } from "./sandbox";
import { SCRIPT_DIR, renderIndex, renderScript, scriptFileName, totalSeconds } from "./script-doc";

const ROOT = join(__dirname, "..", "..", "..", "..");
const REQUESTED = ["PREMISE_RETAILER", "RETAIL_SHOP_OWNER", "POS_AGENT", "DSA", "ASA", "DSM", "ASM", "ZSM", "STOCKIST", "LOGISTICS_MANAGER", "FINANCE_OFFICER", "TENANT_ADMIN"];

describe("the persona guides", () => {
  it("cover every tenant role, the twelve requested first", () => {
    expect(Object.keys(PERSONAS).sort()).toEqual([...TENANT_ROLES].sort());
    expect(SCRIPT_ORDER.slice(0, 12)).toEqual(REQUESTED);
    expect([...SCRIPT_ORDER].sort()).toEqual([...TENANT_ROLES].sort());
  });

  it.each([...TENANT_ROLES])("%s: an upline, a downline, a workflow and a sandbox with one right answer a step", (role) => {
    const p = PERSONAS[role];
    expect(p.role).toBe(role);
    expect(p.upline.length).toBeGreaterThan(10);
    expect(p.downline.length).toBeGreaterThan(5);
    expect(p.workflow.length).toBeGreaterThanOrEqual(3);
    expect(p.guardrails.length).toBeGreaterThanOrEqual(1);
    expect(p.sandbox.steps.length).toBeGreaterThanOrEqual(1);
    for (const s of p.sandbox.steps) expect(s.options.filter((o) => o.correct)).toHaveLength(1);
  });

  it("sign-in follows B8a: only shop owners and POS agents get an emailed code", () => {
    const code = TENANT_ROLES.filter((r) => PERSONAS[r].auth === "EMAIL_CODE_PIN").sort();
    expect(code).toEqual(["POS_AGENT", "RETAIL_SHOP_OWNER"]);
  });

  it("no guide carries a phone number, an email address or a BVN-like number", () => {
    const text = JSON.stringify(PERSONAS);
    expect(text).not.toMatch(/\+?234\d{8,}/);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    expect(text).not.toMatch(/\b\d{10,11}\b/);
  });
});

describe("the onboarding video scripts", () => {
  it.each([...TENANT_ROLES])("%s runs 60 to 90 seconds", (role) => {
    const s = totalSeconds(PERSONAS[role]);
    expect(s).toBeGreaterThanOrEqual(60);
    expect(s).toBeLessThanOrEqual(90);
  });

  it("the files in docs/onboarding-scripts match the guides", () => {
    const dir = join(ROOT, SCRIPT_DIR);
    const files: Record<string, string> = { "README.md": renderIndex() };
    for (const r of SCRIPT_ORDER) files[scriptFileName(r)] = renderScript(r);
    if (process.env.WRITE_SCRIPTS === "1") {
      mkdirSync(dir, { recursive: true });
      for (const [f, body] of Object.entries(files)) writeFileSync(join(dir, f), body, "utf8");
    }
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir).filter((f) => f.endsWith(".md")).sort()).toEqual(Object.keys(files).sort());
    for (const [f, body] of Object.entries(files)) expect(readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n")).toBe(body);
  });

  it("each script has the six sections the brief asks for", () => {
    for (const r of REQUESTED) {
      const md = renderScript(r as never);
      for (const h of ["## Authentication mode", "## Reporting upline", "## Responsible downline", "## Step-by-step workflow", "## Compliance and privacy guardrails", "## Sandbox practice task"]) {
        expect(md).toContain(h);
      }
    }
  });
});

describe("the sandbox run", () => {
  it("a wrong answer explains and stays; the right one moves on; the last finishes", () => {
    const steps = PERSONAS.PREMISE_RETAILER.sandbox.steps;
    let run = startRun("PREMISE_RETAILER");
    const wrong = steps[0].options.findIndex((o) => !o.correct);
    const right = steps[0].options.findIndex((o) => o.correct);
    run = advance(run, { kind: "choose", index: wrong });
    expect(run).toMatchObject({ step: 0, chosen: wrong, mistakes: 1 });
    expect(advance(run, { kind: "next" })).toBe(run);
    run = advance(run, { kind: "choose", index: right });
    expect(advance(run, { kind: "choose", index: wrong })).toBe(run);
    run = advance(run, { kind: "next" });
    expect(run).toMatchObject({ step: 1, chosen: null });
    for (let i = 1; i < steps.length; i++) {
      run = advance(run, { kind: "choose", index: steps[i].options.findIndex((o) => o.correct) });
      run = advance(run, { kind: "next" });
    }
    expect(run).toMatchObject({ done: true, mistakes: 1 });
  });

  it("the training feature imports nothing that can write: no network, no queue, no storage", () => {
    const featureDir = join(ROOT, "src", "features", "training");
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
    for (const f of walk(featureDir).filter((x) => /\.tsx?$/.test(x) && !x.endsWith(".test.ts"))) {
      const src = readFileSync(f, "utf8");
      expect({ f, network: /@\/shared\/network|supabase|fetch\(/.test(src) }).toEqual({ f, network: false });
      expect({ f, mmkv: /shared\/storage\/(mmkv|bindable|secure|tier3)|persist\(/.test(src) }).toEqual({ f, mmkv: false });
    }
  });
});
