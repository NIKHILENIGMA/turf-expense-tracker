# Slice `005`: FIFO Auto-Settlement, Player Credit Wallet, Reversals & Per-Player Ledger (`FEAT-05`)

- **Feature ID:** `FEAT-05`
- **Phase / Priority:** `Phase 1: MVP Core / P0` *(Final P0 MVP Slice)*
- **Status:** `Completed` *(`implement` sets `In Progress` when TASK-01 starts and `Completed` when all microtasks are `COMPLETED`)*
- **Derived From:** [`docs/PRD.md`](../PRD.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)
- **Started:** `2026-12-03`
- **Completed:** `2026-12-03`

---

## 1. Slice Boundary & Requirements Context

- **Goal:** Complete the **P0 MVP** financial engine end-to-end: append-only `credit_transactions` ledger table, hybrid cross-session FIFO auto-settlement, automatic credit wallet deduction on session publish (with live preview), compensating payment reversals (`POST /api/v1/payments/:paymentId/reverse`) with a spent-credit guard, and the organizer per-player ledger screen at `/players/[playerId]`.
- **Actor / Client Surface:** Authenticated Organizer (`requireOrganizer()`) on `/players/[playerId]`, `/groups/[groupId]`, `/sessions/[sessionId]`, and `/groups/[groupId]/queue` (with automatic reflection of applied credits and FIFO settlements on public `/s/[slug]` links).
- **Prerequisites & Dependencies:** Completed `Slice 001`–`Slice 004` — `groups`, `players` (`credit_balance_paise`), `sessions`, `session_shares` (`credit_applied_paise`, `paid_paise`), `payments` (`reverses_payment_id`), `payment_allocations` (`SHARE` | `CREDIT`), `src/domain/allocation.ts`, `src/server/services/session-split.service.ts`, and `src/server/services/payment-ledger.service.ts`.
- **Permissions & RBAC:**
  - All new endpoints (`GET /api/v1/players/:playerId/ledger` and `POST /api/v1/payments/:paymentId/reverse`) require an authenticated organizer session (`requireOrganizer()`) and enforce query-level tenant isolation (`groups.owner_user_id = organizer.user.id AND groups.archived_at IS NULL`, returning `404 NOT_FOUND` on mismatch).
