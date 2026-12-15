// The sandbox practice run, as a pure state machine: a persona's steps, one
// choice at a time. A wrong choice shows why and lets the person try again; a
// right one moves on. It holds words only: no order, no amount is real.
import type { TenantRole } from "@/shared/tokens";
import { PERSONAS } from "./personas";

export type SandboxRun = {
  role: TenantRole;
  step: number;
  /** The option chosen on this step, if any. */
  chosen: number | null;
  mistakes: number;
  done: boolean;
};

export type SandboxEvent = { kind: "choose"; index: number } | { kind: "next" };

export function startRun(role: TenantRole): SandboxRun {
  return { role, step: 0, chosen: null, mistakes: 0, done: false };
}

export function advance(run: SandboxRun, e: SandboxEvent): SandboxRun {
  if (run.done) return run;
  const steps = PERSONAS[run.role].sandbox.steps;
  const step = steps[run.step];
  if (e.kind === "choose") {
    const option = step.options[e.index];
    if (!option) return run;
    // a right answer stands: a second tap on another option changes nothing
    if (run.chosen !== null && step.options[run.chosen]?.correct) return run;
    return { ...run, chosen: e.index, mistakes: run.mistakes + (option.correct ? 0 : 1) };
  }
  if (run.chosen === null || !step.options[run.chosen]?.correct) return run;
  const last = run.step + 1 >= steps.length;
  return last ? { ...run, chosen: null, done: true } : { ...run, step: run.step + 1, chosen: null };
}
