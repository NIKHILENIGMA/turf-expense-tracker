# Product Requirements Document (PRD): Turf Expense & Split Tracker

> **Status:** v1.0 (Draft for Architecture) · **Last Updated:** 2026-11-29 · **Source:** `docs/DISCUSSION.md` + product decisions log (§7)

---

## 1. Executive Summary & Problem-Solution Fit

- **Problem Statement:** When friends book a 2–3 hour turf slot, one organizer pays everything upfront (turf, water, balls). Tracking who has paid, partial payments, cash settled days later, and student-vs-working discounts falls apart in WhatsApp chats, so organizers lose money and spend effort chasing people.
- **Target Value Proposition:** In under 2 minutes the organizer can log a session, auto-calculate fair weighted shares, and share one link. Friends pay through UPI and tap "I've Paid". The organizer approves claims in one tap and gets a full payment history, with late payments and overpayments settled automatically.
- **Business Model Archetype:** Consumer utility / lightweight multi-tenant SaaS. Any organizer can sign up and manage their own groups. Data is fully separated between organizers. Free for v1 (monetization is a non-goal).

---

## 2. Actor x Surface Matrix & Scale Profile

### 2.1 Actor & Client Surface Matrix

| Actor / Persona | Client Surface | Primary Responsibility | Key Operational Need |
|---|---|---|---|
| **Organizer** (account holder) | Mobile-first responsive web app (PWA, installable) | Create groups and player lists, log sessions and expenses, share links, approve payments, record cash | Know right away who owes what and recover 100% of what they spent, with little chasing |
| **Player** (friend / attendee, no login) | Public session link `/s/[id]` (mobile web, no install, no login) | See their share, pay through UPI deep link, claim "I've Paid" | No-friction payment with the exact amount and no app to install |
| **System** (automated) | Background domain logic | Weighted split calculation, FIFO payment allocation, credit wallet tracking | Correct amounts to the paisa, every time |

### 2.2 Scale, Concurrency & Data Profile

- **Target Scale Tier:** **Case 1: 1–10k users (Day 1 baseline production).** Assumes ~500–1,000 organizers, each with 10–30 players, running 1–4 sessions per week.
- **Peak Traffic & Operational Shape:** Spiky and evening/weekend-heavy. Most traffic comes in the 30–60 minutes after a session ends, when the link is shared and 10–20 players open it at once and pay. Low steady-state write volume, with reads dominating.
- **Data Sensitivity:** Player names and phone numbers (PII, low sensitivity) and organizer UPI VPA. No card or bank data is ever stored.
- **Money Precision:** All amounts are stored and calculated as **integer paise**. Displayed as ₹ with up to 2 decimals.

---

## 3. Master Feature Registry (Hard Cap: 3–5 P0 Features)

### 3.1 P0 — MVP (5 Features)