- **Critical Business Rules & Edge Cases (Locked in Pre-Slicing Discovery):**
  - **Rule 1 (Hybrid Cross-Session FIFO Allocation):**
    - **Targeted payments** (approving a session claim where `claim_share_id` is set, or recording an inline payment with explicit `sessionShareId`): cover that specific target share's `netDuePaise` **first**, then spill any remaining amount **FIFO** across the player's other open `PUBLISHED`-session shares in the same group (`ORDER BY sessions.session_date ASC, session_shares.created_at ASC, session_shares.id ASC`), and deposit any final leftover into the player's **Credit Wallet**.
    - **Untargeted lump-sum payments** (`sessionShareId = null`, recorded from `/players/[playerId]`): clear **pure FIFO oldest-first** across all open `PUBLISHED`-session shares in the group (`Session A` → `Session B` → `Credit Wallet`).
    - Every affected session whose shares all reach `SETTLED` automatically transitions from `PUBLISHED` to `SETTLED` (`settled_at = now`).
  - **Rule 2 (Append-Only `credit_transactions` & Cached `players.credit_balance_paise`):**
    - Whenever `allocatePayment()` produces `surplusPaise > 0`, the transaction inserts a `credit_transactions` row (`delta_paise = +surplusPaise`, `reason = 'SURPLUS'`, `payment_id = payment.id`, `created_by = userId`) alongside the `payment_allocations` `CREDIT` row and increments `players.credit_balance_paise += surplusPaise`.
    - Invariant: `players.credit_balance_paise = Σ(credit_transactions.delta_paise) >= 0` holds at all times within the same ACID transaction.
  - **Rule 3 (Automatic Credit Wallet Application at Session Publish + Live Preview):**
    - `SessionSplitService.previewSplit()` and `<SplitPreviewCard>` display each non-organizer attendee's available credit, projected `creditAppliedPaise = min(creditBalancePaise, sharePaise)`, and resulting `netDuePaise`.
    - `SessionSplitService.publishSession()` locks non-organizer attendee `players` rows `FOR UPDATE` (ordered by `players.id ASC` to prevent deadlocks), computes `creditAppliedPaise = min(player.credit_balance_paise, computed.sharePaise)` (`0` for organizer self-shares), writes `creditAppliedPaise` to `session_shares`, inserts an `APPLIED` row in `credit_transactions` (`delta_paise = -creditAppliedPaise`, `session_share_id = share.id`, `created_by = userId`) when `creditAppliedPaise > 0`, and decrements `players.credit_balance_paise -= creditAppliedPaise`.
    - Public `/s/[slug]` and `upi://pay` deep links automatically use the credit-reduced `netDuePaise` (`sharePaise - creditAppliedPaise - paidPaise`).
  - **Rule 4 (Compensating Payment Reversals & Spent-Credit Guard):**
    - Approved ledger entries are **never hard-deleted**. `POST /api/v1/payments/:paymentId/reverse` locks the payer `players` row `FOR UPDATE`:
    - Only `APPROVED` payments with `source IN ('CLAIM', 'ORGANIZER')` can be reversed (`422 UNPROCESSABLE_ENTITY` for `PENDING`, `REJECTED`, or `REVERSAL` rows).
    - **Idempotency:** If the original payment is already `REVERSED` (or `idempotencyKey` matches its existing `REVERSAL` row), returns the existing reversal idempotently (`200 OK`, `alreadyReversed: true`); reusing an `idempotencyKey` elsewhere returns `409 CONFLICT`.
    - **Spent-Credit Guard:** If the payment generated `surplusPaise > 0` and `player.credit_balance_paise < surplusPaise` (meaning part or all of that surplus credit was already applied to a newer session), reversal is rejected with `422 UNPROCESSABLE_ENTITY` (`'Cannot reverse payment because ₹X of its surplus credit has already been applied to a newer session'`), preserving `credit_balance_paise >= 0`.
    - Otherwise: marks original payment `verification_status = 'REVERSED'`, inserts a compensating `payments` row (`source = 'REVERSAL'`, `verification_status = 'APPROVED'`, `amount_paise = original.amount_paise`, `reverses_payment_id = original.id`, `note = reason`, `idempotency_key`), inserts a compensating `credit_transactions` row (`delta_paise = -surplusPaise`, `reason = 'REVERSAL'`, `payment_id = reversal.id`) and decrements `players.credit_balance_paise` if `surplusPaise > 0`, subtracts each `SHARE` allocation from `session_shares.paid_paise`, recomputes share statuses (`settled_at = null` if unsettled), and reopens any `SETTLED` session back to `PUBLISHED` (`settled_at = null`).
  - **Rule 5 (Group-Scoped Credit Isolation):** Credits and FIFO allocations are strictly scoped to a single `player_id` (which belongs to exactly one `group_id`). Credits never cross groups or organizers.

---

## 2. Data Model & Schema Changes

Adds the append-only `credit_transactions` table (and `credit_transaction_reason` enum) in `src/server/db/schema/credit-transaction.ts`, completing the full target ER schema in [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) §3.1–§3.2.

| Table / Store | Column / Field | Type & Constraints | Indexes & Relations | Cascade / Audit |
|---|---|---|---|---|
| `credit_transactions` | `id` | `uuid` PK `DEFAULT gen_random_uuid()` | PRIMARY KEY | — |
| `credit_transactions` | `player_id` | `uuid` NOT NULL | FK → `players.id`; `INDEX(player_id, created_at)` | `ON DELETE RESTRICT` |
| `credit_transactions` | `delta_paise` | `integer` NOT NULL `CHECK (delta_paise <> 0)` | — | `+` credit added, `-` applied/reversed |
| `credit_transactions` | `reason` | `credit_transaction_reason` enum (`'SURPLUS'`, `'APPLIED'`, `'REVERSAL'`, `'RECALC'`) NOT NULL | — | — |
| `credit_transactions` | `payment_id` | `uuid` NULL | FK → `payments.id` | `ON DELETE RESTRICT` |
| `credit_transactions` | `session_share_id` | `uuid` NULL | FK → `session_shares.id` | `ON DELETE RESTRICT` |
| `credit_transactions` | `created_by` | `text` NULL | FK → `user.id` | `ON DELETE SET NULL` |
| `credit_transactions` | `created_at` | `timestamptz` NOT NULL `DEFAULT now()` | Composite player index | Append-only audit |

