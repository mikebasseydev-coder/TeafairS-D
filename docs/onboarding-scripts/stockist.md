# Stockist: onboarding video script

<!-- Generated from src/features/training/services/personas.ts by script-doc.ts. Edit the persona there, then run `WRITE_SCRIPTS=1 pnpm jest src/features/training`. -->

- **Role:** `STOCKIST`
- **Format:** vertical 9:16 screen recording of the Android app at 360 dp, 84 s, voice-over with burned-in captions
- **Data:** the seeded local stack or the in-app sandbox only; never a real customer, phone number, code or bank detail on screen

> You run a consignment depot under an SLA: hold Teafair stock and fulfil released orders in your territory.

## Authentication mode

**Email and password, then your 4-digit PIN.** Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone.

## Reporting upline

The Logistics Manager (LM), who releases orders to you; Teafair's CSM agrees your SLA.

## Responsible downline

No team. You deliver to shops and hand over to premise retailers.

## Step-by-step workflow

1. Today: what is waiting, in transit and the handling fees earned today.
2. Orders: confirm a released order, or refuse it with a reason.
3. Orders: dispatch it; the owner's 6-digit code goes to their email.
4. In transit: "Call shop" shows the number just in time, and the call is recorded.
5. At the door: type the code the owner reads out; your handling fee is earned on that delivery.
6. Stock: your depot's stock, held and available.

## Compliance and privacy guardrails

- Ship only what Finance has cleared and the LM has released; the app refuses anything else.
- Never take money from a customer: they pay Teafair directly.
- Shrinkage beyond your SLA tolerance shows at the daily close of business.
- Your PIN and sign-in codes are yours alone: Teafair never asks for them.
- Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it.
- Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused.

## Sandbox practice task

In the app: **Account → Training guide & sandbox → Start practice** (banner: `SANDBOX — NO LIVE STOCK OR MONEY MOVED`). Task: **Dispatch a practice order**.

1. An order is paid but shows "Awaiting logistics".
   - ✅ Wait for the LM's release: Right: both gates must be open before you ship.
   - ❌ Ship it, the money is in: No: the LM's release is the second gate.
2. At the shop the owner reads you a code.
   - ✅ Type it to complete the delivery: Right: that verifies the delivery and accrues your fee.
   - ❌ Skip it, the owner signed paper: No: only the code completes a delivery.

## Shot list

| Time | Scene | On screen | Voice-over |
|---|---|---|---|
| 0:00–0:06 | Hook | Teafair RTM opens on the sign-in screen. Caption: "Stockist: your first day". | You run a consignment depot under an SLA: hold Teafair stock and fulfil released orders in your territory. |
| 0:06–0:15 | Authentication mode | Type the work email, then the password; the PIN pad appears; enter the 4-digit PIN. | Email and password, then your 4-digit PIN. Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone. |
| 0:15–0:23 | Reporting upline and responsible downline | Open Account → Training guide & sandbox; hold on the chain card (upline above you, downline below). | You report to: The Logistics Manager (LM), who releases orders to you; Teafair's CSM agrees your SLA. You are responsible for: No team. You deliver to shops and hand over to premise retailers. |
| 0:23–0:30 | Step 1 | Tap Today; show the screen at 360 dp, finger on the control named. | Today: what is waiting, in transit and the handling fees earned today. |
| 0:30–0:37 | Step 2 | Tap Orders; show the screen at 360 dp, finger on the control named. | Orders: confirm a released order, or refuse it with a reason. |
| 0:37–0:44 | Step 3 | Tap Orders; show the screen at 360 dp, finger on the control named. | Orders: dispatch it; the owner's 6-digit code goes to their email. |
| 0:44–0:51 | Step 4 | Tap In transit; show the screen at 360 dp, finger on the control named. | In transit: "Call shop" shows the number just in time, and the call is recorded. |
| 0:51–0:58 | Step 5 | Tap At the door; show the screen at 360 dp, finger on the control named. | At the door: type the code the owner reads out; your handling fee is earned on that delivery. |
| 0:58–1:05 | Step 6 | Tap Stock; show the screen at 360 dp, finger on the control named. | Stock: your depot's stock, held and available. |
| 1:05–1:15 | Compliance and privacy guardrails | Full-screen caption cards, one rule each, over a blurred app background. | Ship only what Finance has cleared and the LM has released; the app refuses anything else. Never take money from a customer: they pay Teafair directly. Shrinkage beyond your SLA tolerance shows at the daily close of business. Your PIN and sign-in codes are yours alone: Teafair never asks for them. Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it. Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused. |
| 1:15–1:24 | Sandbox practice task | Account → Training guide & sandbox → Start practice. The amber banner reads "SANDBOX — NO LIVE STOCK OR MONEY MOVED". Answer the first question. | Practise before your first live order: dispatch a practice order. Nothing you do in the sandbox moves stock or money. |