| ID | Surface / Actor | Feature Name | Priority | User Story | Acceptance Criteria (Max 3 Gherkin Bullets) | Edge Cases & Constraints (Max 2) | Status |
|---|---|---|---|---|---|---|---|
| `FEAT-01` | `[Organizer]` Web App | **Organizer Account, Group Roster & Itemized Session Builder** | **P0 (MVP)** | As an organizer, I want to sign up, keep a player list for my group, and log a session with itemized expenses, so that I have an exact record of what I spent. | • Given a new organizer, When they sign up and save their UPI VPA, Then they can create a group and add players (name, phone, default tier `FULL`/`STUDENT`/`CUSTOM`).<br>• Given a group, When the organizer creates a session (title, date, start time, duration), Then they can add line items (`TURF`, `WATER`, `BALL`, `OTHER`) as unit cost × quantity and see a live total (e.g. ₹2,000 + 4×₹20 + 1×₹100 = ₹2,180).<br>• Given a session, When the organizer picks attendees from the roster (or quick-adds a new player), Then each attendee carries their default tier, which can be changed for this session only. | • The organizer can also play: their own share is auto-marked `SETTLED (Self)` and counts toward recovery.<br>• Editing expenses or attendees after any payment is approved recalculates shares, but already-allocated payments are never deleted. Overpayment caused by the change goes to the credit wallet. | `Planned` |
| `FEAT-02` | `[System]` / `[Organizer]` | **Weighted Split Engine** | **P0 (MVP)** | As an organizer, I want students to pay a reduced share while working players cover the rest, so that I recover exactly 100% of the total. | • Given total T, fixed-amount players F, and weights (`FULL`=1.0, `STUDENT`=configurable 0.3–0.7, default 0.5), When shares are calculated, Then `S_full = (T − F) / W_total` and `S_student = S_full × w_student`.<br>• Given 8 FULL + 4 STUDENT on ₹2,180 at w=0.5, When calculated, Then FULL = ₹218 and STUDENT = ₹109, and the sum = ₹2,180 exactly.<br>• Given shares that don't divide evenly to the paisa, When rounded, Then leftover paise go deterministically to FULL-tier shares (largest-remainder) so the sum always equals T. | • `CUSTOM` fixed amounts that add up to more than T are rejected with a validation error.<br>• A session where all attendees are `CUSTOM`, with a gap between their total and T, shows an "unrecovered ₹X" warning to the organizer. | `Planned` |
| `FEAT-03` | `[Player]` Public Link | **Shareable Session Link, UPI Pay & "I've Paid" Claim** | **P0 (MVP)** | As a player, I want to open a link, find my name, pay my exact due through UPI, and tell the organizer I've paid, without signing up. | • Given a published session, When anyone opens `/s/[id]`, Then they see the expense breakdown, each attendee's share and status (`UNPAID`/`PARTIAL`/`PENDING_VERIFICATION`/`SETTLED`), and the organizer's recovery progress.<br>• Given a player selects their name, When they tap "Pay via UPI", Then a `upi://pay` deep link opens with the organizer's VPA, the exact net due (share − credit applied), and a note like `Turf <date> - <name>`.<br>• Given a player taps "I've Paid" with an amount (prefilled) and mode, Then a claim is created, their status becomes `PENDING_VERIFICATION`, and the organizer sees it in the queue. | • No login means anyone holding the link could claim for someone else. This is acceptable because nothing settles without organizer approval (FEAT-04).<br>• On desktop or devices without a UPI app, show the VPA with a copy button and a QR code instead. | `Planned` |
| `FEAT-04` | `[Organizer]` Web App | **Verification Queue & Timestamped Payment Ledger** | **P0 (MVP)** | As an organizer, I want to approve payment claims and record cash in one tap, with a dated record, so that I always know who paid, how, and when. | • Given pending claims, When the organizer opens the queue, Then each claim shows player, amount, mode (`UPI`/`CASH`), claimed time, and session, with **Approve** / **Edit amount** / **Reject** actions.<br>• Given the organizer records a payment directly (e.g. cash on the field), When saved, Then a ledger entry is created with `received_at` (editable, defaults to now), kept separate from the session date.<br>• Given an approved or rejected claim, When processed, Then the player's status updates on the public link right away, and rejected claims go back to `UNPAID`/`PARTIAL` with an optional reason. | • Approved ledger entries are never hard-deleted. A reversal creates a compensating entry so the history stays intact.<br>• Duplicate claims from the same player for the same session are merged into a single pending item. | `Planned` |
| `FEAT-05` | `[System]` / `[Organizer]` | **FIFO Auto-Settlement & Player Credit Wallet** | **P0 (MVP)** | As an organizer, I want a lump-sum or late payment to clear a player's oldest dues first and save any extra as credit, so that I don't have to do the maths by hand. | • Given a player owes ₹200 (Session A, older) + ₹200 (Session B), When a ₹500 payment is approved, Then A and B are both `SETTLED` and ₹100 goes to the player's credit wallet.<br>• Given a player with credit, When they are added to a new session, Then the credit is applied to the new share automatically, and the net due shown on the link and in the UPI amount reflects it.<br>• Given any player, When the organizer opens their profile, Then they see total outstanding, credit balance, and a per-session/per-payment history showing exactly how each payment was split. | • A partial payment that is less than the oldest due leaves that session as `PARTIAL` with the remaining amount shown.<br>• Credit belongs to the group: it does not carry across different organizers or groups. | `Planned` |

### 3.2 P1 — Fast-Follow