---

## 3. API Contract Specifications

### Endpoint: `GET /api/v1/players/:playerId/ledger`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:playerId` (`z.uuid()`)
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "player": {
      "id": "55555555-5555-4555-8555-555555555555",
      "groupId": "22222222-2222-4222-8222-222222222222",
      "groupName": "Indiranagar FC",
      "name": "Aarav",
      "phone": "9876543210",
      "defaultTier": "FULL",
      "isOrganizer": false
    },
    "summary": {
      "totalSharesPaise": 43600,
      "totalCreditAppliedPaise": 5000,
      "totalPaidPaise": 21800,
      "totalOutstandingPaise": 16800,
      "creditBalancePaise": 0,
      "openShareCount": 1
    },
    "shares": [
      {
        "shareId": "33333333-3333-4333-8333-333333333333",
        "sessionId": "11111111-1111-4111-8111-111111111111",
        "sessionTitle": "Sunday Morning Turf",
        "sessionDate": "2026-12-06",
        "sessionStatus": "PUBLISHED",
        "tier": "FULL",
        "sharePaise": 21800,
        "creditAppliedPaise": 5000,
        "paidPaise": 0,
        "netDuePaise": 16800,
        "status": "UNPAID"
      }
    ],
    "payments": [
      {
        "id": "88888888-8888-4888-8888-888888888888",
        "amountPaise": 26800,
        "mode": "UPI",
        "source": "ORGANIZER",
        "verificationStatus": "APPROVED",
        "receivedAt": "2026-11-29T10:00:00.000Z",
        "approvedAt": "2026-11-29T10:00:00.000Z",
        "rejectedReason": null,
        "reversesPaymentId": null,
        "note": "Lump sum transfer",
        "canReverse": true,
        "allocations": [
          {
            "id": "99999999-9999-4999-8999-999999999999",
            "kind": "SHARE",
            "allocatedPaise": 21800,
            "sessionShareId": "77777777-7777-4777-8777-777777777777",
            "sessionId": "66666666-6666-4666-8666-666666666666",
            "sessionTitle": "Last Sunday Turf",
            "sessionDate": "2026-11-29"
          },
          {
            "id": "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            "kind": "CREDIT",
            "allocatedPaise": 5000,
            "sessionShareId": null,
            "sessionId": null,
            "sessionTitle": null,
            "sessionDate": null
          }
        ]
      }
    ],
    "creditTransactions": [
      {
        "id": "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        "deltaPaise": -5000,
        "reason": "APPLIED",
        "paymentId": null,
        "sessionShareId": "33333333-3333-4333-8333-333333333333",
        "sessionTitle": "Sunday Morning Turf",
        "createdAt": "2026-12-06T09:15:00.000Z"
      },
      {
        "id": "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        "deltaPaise": 5000,
        "reason": "SURPLUS",
        "paymentId": "88888888-8888-4888-8888-888888888888",
        "sessionShareId": null,
        "sessionTitle": null,
        "createdAt": "2026-11-29T10:00:00.000Z"
      }
    ]
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`VALIDATION_ERROR`): Invalid `:playerId` UUID.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Player missing, archived group, or owned by another organizer.

### Endpoint: `POST /api/v1/payments/:paymentId/reverse`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:paymentId` (`z.uuid()`)
- **Request Body:**
```json
{
  "reason": "Approved wrong player by mistake",
  "idempotencyKey": "dddddddd-dddd-4ddd-8ddd-dddddddddddd"
}
```
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "reversalPaymentId": "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
    "reversedPaymentId": "88888888-8888-4888-8888-888888888888",
    "groupId": "22222222-2222-4222-8222-222222222222",
    "payerPlayerId": "55555555-5555-4555-8555-555555555555",
    "amountPaise": 21800,
    "revertedSharePaise": 21800,
    "reversedSurplusPaise": 0,
    "newCreditBalancePaise": 0,
    "reopenedSessionIds": ["11111111-1111-4111-8111-111111111111"],
    "alreadyReversed": false
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`BAD_REQUEST` / `VALIDATION_ERROR`): Invalid UUIDs or `reason > 140` chars.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Payment missing or unowned.
  - `409 Conflict` (`CONFLICT`): `idempotencyKey` already used for a different payment/reversal.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Payment is not `APPROVED`, is itself a `REVERSAL`, or its `SURPLUS` credit has already been spent (`credit_balance_paise < surplusPaise`).

