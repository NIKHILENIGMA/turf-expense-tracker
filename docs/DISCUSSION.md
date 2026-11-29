# Turf Expense & Split Tracker — Product & Technical Specification

## 1. Problem Statement
When a group of friends books a turf session (typically a 2–3 hour block), one organizer pays the full upfront booking amount and auxiliary expenses (water, balls). Afterward, tracking who paid, handling partial payments, remembering cash settlements days later, and accounting for different contribution tiers (students vs. working professionals) becomes chaotic over WhatsApp.

---

## 2. Real-World Edge Cases & Product Solutions

| # | Edge Case / Ground Reality | Product Solution |
| :--- | :--- | :--- |
| **1** | **Multiple Upfront Expenses:** Organizer pays not just the turf slot (e.g., ₹2,000), but also water bottles (e.g., `4 × ₹20 = ₹80`) and cricket balls (`1 × ₹100 = ₹100`), totaling **₹2,180**. | **Itemized Session Expense Builder:** Model each session with dynamic line items (`TURF`, `WATER`, `BALL`, `OTHER`) to compute exact total outlay and organizer recovery progress. |
| **2** | **Differential Pricing (Students vs. Working):** College students pay ~40–50% of a standard share, while working professionals cover the remaining balance so the organizer recovers 100%. | **Weighted Split Engine:** Assign each player a tier (`FULL = 1.0`, `STUDENT = 0.4–0.5`, or `CUSTOM` flat amount) so shares auto-balance to cover the exact session total. |
| **3** | **Session-Based Billing:** Payments cover an entire 2–3 hour booking slot rather than individual matches. | **Session-First Architecture:** All attendees and expenses attach to a `Session` entity rather than individual games. |
| **4** | **No Audit Trail:** Hard to remember who paid whom, via what mode, and on which date. | **Timestamped Ledger:** Track `session_date` separately from `received_at`, alongside payment mode (`UPI` vs. `CASH`) and payer attribution. |
| **5** | **Lack of Reminders:** Chasing defaulters manually in group chats is awkward and easy to lose track of. | **1-Click WhatsApp Nudges & Deep Links:** Generate personalized WhatsApp reminder messages with pre-filled `upi://pay` deep links for exact pending balances. |
| **6** | **Delayed & Over-Payments:** A player owes ₹400 across past sessions, pays ₹500 cash 10 days later, and expects the extra ₹100 carried forward. | **FIFO Auto-Settlement + Credit Wallet:** Automatically settle the oldest unpaid session shares first and store any surplus in the player's `credit_balance` for future sessions. |
| **7** | **Proxy / Group Payments:** One person (e.g., Aman) pays ₹360 for himself and two friends in a single transfer. | **Multi-Player Payment Allocation:** Allow one payment receipt to be split across multiple selected players, marking beneficiaries as `Settled (Paid by Aman)`. |

---

## 3. Core Calculation Logic

### Weighted Split Formula (Students vs. Working Professionals)
Given a session total $T$ (after subtracting any custom fixed-amount players $F$):

1. Calculate total weight units across remaining attendees:
   $$W_{\text{total}} = (N_{\text{working}} \times 1.0) + (N_{\text{student}} \times w_{\text{student}})$$
2. Compute one full working share:
   $$S_{\text{full}} = \frac{T - F}{W_{\text{total}}}$$
3. Compute one student share:
   $$S_{\text{student}} = S_{\text{full}} \times w_{\text{student}}$$

**Example:**
* **Total Bill:** ₹2,000 (Turf) + ₹80 (4 Water Bottles) + ₹100 (1 Ball) = **₹2,180**
* **Attendees:** 8 Working (`weight = 1.0`) + 4 Students (`weight = 0.5`) $\rightarrow W_{\text{total}} = 10.0$
* **Full Share:** $\frac{₹2,180}{10.0} = ₹218$ per working player
* **Student Share:** $₹218 \times 0.5 = ₹109$ per student
* **Verification:** $(8 \times ₹218) + (4 \times ₹109) = ₹1,744 + ₹436 = ₹2,180$ (100% organizer recovery).

*(Note: Store all currency values in **paise as integers** in the database to prevent floating-point rounding discrepancies.)*

---

## 4. Payment Verification Workflow (Semi-Automatic)

Pure blind auto-settlement on a UPI button click is unsafe because standard `upi://pay` deep links do not provide free, reliable webhook callbacks, and players may pay partial amounts, pay via someone else's UPI handle, or pay cash on-field.

### Recommended 3-State Flow
1. **`UNPAID` / `PARTIAL`:** Default state once a session is published. Players see their exact due amount (net of any existing credit balance) and a **"Pay via UPI"** deep-link button.
2. **`PENDING_VERIFICATION` ("I've Paid" Claim):** After paying via GPay/PhonePe/Paytm, the friend taps **"I've Paid"** on the shared session link (optionally noting if they paid for friends too).
3. **`SETTLED` (1-Tap Organizer Confirmation):** The organizer sees all pending claims + on-field cash payments in an approval queue, confirms or allocates multi-player splits in one tap, and locks in the ledger entry.

---

## 5. Recommended Tech Stack

* **Frontend:** Next.js (App Router) + Tailwind CSS (mobile-first PWA with shareable public session URLs `/s/[id]` so friends don't need to install an app).
* **Backend & ORM:** Next.js API Routes or NestJS + Drizzle ORM.
* **Database:** PostgreSQL (hosted on Supabase or Neon).
* **Authentication:** Organizer PIN / Magic Link for admin actions; read-only session links with claim capability for players.

---

## 6. Relational Database Schema

| Table | Key Columns | Description |
| :--- | :--- | :--- |
| **`players`** | `id`, `name`, `phone`, `default_tier` (`FULL` \| `STUDENT`), `credit_balance_paise` | Stores player profile, default discount tier, and carry-forward advance credit. |
| **`sessions`** | `id`, `title`, `session_date`, `student_weight`, `status` (`OPEN` \| `SETTLED`) | Represents a 2–3 hour turf booking block. |
| **`expense_items`** | `id`, `session_id`, `category` (`TURF` \| `WATER` \| `BALL` \| `OTHER`), `unit_cost_paise`, `quantity` | Itemized expenses paid upfront by the organizer. |
| **`session_shares`** | `id`, `session_id`, `player_id`, `tier_used`, `calculated_share_paise`, `paid_paise`, `status` | Individual share owed by each attendee for a specific session. |
| **`payments`** | `id`, `payer_player_id`, `total_amount_paise`, `mode` (`CASH` \| `UPI`), `received_at`, `verification_status`, `note` | Records the actual cash or UPI transfer event on the day it occurred. |
| **`payment_allocations`** | `id`, `payment_id`, `session_share_id` (nullable), `allocated_paise` | Maps one payment across multiple friends (proxy payment) or older unpaid sessions (FIFO), with any excess credited to `players.credit_balance_paise`. |