| ID | Surface / Actor | Feature Name | Priority | User Story | Acceptance Criteria (Max 3 Gherkin Bullets) | Edge Cases & Constraints (Max 2) | Status |
|---|---|---|---|---|---|---|---|
| `FEAT-06` | `[Player]` / `[Organizer]` | **Paying for Friends (One Payment, Several Players)** | **P1 (Fast-Follow)** | As a player paying for friends, I want one transfer to cover several people, so that they all show as settled. | • Given a claim, When the player selects extra beneficiaries, Then the amount is split across their dues and they show `SETTLED (Paid by <name>)` once approved.<br>• Given the organizer approves, When the amount is less than the combined dues, Then the organizer chooses who gets paid first (default: the payer first). | • Overpayment on a group payment goes to the **payer's** credit wallet, not to the beneficiaries. | `Backlog` |
| `FEAT-07` | `[Organizer]` Web App | **1-Tap WhatsApp Reminders** | **P1 (Fast-Follow)** | As an organizer, I want to send personalised payment reminders in one tap, so that chasing people isn't awkward. | • Given unpaid players, When the organizer taps "Remind", Then a `wa.me` link opens with a pre-filled message: name, amount due, session date, and the session link / UPI link.<br>• Given multiple defaulters, When "Remind all" is tapped, Then a combined group message listing pending names and amounts is generated. | • Players without a phone number get the "copy message" option only.<br>• No automatic or scheduled sending in P1 (manual tap only, to avoid spam). | `Backlog` |
| `FEAT-08` | `[Player]` Public Link | **Player Dues Page Across Sessions** | **P1 (Fast-Follow)** | As a player, I want to see my total dues and credit across all sessions in the group, so that I can settle everything in one payment. | • Given a group link, When a player selects their name, Then they see outstanding per session, credit balance, and one "Pay total due" UPI button. | • Reveals balances for each player to anyone with the group link. The organizer can turn this off. | `Backlog` |
| `FEAT-09` | `[Organizer]` / `[Player]` | **Guest Players (One-Time Attendees)** | **P1 (Fast-Follow)** | As an organizer, I want to add a friend-of-a-friend to just one session without adding them to my group's player list, so that their share is tracked without cluttering my regular roster. | • Given a session, When the organizer adds a guest (name required, phone optional, tier selectable), Then the guest gets a share in this session only and appears on the public link labelled `Guest`.<br>• Given a guest, When the organizer optionally links them to a "brought by" player, Then that player is shown as responsible for the guest's due (reminders and visibility only; the dues are not merged).<br>• Given a guest attends again, When the organizer taps "Promote to player", Then the guest becomes a regular group player and keeps their payment history and credit. | • Guest overpayment is stored as credit on the guest record and only becomes usable in later sessions if the guest is promoted.<br>• Guests are excluded from the group player list, reminders-to-all, and roster picker by default. | `Backlog` |

### 3.3 P2 — Backlog

| ID | Feature Name | Priority | Notes |
|---|---|---|---|
| `FEAT-10` | Co-Organizers / Shared Group Admin | **P2** | Multiple organizers per group, with records of who approved what. |
| `FEAT-11` | Reports & CSV Export | **P2** | Monthly spend, recovery rate, list of people who often pay late. |
| `FEAT-12` | Recurring Session Templates | **P2** | "Every Sunday 7–9 AM, ₹2,000 turf" pre-filled with the regular player list. |
| `FEAT-13` | Payment-Gateway Auto-Verification | **P2** | Razorpay/UPI collect with webhooks to skip manual approval (adds fees and KYC). |

---

## 4. Core End-to-End Workflows

### 4.1 Primary Value Loop (Session Creation → Collection → Settlement)

1. **Organizer** signs up, sets their UPI VPA, creates a group, and adds regular players with default tiers (one-time setup).
2. After (or before) the turf slot, the **Organizer** creates a session, adds expense line items, picks attendees, and adjusts tiers for this session if needed.
3. **System** calculates weighted shares (FEAT-02), applies any existing player credit (FEAT-05), and shows the net due for each attendee.
4. **Organizer** publishes the session and shares `/s/[id]` in the WhatsApp group.
5. **Player** opens the link, selects their name, taps **Pay via UPI** (exact amount pre-filled), finishes payment in GPay/PhonePe/Paytm, and taps **I've Paid**. Their status becomes `PENDING_VERIFICATION`.
6. **Organizer** opens the verification queue, checks against their UPI app notifications, and taps **Approve** (or edits the amount / rejects).
7. **System** allocates the approved amount FIFO across the player's oldest dues, stores any extra as credit, and updates statuses on the public link.
8. When every share is `SETTLED`, the session automatically moves to `SETTLED` and shows **100% recovered**.