### Enriched Contracts (`SplitPreviewShareDtoSchema`, `ApprovePaymentResultDtoSchema`, `RecordPaymentResultDtoSchema`)
- `SplitPreviewShareDtoSchema` adds `creditAvailablePaise`, `creditAppliedPaise`, and `netDuePaise` (all `.default(0)`).
- `ApprovePaymentResultDtoSchema` and `RecordPaymentResultDtoSchema` add `affectedSessionIds: z.array(z.uuid()).default([])`, `settledSessionIds: z.array(z.uuid()).default([])`, and `newCreditBalancePaise: z.number().int().nonnegative().default(0)`.

---

## 4. UI Surfaces & Interaction States

| Component / Screen | Route Path | State / Hook | Loading State | Empty State | Error State |
|---|---|---|---|---|---|
| `PlayerLedgerPage` & `<PlayerLedgerView>` | `/players/[playerId]` | `usePlayerLedgerQuery(playerId)` | Shimmer summary + table skeletons | `"No session shares yet"` / `"No payments recorded yet"` cards | Destructive alert card with Retry button |
| `<ReversePaymentDialog>` | Modal / bottom sheet on `/players/[playerId]` | `useReversePaymentMutation()` | Submit spinner + disabled inputs | — | Inline `422` spent-credit / validation error alert |
| `<SplitPreviewCard>` | `/sessions/[sessionId]` (Draft) | Pure `computeCreditApplication()` + `players[].creditBalancePaise` | — | — | — |
| `<PlayerRoster>` & `<PublishedSessionBanner>` | `/groups/[groupId]` & `/sessions/[sessionId]` | Existing queries | — | — | — |

---

## 5. Atomic Microtask Execution Plan (1–3 Files per Task)

> **Golden Execution Rule:**
> 1. Edit ONLY the 1–3 target files listed per microtask.
> 2. Run the specified `Verification Command`.
> 3. Fix any compiler/lint/test failure, then get developer approval before setting the microtask to `COMPLETED`.
>
> **Microtask Statuses:** `TO_DO` ➔ `IN_PROGRESS` ➔ `COMPLETED`. Tasks stay in this order; only the status changes. Keep the Progress Overview table and each task's `Status` line in sync.

### Progress Overview

| Task | Layer | Title | Status |
|---|---|---|---|
| `TASK-01` | Data Layer | `credit_transactions` Drizzle Schema & Enums | `COMPLETED` |
| `TASK-02` | Data Layer | Generate & Apply `credit_transactions` SQL Migration | `COMPLETED` |
| `TASK-03` | Pure Domain | Hybrid FIFO Ordering, Credit Application & Reversal Planner (`allocation.ts`) + Tests | `COMPLETED` |
| `TASK-04` | Contracts | Player Ledger, Reversal & Credit-Aware Split Preview Zod v4 Contracts | `COMPLETED` |
| `TASK-05` | Contract Tests | Unit Tests for Ledger, Reversal & Split Credit Contracts | `COMPLETED` |
| `TASK-06` | Domain Service | Auto-Apply Credit Wallet in `SessionSplitService` (`previewSplit` & `publishSession`) + Tests | `COMPLETED` |
| `TASK-07` | Domain Service | Cross-Session Hybrid FIFO, Credit Surplus, `reversePayment` & `getPlayerLedger` in `PaymentLedgerService` | `COMPLETED` |
| `TASK-08` | API Routes | `POST /api/v1/payments/:paymentId/reverse` & `GET /api/v1/players/:playerId/ledger` Routes | `COMPLETED` |
| `TASK-09` | Client Hooks | Player Ledger Query, Reversal Mutation & Roster Credit Cache Invalidation | `COMPLETED` |
| `TASK-10` | UI Components | Projected Credit Deduction in `<SplitPreviewCard>` & `<ReversePaymentDialog>` | `COMPLETED` |
| `TASK-11` | UI & Route | `<PlayerLedgerView>` & `/players/[playerId]` Organizer Page | `COMPLETED` |
| `TASK-12` | UI Navigation | Link `<PlayerRoster>` & `<PublishedSessionBanner>` to `/players/[playerId]` | `COMPLETED` |
| `TASK-13` | Verification & Smoke | End-to-End `FEAT-05` FIFO, Credit Wallet & Reversal Smoke Suite + Build Verification | `COMPLETED` |

