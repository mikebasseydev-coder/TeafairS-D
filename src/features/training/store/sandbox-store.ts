// useSandboxStore (user, 2026-12-15): the practice run of the Training guide's
// sandbox, in memory only. Nothing here is persisted, queued or sent: the
// training feature imports nothing from src/shared/network (a unit test
// proves it), so no live stock or money can move. A tenant switch or a
// sign-out clears the run.
import { create } from "zustand";
import { registerReset } from "@/shared/storage/reset-registry";
import type { TenantRole } from "@/shared/tokens";
import { advance, startRun, type SandboxRun } from "../services/sandbox";

type SandboxState = {
  run: SandboxRun | null;
  start: (role: TenantRole) => void;
  choose: (optionIndex: number) => void;
  next: () => void;
  stop: () => void;
};

export const useSandboxStore = create<SandboxState>()((set) => ({
  run: null,
  start: (role) => set({ run: startRun(role) }),
  choose: (i) => set((s) => (s.run ? { run: advance(s.run, { kind: "choose", index: i }) } : s)),
  next: () => set((s) => (s.run ? { run: advance(s.run, { kind: "next" }) } : s)),
  stop: () => set({ run: null }),
}));

registerReset("tenant", "training.sandbox", () => useSandboxStore.setState({ run: null }));
