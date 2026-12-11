import { z } from "zod";

/** The email step's input, normalised before it is sent. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ message: "Enter a valid email address." }));

export const codeSchema = z.string().regex(/^\d{6}$/, { message: "The code is six digits." });

/**
 * A new password (B8a): GoTrue's minimum is 12 (config.toml); letters and
 * digits; bcrypt reads at most 72 bytes.
 */
export const passwordSchema = z
  .string()
  .min(12, { message: "Use at least 12 characters." })
  .max(72, { message: "Use at most 72 characters." })
  .regex(/[A-Za-z]/, { message: "Include a letter." })
  .regex(/[0-9]/, { message: "Include a digit." });
