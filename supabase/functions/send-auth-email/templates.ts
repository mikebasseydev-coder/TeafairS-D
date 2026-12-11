// Auth email copy. Fixed text only: nothing a user typed (name, email) is
// rendered, so there is nothing to escape but the link we build ourselves.
export type EmailKind = "recovery" | "signup" | "invite" | "email_change_current" | "email_change_new";

const COPY: Record<EmailKind, { subject: string; heading: string; body: string; button: string }> = {
  recovery: {
    subject: "Set or reset your Teafair password",
    heading: "Set or reset your password",
    body: "Someone asked to set or reset the password on your Teafair account. If it was you, enter the code in the Teafair app, or choose a new password below. If not, ignore this email: your password stays the same.",
    button: "Choose a new password",
  },
  signup: {
    subject: "Confirm your Teafair email",
    heading: "Confirm your email",
    body: "Confirm this email address to finish setting up your Teafair account.",
    button: "Confirm email",
  },
  invite: {
    subject: "You have been invited to Teafair",
    heading: "Join Teafair",
    body: "You have been invited to a Teafair team. Accept the invitation to set up your account.",
    button: "Accept invitation",
  },
  email_change_current: {
    subject: "Confirm your Teafair email change",
    heading: "Confirm the change",
    body: "Someone asked to move your Teafair account to a new email address. Confirm only if it was you. Both addresses must confirm before the change takes effect.",
    button: "Confirm the change",
  },
  email_change_new: {
    subject: "Confirm your new Teafair email",
    heading: "Confirm your new email",
    body: "Confirm this address to make it the email on your Teafair account.",
    button: "Confirm new email",
  },
};

// Sign-in codes (email-first, 2026-11-25). The audience comes from
// auth_email_context: TEAM (platform and tenant staff), TRADE (shop owners and
// POS agents), MONVELO (Monvelo staff and agent members).
export type SignInAudience = "TEAM" | "TRADE" | "MONVELO";

const SIGN_IN: Record<SignInAudience, { subject: string; heading: string; body: string }> = {
  TEAM: {
    subject: "Your Teafair sign-in code",
    heading: "Your sign-in code",
    body: "Enter this code in the Teafair app to sign in to your team account.",
  },
  TRADE: {
    subject: "Your Teafair trade sign-in code",
    heading: "Your sign-in code",
    body: "Enter this code in the Teafair app to sign in and manage your shop's orders.",
  },
  MONVELO: {
    subject: "Your Monvelo sign-in code",
    heading: "Your Monvelo sign-in code",
    body: "Enter this code in the Teafair app to sign in to Monvelo.",
  },
};

const FOOTER = "Teafair will never ask for your password, PIN or codes.";

/** A sign-in code email: the code only, no link (nothing to click and forward). */
export function renderSignInCode(audience: SignInAudience, code: string): { subject: string; html: string; text: string } {
  if (!/^[0-9]{4,10}$/.test(code)) throw new Error("a sign-in code is digits only");
  const c = SIGN_IN[audience];
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${c.subject}</title></head>
<body style="margin:0;padding:0;background:#f6f6f4;font-family:Helvetica,Arial,sans-serif;color:#1f2a1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f6f4;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:8px;padding:32px 24px">
<tr><td style="font-size:20px;font-weight:bold;padding-bottom:16px">${c.heading}</td></tr>
<tr><td style="font-size:15px;line-height:22px;padding-bottom:24px">${c.body}</td></tr>
<tr><td align="center" style="font-size:32px;font-weight:bold;letter-spacing:8px;padding-bottom:24px;font-family:Menlo,Consolas,monospace">${code}</td></tr>
<tr><td style="font-size:12px;line-height:18px;color:#5b665b">The code works once and expires soon. If you did not try to sign in, ignore this email. ${FOOTER}</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.heading}\n\n${c.body}\n\n${code}\n\nThe code works once and expires soon. If you did not try to sign in, ignore this email. ${FOOTER}`;
  return { subject: c.subject, html, text };
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * A link email. B8a: a recovery email may also carry its 6-digit code (digits
 * only, checked here), for the app's "Set or reset password" step.
 */
export function renderEmail(kind: EmailKind, link: string, code?: string): { subject: string; html: string; text: string } {
  const c = COPY[kind];
  const href = escapeHtml(link);
  if (code !== undefined && !/^[0-9]{6,10}$/.test(code)) throw new Error("a reset code is digits only");
  const codeHtml = code
    ? `<tr><td style="font-size:15px;line-height:22px;padding-bottom:8px">In the Teafair app, enter this code:</td></tr>
<tr><td align="center" style="font-size:32px;font-weight:bold;letter-spacing:8px;padding-bottom:24px;font-family:Menlo,Consolas,monospace">${code}</td></tr>
`
    : "";
  const codeText = code ? `In the Teafair app, enter this code:\n\n${code}\n\n` : "";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${c.subject}</title></head>
<body style="margin:0;padding:0;background:#f6f6f4;font-family:Helvetica,Arial,sans-serif;color:#1f2a1f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f6f4;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:8px;padding:32px 24px">
<tr><td style="font-size:20px;font-weight:bold;padding-bottom:16px">${c.heading}</td></tr>
<tr><td style="font-size:15px;line-height:22px;padding-bottom:24px">${c.body}</td></tr>
${codeHtml}<tr><td align="center" style="padding-bottom:24px">
<a href="${href}" style="display:inline-block;background:#2f5d34;color:#ffffff;text-decoration:none;font-size:15px;font-weight:bold;padding:12px 24px;border-radius:6px">${c.button}</a>
</td></tr>
<tr><td style="font-size:12px;line-height:18px;color:#5b665b">The link works once and expires soon. Teafair will never ask for your password, PIN or codes.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${c.heading}\n\n${c.body}\n\n${codeText}${c.button}: ${link}\n\nThe link works once and expires soon. Teafair will never ask for your password, PIN or codes.`;
  return { subject: c.subject, html, text };
}