---

### `TASK-01` [Data Layer]: `credit_transactions` Drizzle Schema & Enums
- **Target Files (2):**
  1. `src/server/db/schema/credit-transaction.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Create `src/server/db/schema/credit-transaction.ts` defining `creditTransactionReasonEnum` (`'SURPLUS'`, `'APPLIED'`, `'REVERSAL'`, `'RECALC'`) and `creditTransactions` (`credit_transactions`) matching Section 2: `playerId` (`onDelete: 'restrict'`), `deltaPaise` (`CHECK (delta_paise <> 0)`), `reason`, nullable `paymentId` & `sessionShareId` (`onDelete: 'restrict'`), nullable `createdBy` (`onDelete: 'set null'`), `createdAt`, `INDEX(player_id, created_at)`, and a reason-consistency CHECK (`SURPLUS => delta_paise > 0 AND payment_id IS NOT NULL`, `APPLIED => delta_paise < 0 AND session_share_id IS NOT NULL`, `REVERSAL => payment_id IS NOT NULL`). Export `CreditTransactionReason`, `CreditTransaction` (`InferSelectModel`), and `NewCreditTransaction` (`InferInsertModel`). Re-export `./credit-transaction` from `src/server/db/schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-02` [Data Layer]: Generate & Apply `credit_transactions` SQL Migration
- **Target Files (3):**
  1. `drizzle/0004_add_credit_transactions.sql`
  2. `drizzle/meta/_journal.json`
  3. `drizzle/meta/0004_snapshot.json`
- **Description:** Run `pnpm db:generate --name add_credit_transactions`, inspect `drizzle/0004_add_credit_transactions.sql` to verify foreign keys, composite index, and check constraints, and apply cleanly to local Docker Postgres (`pnpm db:migrate`).
- **Verification Command:** `pnpm db:migrate && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-03` [Pure Domain]: Hybrid FIFO Ordering, Credit Application & Reversal Planner (`allocation.ts`) + Tests
- **Target Files (2):**
  1. `src/domain/allocation.ts`
  2. `tests/unit/allocation.test.ts`
- **Description:** Extend pure `src/domain/allocation.ts` (zero framework/DB imports) with:
  - `orderSharesForHybridFifo(openShares, priorityShareId?)`: sorts shares deterministically by `(sessionDate ASC, createdAtIso ASC, shareId ASC)` and promotes `priorityShareId` to index `0` when present while preserving FIFO order for all remaining shares.
  - `computeCreditApplication({ availableCreditPaise, sharePaise, isOrganizer })`: returns exact integer-paise `{ creditAppliedPaise, netDuePaise, remainingCreditPaise }` (`0` applied for organizer self-shares).
  - `planPaymentReversal({ paymentAmountPaise, currentCreditBalancePaise, allocations, affectedShares })`: enforces the spent-credit guard (`currentCreditBalancePaise >= surplusPaise`, throwing `ReversalError` with code `'CREDIT_ALREADY_SPENT'` when violated) and computes exact per-share `newPaidPaise`, recomputed `nextStatus`, `reopenedSessionIds`, and `creditDeltaPaise = -surplusPaise`.
  - Add unit + `fast-check` property tests in `tests/unit/allocation.test.ts` proving multi-session FIFO clearance, hybrid priority ordering, credit auto-application invariants, and `allocate -> reverse` round-trip restoration.
- **Verification Command:** `pnpm test tests/unit/allocation.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-04` [Contracts]: Player Ledger, Reversal & Credit-Aware Split Preview Zod v4 Contracts
- **Target Files (3):**
  1. `src/contracts/ledger.ts`
  2. `src/contracts/payments.ts`
  3. `src/contracts/split.ts`
- **Description:**
  - Create `src/contracts/ledger.ts` with Zod v4 schemas matching Section 3: `CreditTransactionReasonSchema`, `PlayerLedgerShareDtoSchema`, `PlayerLedgerAllocationDtoSchema`, `PlayerLedgerPaymentDtoSchema`, `PlayerLedgerCreditTxDtoSchema`, `PlayerLedgerSummaryDtoSchema`, and `PlayerLedgerDtoSchema`.
  - Extend `src/contracts/payments.ts` with `ReversePaymentInputSchema`, `ReversePaymentResultDtoSchema`, and multi-session/credit fields (`affectedSessionIds`, `settledSessionIds`, `newCreditBalancePaise`, all with `.default(...)`) on `ApprovePaymentResultDtoSchema` & `RecordPaymentResultDtoSchema`.
  - Extend `SplitPreviewShareDtoSchema` in `src/contracts/split.ts` with `creditAvailablePaise`, `creditAppliedPaise`, and `netDuePaise` (all `.default(0)`).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-05` [Contract Tests]: Unit Tests for Ledger, Reversal & Split Credit Contracts
