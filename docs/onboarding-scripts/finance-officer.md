# Finance officer: onboarding video script

<!-- Generated from src/features/training/services/personas.ts by script-doc.ts. Edit the persona there, then run `WRITE_SCRIPTS=1 pnpm jest src/features/training`. -->

- **Role:** `FINANCE_OFFICER`
- **Format:** vertical 9:16 screen recording of the Android app at 360 dp, 72 s, voice-over with burned-in captions
- **Data:** the seeded local stack or the in-app sandbox only; never a real customer, phone number, code or bank detail on screen

> You clear bank transfers so paid orders can move, and read each depot's daily close.

## Authentication mode

**Email and password, then your 4-digit PIN.** Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone.

## Reporting upline

The brand's TENANT_ADMIN; Teafair's CSM appoints you.

## Responsible downline

No team.

## Step-by-step workflow

1. Transfers: each order waiting with its TR- reference and the amount to pay (less any shop credit).
2. Clear an order with the bank's own transfer reference once the money is in the account.
3. Close of business: read each depot's reconciliation and its variances.

## Compliance and privacy guardrails

- Clear only against the bank statement; a reference clears one order only.
- Never clear an order you placed or sold.
- Your PIN and sign-in codes are yours alone: Teafair never asks for them.
- Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it.
- Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused.

## Sandbox practice task

In the app: **Account → Training guide & sandbox → Start practice** (banner: `SANDBOX — NO LIVE STOCK OR MONEY MOVED`). Task: **Clear a practice transfer**.

1. An order for ₦12,000 waits. The statement shows ₦12,000 with reference GTB-0001.
   - ✅ Clear it with GTB-0001: Right: the order can now move.
   - ❌ Clear it with the order's TR- reference: No: use the bank's own reference from the statement.

## Shot list

| Time | Scene | On screen | Voice-over |
|---|---|---|---|
| 0:00–0:06 | Hook | Teafair RTM opens on the sign-in screen. Caption: "Finance officer: your first day". | You clear bank transfers so paid orders can move, and read each depot's daily close. |
| 0:06–0:15 | Authentication mode | Type the work email, then the password; the PIN pad appears; enter the 4-digit PIN. | Email and password, then your 4-digit PIN. Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone. |
| 0:15–0:23 | Reporting upline and responsible downline | Open Account → Training guide & sandbox; hold on the chain card (upline above you, downline below). | You report to: The brand's TENANT_ADMIN; Teafair's CSM appoints you. You are responsible for: No team. |
| 0:23–0:33 | Step 1 | Tap Transfers; show the screen at 360 dp, finger on the control named. | Transfers: each order waiting with its TR- reference and the amount to pay (less any shop credit). |
| 0:33–0:43 | Step 2 | Tap Clear an order with the bank's own transfer reference once the money is in the account.; show the screen at 360 dp, finger on the control named. | Clear an order with the bank's own transfer reference once the money is in the account. |
| 0:43–0:53 | Step 3 | Tap Close of business; show the screen at 360 dp, finger on the control named. | Close of business: read each depot's reconciliation and its variances. |
| 0:53–1:03 | Compliance and privacy guardrails | Full-screen caption cards, one rule each, over a blurred app background. | Clear only against the bank statement; a reference clears one order only. Never clear an order you placed or sold. Your PIN and sign-in codes are yours alone: Teafair never asks for them. Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it. Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused. |
| 1:03–1:12 | Sandbox practice task | Account → Training guide & sandbox → Start practice. The amber banner reads "SANDBOX — NO LIVE STOCK OR MONEY MOVED". Answer the first question. | Practise before your first live order: clear a practice transfer. Nothing you do in the sandbox moves stock or money. |
