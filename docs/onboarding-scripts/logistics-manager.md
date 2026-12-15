# Logistics Manager: onboarding video script

<!-- Generated from src/features/training/services/personas.ts by script-doc.ts. Edit the persona there, then run `WRITE_SCRIPTS=1 pnpm jest src/features/training`. -->

- **Role:** `LOGISTICS_MANAGER`
- **Format:** vertical 9:16 screen recording of the Android app at 360 dp, 82 s, voice-over with burned-in captions
- **Data:** the seeded local stack or the in-app sandbox only; never a real customer, phone number, code or bank detail on screen

> You run the Central and Regional warehouses and release stock to the stockist depots.

## Authentication mode

**Email and password, then your 4-digit PIN.** Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone.

## Reporting upline

Teafair's Client Service Manager (CSM) for the brand.

## Responsible downline

The stockists running the brand's depots.

## Step-by-step workflow

1. Today: warehouse orders, deliveries and stock at a glance.
2. Orders: confirm and dispatch cleared bank transfer orders from the warehouse.
3. Stock → Stockists: release cleared depot orders to their stockist.
4. Stock → Close of business: run and sign off each depot's daily reconciliation; a variance needs a note.
5. Deliveries: web orders' dispatch and delivery.

## Compliance and privacy guardrails

- You never clear a payment; Finance does. You never release your own order.
- Sign off a variance only with a note that explains it.
- Your PIN and sign-in codes are yours alone: Teafair never asks for them.
- Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it.
- Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused.

## Sandbox practice task

In the app: **Account → Training guide & sandbox → Start practice** (banner: `SANDBOX — NO LIVE STOCK OR MONEY MOVED`). Task: **Release and close a practice day**.

1. A depot order is not yet cleared by Finance. Can you release it?
   - ✅ No: release only after Finance clears it: Right: the release waits for the payment gate.
   - ❌ Yes, Finance will catch up: No: the app refuses a release before clearance.
2. Yesterday's close shows shrinkage over tolerance.
   - ✅ Investigate, then sign off with a note: Right: the note is part of the record Finance reads.
   - ❌ Sign off without a note: No: a variance needs a note of at least 10 characters.

## Shot list

| Time | Scene | On screen | Voice-over |
|---|---|---|---|
| 0:00–0:06 | Hook | Teafair RTM opens on the sign-in screen. Caption: "Logistics Manager: your first day". | You run the Central and Regional warehouses and release stock to the stockist depots. |
| 0:06–0:15 | Authentication mode | Type the work email, then the password; the PIN pad appears; enter the 4-digit PIN. | Email and password, then your 4-digit PIN. Sign in with your work email and password. A first or forgotten password is set from the sign-in screen with a code sent to your email. Each brand you work for has its own 4-digit PIN; it unlocks the app on this phone. |
| 0:15–0:23 | Reporting upline and responsible downline | Open Account → Training guide & sandbox; hold on the chain card (upline above you, downline below). | You report to: Teafair's Client Service Manager (CSM) for the brand. You are responsible for: The stockists running the brand's depots. |
| 0:23–0:31 | Step 1 | Tap Today; show the screen at 360 dp, finger on the control named. | Today: warehouse orders, deliveries and stock at a glance. |
| 0:31–0:39 | Step 2 | Tap Orders; show the screen at 360 dp, finger on the control named. | Orders: confirm and dispatch cleared bank transfer orders from the warehouse. |
| 0:39–0:47 | Step 3 | Tap Stock → Stockists; show the screen at 360 dp, finger on the control named. | Stock → Stockists: release cleared depot orders to their stockist. |
| 0:47–0:55 | Step 4 | Tap Stock → Close of business; show the screen at 360 dp, finger on the control named. | Stock → Close of business: run and sign off each depot's daily reconciliation; a variance needs a note. |
| 0:55–1:03 | Step 5 | Tap Deliveries; show the screen at 360 dp, finger on the control named. | Deliveries: web orders' dispatch and delivery. |
| 1:03–1:13 | Compliance and privacy guardrails | Full-screen caption cards, one rule each, over a blurred app background. | You never clear a payment; Finance does. You never release your own order. Sign off a variance only with a note that explains it. Your PIN and sign-in codes are yours alone: Teafair never asks for them. Customer and shop phone numbers are never shown on screens; a call goes through the audited contact button only when a delivery needs it. Writes made with no signal wait in the offline queue and send once; check Needs attention if one is refused. |
| 1:13–1:22 | Sandbox practice task | Account → Training guide & sandbox → Start practice. The amber banner reads "SANDBOX — NO LIVE STOCK OR MONEY MOVED". Answer the first question. | Practise before your first live order: release and close a practice day. Nothing you do in the sandbox moves stock or money. |