- **Target Files (2):**
  1. `tests/unit/ledger-contracts.test.ts`
  2. `tests/unit/split-contracts.test.ts`
- **Description:** Write unit tests in `tests/unit/ledger-contracts.test.ts` covering `ReversePaymentInputSchema` boundaries (`reason <= 140`, blank trimming, UUID `idempotencyKey`), `ReversePaymentResultDtoSchema`, and `PlayerLedgerDtoSchema` (including negative `APPLIED`/`REVERSAL` and positive `SURPLUS` `deltaPaise`), and extend `tests/unit/split-contracts.test.ts` to cover `creditAvailablePaise`, `creditAppliedPaise`, and `netDuePaise` on `SplitPreviewShareDtoSchema`.
- **Verification Command:** `pnpm test tests/unit/ledger-contracts.test.ts tests/unit/split-contracts.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-06` [Domain Service]: Auto-Apply Credit Wallet in `SessionSplitService` (`previewSplit` & `publishSession`) + Tests
- **Target Files (2):**
  1. `src/server/services/session-split.service.ts`
  2. `tests/unit/session-split-credit.test.ts`
- **Description:** Update `SessionSplitService` (`src/server/services/session-split.service.ts`):
  - `previewSplit()`: loads `players.creditBalancePaise` for attendees and computes projected `creditAvailablePaise`, `creditAppliedPaise`, `netDuePaise`, and `resultingStatus` via `computeCreditApplication()` + `deriveShareStatus()`.
  - `publishSession()`: inside `this.db.transaction()`, locks non-organizer attendee `players` rows `FOR UPDATE` ordered by `players.id ASC`, applies `creditAppliedPaise = min(player.creditBalancePaise, computed.sharePaise)`, persists `creditAppliedPaise` & derived `status` (`SETTLED` when credit covers the full share) on `session_shares`, inserts `APPLIED` (`deltaPaise = -creditAppliedPaise`) rows into `credit_transactions`, decrements `players.credit_balance_paise`, and marks the session `SETTLED` if all shares settle at publish.
  - Add unit tests in `tests/unit/session-split-credit.test.ts` verifying partial credit deduction, full credit settlement at publish, organizer `0`-credit rule, and idempotent publish safety.
- **Verification Command:** `pnpm test tests/unit/session-split-credit.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-07` [Domain Service]: Cross-Session Hybrid FIFO, Credit Surplus, `reversePayment` & `getPlayerLedger` in `PaymentLedgerService`
- **Target Files (2):**
  1. `src/server/services/payment-ledger.service.ts`
  2. `tests/unit/payment-ledger.service.test.ts`
- **Description:** Upgrade `PaymentLedgerService` (`src/server/services/payment-ledger.service.ts`):
  - `approvePayment()` & `recordDirectPayment()`: load **all** open `PUBLISHED`-session shares for the payer in the group, order via `orderSharesForHybridFifo(openShares, priorityShareId)`, allocate across multiple shares in one transaction, auto-settle every affected session whose shares are all `SETTLED`, and when `surplusPaise > 0`, insert a `SURPLUS` row into `credit_transactions` and increment `players.credit_balance_paise`.
  - `reversePayment(userId, paymentId, input)`: transactional `players FOR UPDATE` lock, tenant check (`404`), idempotent replay when already `REVERSED` or matching `idempotencyKey` (`409` on cross-payment key reuse), `422` for non-`APPROVED` / `REVERSAL` rows or when `CREDIT_ALREADY_SPENT`, marks original `REVERSED`, inserts compensating `REVERSAL` payment + `REVERSAL` credit transaction, decrements `credit_balance_paise`, subtracts share `paid_paise`, recomputes share statuses, and reopens `SETTLED` sessions to `PUBLISHED`.
  - `getPlayerLedger(userId, playerId)`: tenant-checked read assembling `PlayerLedgerDto` (summary totals, session shares, payments with allocations & `canReverse` flag, and `credit_transactions`).
  - Expand `tests/unit/payment-ledger.service.test.ts` to cover multi-session FIFO clearance, hybrid priority spillover, credit wallet surplus bump, `reversePayment` (happy path, session reopen, spent-credit `422`, idempotent retry), and `getPlayerLedger`.