### 4.2 Cash / Off-Link Payment Loop

1. A player hands over cash on the field (or pays days later without using the link).
2. **Organizer** opens the player's profile and taps **Record Payment**, entering amount, mode `CASH`/`UPI`, and `received_at` date.
3. The entry is auto-approved (it comes from the organizer) and FIFO allocation runs the same way as in step 7 above.

### 4.3 Payment State Machine (per Session Share)

```
UNPAID ──claim──▶ PENDING_VERIFICATION ──approve(full)──▶ SETTLED
  │                     │  └─approve(partial)──▶ PARTIAL ──claim──▶ PENDING_VERIFICATION
  │                     └──reject──▶ UNPAID / PARTIAL (previous state)
  └──organizer records payment / FIFO allocation──▶ PARTIAL | SETTLED
```

---

## 5. Explicit Non-Goals (Out of Scope for v1)

- **No in-app payment processing or payment gateway:** UPI deep links only. The organizer approves manually because free UPI links don't give reliable confirmation callbacks (see FEAT-13).
- **No player accounts or login:** Players use public links only. Organizer approval is the trust control.
- **No native iOS/Android apps:** A mobile-first PWA covers both actors without app-store friction.
- **No turf booking, match scoring, or team picking:** This is a money tracker, not a sports-management platform.
- **No multi-currency or non-UPI markets:** INR and UPI only for v1.
- **No monetization or paid plans:** Free during v1 to validate adoption.

---

## 6. Success Metrics (KPIs) & Product Risks

- **North Star Metric:** **Organizer recovery rate**, the % of organizer outlay recovered within 7 days of the session date (target ≥ 90%).
- **Activation Metrics:**
  - Organizer creates and publishes their first session within 10 minutes of signing up (target ≥ 60%).
  - ≥ 50% of attendees per published session submit a claim through the link (versus the organizer recording it manually).
  - Median time from claim to organizer approval < 12 hours.
- **Retention:** ≥ 40% of activated organizers publish 4+ sessions within their first 30 days.
- **Top Product Risks & Mitigations:**
  1. **False "I've Paid" claims** (no login). Mitigation: nothing settles without organizer approval, and the queue shows the expected amount next to the claimed amount.
  2. **Rounding or allocation errors damaging trust.** Mitigation: integer-paise maths, deterministic largest-remainder rounding, and a visible "shares sum = total" check on every session.
  3. **Organizers going back to WhatsApp out of habit.** Mitigation: making a session must take less than 2 minutes (roster reuse, default tiers), plus one-tap link sharing. WhatsApp reminders (FEAT-07) follow quickly after launch.

---

## 7. Product Decisions Log

| # | Decision | Choice | Rationale |
|---|---|---|---|
| D1 | Ecosystem topology | **Multi-tenant**: any organizer signs up; data separated per organizer/group | Lets the product grow beyond one friend group without a rewrite. |
| D2 | Player identity | **Shared session link, no login**; organizer approval is the trust gate | Lowest friction for friends; risk handled by FEAT-04. |
| D3 | 5th P0 slot | **FIFO auto-settlement + credit wallet** in P0; paying-for-friends and WhatsApp reminders moved to P1 | Late and lump-sum payments are the most common real-world case and affect the accuracy of every balance. |
| D4 | Payment verification | **Semi-automatic three-step flow** (Claim → Pending → Organizer Approve) | Free UPI deep links give no reliable payment callback. |
| D5 | Money representation | **Integer paise** everywhere | Avoids floating-point rounding errors. |
| D6 | Guest players | **Added to P1 (FEAT-09)**; no-shows, cancellations/refunds, and player-paid expenses deliberately left out for now | Guests are common in turf groups; the other situations can be handled manually in v1. |

---

## 8. Glossary

- **Session:** One turf booking slot (usually 2–3 h). All expenses and shares belong to a session, not to individual matches.
- **Tier / Weight:** A player's share multiplier: `FULL`=1.0, `STUDENT`=w (default 0.5), or `CUSTOM`=fixed amount.
- **Claim:** A player's "I've Paid" statement, waiting for organizer approval.
- **Credit Wallet:** A player's extra paid amount, applied automatically to their future shares in the same group.
- **FIFO Allocation:** Approved payments clear the oldest unpaid shares first.
