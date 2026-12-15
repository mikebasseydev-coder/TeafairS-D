// The training feature's public surface (user, 2026-12-15): Account →
// Training guide & sandbox for every role, and the persona guides that the
// onboarding video scripts in docs/onboarding-scripts/ are generated from.
// State: store/sandbox-store.ts holds the practice run in memory only; the
// feature imports nothing from src/shared/network or the phone's storage.
export { TrainingScreen } from "./screens/TrainingScreen";
export { SandboxScreen } from "./screens/SandboxScreen";