- **Verification Command:** `pnpm test tests/unit/payment-ledger.service.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-08` [API Routes]: `POST /api/v1/payments/:paymentId/reverse` & `GET /api/v1/players/:playerId/ledger` Routes
- **Target Files (2):**
  1. `src/app/api/v1/payments/[paymentId]/reverse/route.ts`
  2. `src/app/api/v1/players/[playerId]/ledger/route.ts`
- **Description:** Wire thin Next.js 16 Route Handlers (no `dynamic` or `runtime` exports) with `requireOrganizer()`, `z.uuid()` param validation, `parseJsonBody(request, ReversePaymentInputSchema)` on `POST /reverse`, `Cache-Control: no-store`, and `handleRouteError()`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-09` [Client Hooks]: Player Ledger Query, Reversal Mutation & Roster Credit Cache Invalidation
- **Target Files (2):**
  1. `src/lib/queries/payments.ts`
  2. `src/lib/queries/sessions.ts`
- **Description:** Add `paymentQueryKeys.playerLedger(playerId)`, `usePlayerLedgerQuery(playerId)` (`PlayerLedgerDtoSchema`), and `useReversePaymentMutation()` (`ReversePaymentResultDtoSchema`) in `src/lib/queries/payments.ts`. Update `useApprovePaymentMutation`, `useRecordPaymentMutation`, `useReversePaymentMutation` (`payments.ts`), and `usePublishSessionMutation` (`sessions.ts`) to also invalidate `playerQueryKeys.all` so `creditBalancePaise` badges in `<PlayerRoster>` stay synchronized after surpluses, reversals, and session publishes.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-10` [UI Components]: Projected Credit Deduction in `<SplitPreviewCard>` & `<ReversePaymentDialog>`
- **Target Files (2):**
  1. `src/components/organizer/split-preview-card.tsx`
  2. `src/components/organizer/reverse-payment-dialog.tsx`
- **Description:**
  - Update `<SplitPreviewCard>` to compute projected `creditAppliedPaise` from `players[].creditBalancePaise` via `computeCreditApplication()`, displaying a clear `Credit -₹X → Net ₹Y` indicator on attendees whose wallet credit will auto-apply on publish.
  - Build `<ReversePaymentDialog>` (`role="dialog"`, `aria-modal="true"`, `Escape` & backdrop close) confirming reversal of an `APPROVED` payment with amount summary, optional `140`-char reason input, stable UUID `idempotencyKey`, loading spinner, and inline `422` spent-credit error display.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-11` [UI & Route]: `<PlayerLedgerView>` & `/players/[playerId]` Organizer Page
- **Target Files (2):**
  1. `src/components/organizer/player-ledger-view.tsx`
  2. `src/app/(organizer)/players/[playerId]/page.tsx`
- **Description:**
  - Build `<PlayerLedgerView playerId={playerId} />` rendering: shimmer loading skeleton, error Retry state, player header + back-to-group link, 3 summary cards (**Total Outstanding**, **Credit Wallet**, **Open Shares**), primary **Record Lump-Sum Payment** CTA opening `<RecordPaymentDialog>` (`sessionShareId = null` for pure FIFO clearance across oldest dues), **Session Shares** list (linking to `/sessions/[sessionId]`), and **Payment & Credit Wallet History** showing per-allocation tags (`₹X → <Session Title>`, `₹Y → Credit Wallet`), `REVERSED`/`REVERSAL` pills, and a **Reverse** button on eligible `APPROVED` payments opening `<ReversePaymentDialog>`.
  - Build `/players/[playerId]/page.tsx` mounting `<PlayerLedgerView playerId={playerId} />`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-12` [UI Navigation]: Link `<PlayerRoster>` & `<PublishedSessionBanner>` to `/players/[playerId]`
