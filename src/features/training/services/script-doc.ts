// The onboarding video scripts (user, 2026-12-15): one 60–90 s vertical
// (9:16) screen recording per persona, rendered from personas.ts so the app's
// Training guide and the script never disagree. docs/onboarding-scripts/
// holds the rendered files; script-doc.test.ts fails when they drift, and
// `WRITE_SCRIPTS=1 pnpm jest src/features/training` rewrites them.
import type { TenantRole } from "@/shared/tokens";
import { AUTH_WORDS, COMMON_GUARDRAILS, PERSONAS, SANDBOX_BANNER, SCRIPT_ORDER, type Persona } from "./personas";

export const SCRIPT_DIR = "docs/onboarding-scripts";

export function scriptFileName(role: TenantRole): string {
  return `${role.toLowerCase().replace(/_/g, "-")}.md`;
}

type Scene = { seconds: number; heading: string; screen: string; voice: string };

/** The timed scenes: intro, sign-in, chain, one per workflow step, guardrails, sandbox. */
export function scenes(p: Persona): Scene[] {
  const auth = AUTH_WORDS[p.auth];
  const out: Scene[] = [
    { seconds: 6, heading: "Hook", screen: `Teafair RTM opens on the sign-in screen. Caption: "${p.title}: your first day".`, voice: p.summary },
    {
      seconds: 9,
      heading: "Authentication mode",
      screen:
        p.auth === "PASSWORD_PIN"
          ? "Type the work email, then the password; the PIN pad appears; enter the 4-digit PIN."
          : "Type the email; open the email app and copy the 6-digit code; type it; the PIN pad appears; enter the 4-digit PIN.",
      voice: `${auth.title}. ${auth.detail}`,
    },
    {
      seconds: 8,
      heading: "Reporting upline and responsible downline",
      screen: "Open Account → Training guide & sandbox; hold on the chain card (upline above you, downline below).",
      voice: `You report to: ${p.upline} You are responsible for: ${p.downline}`,
    },
  ];
  const stepSeconds = Math.max(6, Math.min(10, Math.floor(42 / p.workflow.length)));
  p.workflow.forEach((w, i) => {
    const [where] = w.split(":");
    out.push({ seconds: stepSeconds, heading: `Step ${i + 1}`, screen: `Tap ${where.trim()}; show the screen at 360 dp, finger on the control named.`, voice: w });
  });
  out.push({
    seconds: 10,
    heading: "Compliance and privacy guardrails",
    screen: "Full-screen caption cards, one rule each, over a blurred app background.",
    voice: [...p.guardrails, ...COMMON_GUARDRAILS].join(" "),
  });
  out.push({
    seconds: 9,
    heading: "Sandbox practice task",
    screen: `Account → Training guide & sandbox → Start practice. The amber banner reads "${SANDBOX_BANNER}". Answer the first question.`,
    voice: `Practise before your first live order: ${p.sandbox.title.toLowerCase()}. Nothing you do in the sandbox moves stock or money.`,
  });
  return out;
}

function clock(s: number): string {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function totalSeconds(p: Persona): number {
  return scenes(p).reduce((n, s) => n + s.seconds, 0);
}

export function renderScript(role: TenantRole): string {
  const p = PERSONAS[role];
  const auth = AUTH_WORDS[p.auth];
  const lines: string[] = [
    `# ${p.title}: onboarding video script`,
    "",
    "<!-- Generated from src/features/training/services/personas.ts by script-doc.ts. Edit the persona there, then run `WRITE_SCRIPTS=1 pnpm jest src/features/training`. -->",
    "",
    `- **Role:** \`${p.role}\``,
    `- **Format:** vertical 9:16 screen recording of the Android app at 360 dp, ${totalSeconds(p)} s, voice-over with burned-in captions`,
    "- **Data:** the seeded local stack or the in-app sandbox only; never a real customer, phone number, code or bank detail on screen",
    "",
    `> ${p.summary}`,
    "",
    "## Authentication mode",
    "",
    `**${auth.title}.** ${auth.detail}`,
    "",
    "## Reporting upline",
    "",
    p.upline,
    "",
    "## Responsible downline",
    "",
    p.downline,
    "",
    "## Step-by-step workflow",
    "",
    ...p.workflow.map((w, i) => `${i + 1}. ${w}`),
    "",
    "## Compliance and privacy guardrails",
    "",
    ...[...p.guardrails, ...COMMON_GUARDRAILS].map((g) => `- ${g}`),
    "",
    "## Sandbox practice task",
    "",
    `In the app: **Account → Training guide & sandbox → Start practice** (banner: \`${SANDBOX_BANNER}\`). Task: **${p.sandbox.title}**.`,
    "",
    ...p.sandbox.steps.flatMap((s, i) => [
      `${i + 1}. ${s.prompt}`,
      ...s.options.map((o) => `   - ${o.correct ? "✅" : "❌"} ${o.label}: ${o.feedback}`),
    ]),
    "",
    "## Shot list",
    "",
    "| Time | Scene | On screen | Voice-over |",
    "|---|---|---|---|",
  ];
  let t = 0;
  for (const s of scenes(p)) {
    const cell = (x: string) => x.replace(/\|/g, "\\|");
    lines.push(`| ${clock(t)}–${clock(t + s.seconds)} | ${s.heading} | ${cell(s.screen)} | ${cell(s.voice)} |`);
    t += s.seconds;
  }
  lines.push("");
  return lines.join("\n");
}

export function renderIndex(): string {
  const lines = [
    "# Persona onboarding video scripts",
    "",
    "<!-- Generated by src/features/training/services/script-doc.ts. -->",
    "",
    "One 60–90 s vertical screen recording per Teafair persona. Each script gives the persona's authentication mode, reporting upline, responsible downline, step-by-step workflow, compliance and privacy guardrails, and a sandbox practice task, followed by a timed shot list. The same content is in the app under **Account → Training guide & sandbox**.",
    "",
    "Recording rules: Android, portrait, 360 dp width; the seeded local stack or the in-app sandbox only; no real phone number, email, code, BVN or account number on screen; captions on.",
    "",
    "| Persona | Role | Sign-in | Length |",
    "|---|---|---|---|",
    ...SCRIPT_ORDER.map((r) => {
      const p = PERSONAS[r];
      return `| [${p.title}](${scriptFileName(r)}) | \`${r}\` | ${p.auth === "PASSWORD_PIN" ? "Password + PIN" : "Email code + PIN"} | ${totalSeconds(p)} s |`;
    }),
    "",
  ];
  return lines.join("\n");
}
