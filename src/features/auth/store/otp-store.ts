// useOtpStore (Spec B §5, Tier 3): what the sign-in screen holds while it is
// typed: the email, the sign-in or reset code, and (B8a) the password and the
// new password. Never persisted. Wiped on submit, on tenant switch and on
// sign-out; going to the background drops the code and every password,
// because the person leaves the app to read the email (registerTier3).
//
// Steps (B8a, 2026-12-11): email; code (shop owners, POS agents, Monvelo
// partner members); password (staff); reset (a set-or-reset code with a new
// password, for a first or forgotten password).
import { create } from "zustand";
import { registerTier3 } from "@/shared/storage/tier3";

export const RESEND_COOLDOWN_MS = 60_000;

export type OtpStep = "email" | "code" | "password" | "reset";

type OtpState = {
  step: OtpStep;
  email: string;
  code: string;
  password: string;
  newPassword: string;
  confirmPassword: string;
  /** A note above the password step, e.g. the hook's "signs in with a password". */
  notice: string | null;
  resendAvailableAt: number | null;
  setEmail: (email: string) => void;
  setCode: (code: string) => void;
  setPassword: (password: string) => void;
  setNewPassword: (password: string) => void;
  setConfirmPassword: (password: string) => void;
  codeSent: (email: string, now: number) => void;
  toPassword: (email: string, notice?: string | null) => void;
  resetCodeSent: (email: string, now: number) => void;
  clearCode: () => void;
  clearSecrets: () => void;
  backToEmail: () => void;
  wipe: () => void;
};

const empty = {
  step: "email" as const,
  email: "",
  code: "",
  password: "",
  newPassword: "",
  confirmPassword: "",
  notice: null,
  resendAvailableAt: null,
};

const noSecrets = { code: "", password: "", newPassword: "", confirmPassword: "" };

export const useOtpStore = create<OtpState>((set) => ({
  ...empty,
  setEmail: (email) => set({ email }),
  setCode: (code) => set({ code }),
  setPassword: (password) => set({ password }),
  setNewPassword: (newPassword) => set({ newPassword }),
  setConfirmPassword: (confirmPassword) => set({ confirmPassword }),
  codeSent: (email, now) => set({ ...noSecrets, step: "code", email, notice: null, resendAvailableAt: now + RESEND_COOLDOWN_MS }),
  toPassword: (email, notice = null) => set({ ...noSecrets, step: "password", email, notice, resendAvailableAt: null }),
  resetCodeSent: (email, now) => set({ ...noSecrets, step: "reset", email, notice: null, resendAvailableAt: now + RESEND_COOLDOWN_MS }),
  clearCode: () => set({ code: "" }),
  clearSecrets: () => set(noSecrets),
  backToEmail: () => set({ ...noSecrets, step: "email", notice: null, resendAvailableAt: null }),
  wipe: () => set(empty),
}));

export const selectCanResend = (now: number) => (s: OtpState) => s.resendAvailableAt !== null && now >= s.resendAvailableAt;

registerTier3("auth.otp", () => useOtpStore.getState().wipe(), { onBackground: () => useOtpStore.getState().clearSecrets() });