- **Target Files (2):**
  1. `src/components/organizer/player-roster.tsx`
  2. `src/components/organizer/published-session-banner.tsx`
- **Description:** Add clickable player name / **Ledger** links in `<PlayerRoster>` (`/groups/[groupId]`) and `<PublishedSessionBanner>` (`/sessions/[sessionId]`) navigating to `/players/${playerId}` so organizers can jump directly from a group roster or session share row into any player's full FIFO ledger, credit wallet, and reversal controls.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-13` [Verification & Smoke]: End-to-End `FEAT-05` FIFO, Credit Wallet & Reversal Smoke Suite + Build Verification
- **Target Files (1):**
  1. `tests/unit/fifo-credit-wallet-smoke.test.ts`
- **Description:** Write an end-to-end `FEAT-05` smoke test suite proving all P0 financial invariants across `SessionSplitService` and `PaymentLedgerService`: (1) player owes `₹200` on Session A (older) + `₹200` on Session B (newer); (2) a `₹500` lump-sum payment settles **both** Session A and Session B FIFO and credits `₹100` `SURPLUS` to the player's wallet (`creditBalancePaise = 10_000`); (3) attempting to reverse that `₹500` payment *after* publishing Session C (`₹250` share, which auto-applies `₹100` credit via `APPLIED` row and leaves `netDuePaise = ₹150`, `creditBalancePaise = 0`) is blocked with `422` (`CREDIT_ALREADY_SPENT`); (4) paying & approving `₹150` on Session C settles Session C, and reversing Session C's `₹150` payment inserts a compensating `REVERSAL` row, restores `netDuePaise = ₹150`, and reopens Session C from `SETTLED` to `PUBLISHED` while preserving `Σ(credit_transactions.delta_paise) === credit_balance_paise >= 0`. Run full workspace verification (`typecheck`, `lint`, `test`, `build`).
- **Verification Command:** `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **Status:** `COMPLETED`

---

## 6. Where We Ended & Continuity Notes

- **Final Status:** `Completed` (`2026-12-03`) — all `13/13` microtasks verified (`pnpm typecheck`, `pnpm lint` 130 files, `pnpm test` 19/19 files / 135/135 tests, `pnpm build` 15/15 routes).
- **Files Modified / Created:**
  - Data Layer: `src/server/db/schema/credit-transaction.ts`, `src/server/db/schema/index.ts`, `drizzle/0004_add_credit_transactions.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0004_snapshot.json`
  - Pure Domain & Tests: `src/domain/allocation.ts`, `tests/unit/allocation.test.ts`
  - Contracts & Tests: `src/contracts/ledger.ts`, `src/contracts/payments.ts`, `src/contracts/split.ts`, `tests/unit/ledger-contracts.test.ts`, `tests/unit/split-contracts.test.ts`
  - Services & Tests: `src/server/services/session-split.service.ts`, `src/server/services/payment-ledger.service.ts`, `tests/unit/session-split-credit.test.ts`, `tests/unit/payment-ledger.service.test.ts`, `tests/unit/fifo-credit-wallet-smoke.test.ts`
  - API Routes: `src/app/api/v1/payments/[paymentId]/reverse/route.ts`, `src/app/api/v1/players/[playerId]/ledger/route.ts`
  - Client Queries & UI: `src/lib/queries/payments.ts`, `src/lib/queries/sessions.ts`, `src/components/organizer/split-preview-card.tsx`, `src/components/organizer/reverse-payment-dialog.tsx`, `src/components/organizer/player-ledger-view.tsx`, `src/app/(organizer)/players/[playerId]/page.tsx`, `src/components/organizer/player-roster.tsx`, `src/components/organizer/published-session-banner.tsx`
- **Known Limitations / Deferred to Future Slices:**
  - Completing Slice `005` finishes all **5 P0 MVP features (`FEAT-01`–`FEAT-05`)**.
  - Multi-beneficiary "Paying for Friends" (`FEAT-06`), 1-tap WhatsApp reminders (`FEAT-07`), public cross-session player dues (`FEAT-08`), and one-time guest players (`FEAT-09`) belong to **Phase 2: P1 Fast-Follow**.
- **Recommended Next Slice:** `006-paying-for-friends.md` (`FEAT-06`, Phase 2 P1)
