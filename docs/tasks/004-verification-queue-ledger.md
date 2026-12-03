# Slice `004`: Verification Queue & Timestamped Payment Ledger (`FEAT-04`)

- **Feature ID:** `FEAT-04`
- **Phase / Priority:** `Phase 1: MVP Core / P0`
- **Status:** `Completed` *(`implement` sets `In Progress` when TASK-01 starts and `Completed` when all microtasks are `COMPLETED`)*
- **Derived From:** [`docs/PRD.md`](../PRD.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)
- **Started:** `2026-12-03`
- **Completed:** `2026-12-03`

---

## 1. Slice Boundary & Requirements Context

- **Goal:** Deliver the organizer-side payment verification and recording loop end-to-end: append-only `payment_allocations` ledger table, pure target-share payment allocator, group verification queue (`GET /api/v1/groups/:groupId/queue` with 30s polling), 1-tap **Approve** / **Edit Amount & Approve** / **Reject** claim actions, direct offline **Record Cash / UPI** with editable `received_at`, and both a dedicated `/groups/[groupId]/queue` screen and inline per-share controls on `/sessions/[sessionId]`.
- **Actor / Client Surface:** Authenticated Organizer (`requireOrganizer()`) on `/groups/[groupId]`, `/groups/[groupId]/queue`, and `/sessions/[sessionId]` (with immediate public reflection on `/s/[slug]`).
- **Prerequisites & Dependencies:** Completed `Slice 001` (`FEAT-01`), `Slice 002` (`FEAT-02`), and `Slice 003` (`FEAT-03`) — `groups`, `players`, `sessions`, `session_shares`, `payments` (`src/server/db/schema/payment.ts`), `src/domain/money.ts`, `src/domain/share-status.ts`, `src/server/auth.ts` (`requireOrganizer`), `src/server/http.ts`, `src/constants/errors.ts`, and TanStack Query `<Providers>`.
- **Permissions & RBAC:**
  - Every endpoint in this slice requires an authenticated organizer session via `requireOrganizer()` (`401 UNAUTHORIZED` if unauthenticated).
  - Strict query-level tenant isolation: every read and mutation joins to `groups` and verifies `groups.owner_user_id = organizer.user.id AND groups.archived_at IS NULL` (`404 NOT_FOUND` on mismatch so cross-tenant resource IDs never leak).
- **Critical Business Rules & Edge Cases (Locked in Pre-Slicing Discovery):**
  - **Rule 1 (Append-Only `payment_allocations` & Target-Share Allocator):** Approving a claim or recording a payment runs a pure integer-paise allocator (`src/domain/allocation.ts`) and inserts immutable rows into `payment_allocations`:
    - When approving a claim (`claim_share_id` set), up to `netDuePaise` (`max(0, sharePaise - creditAppliedPaise - paidPaise)`) is allocated to that share (`kind = 'SHARE'`, `session_share_id = claim_share_id`).
    - When recording a direct payment (`POST /api/v1/players/:playerId/payments`), if `sessionShareId` is provided, it allocates to that share; otherwise it allocates to the player's oldest open share in the group (`ORDER BY sessions.session_date ASC, session_shares.created_at ASC, session_shares.id ASC`).
    - Any excess above the target share's `netDuePaise` is recorded as an unallocated surplus row (`kind = 'CREDIT'`, `session_share_id = NULL`) in `payment_allocations` so exact paise conservation (`Σ allocated_paise === payment.amount_paise`) always holds. Full cross-session multi-share FIFO and `credit_transactions` wallet balance updates plug into this exact schema in **Slice `005` (`FEAT-05`)**.
  - **Rule 2 (Player-Level Row Locking & Idempotent Transitions):** All money mutations (`approvePayment`, `rejectPayment`, `recordDirectPayment`) execute inside `this.db.transaction()` and acquire `SELECT ... FROM players WHERE id = $payerId FOR UPDATE` to serialize concurrent operations for the same player:
    - Approving an already-`APPROVED` payment returns the existing result idempotently (`200 OK`, `alreadyProcessed: true`); approving a `REJECTED` or `REVERSED` payment fails with `422 UNPROCESSABLE_ENTITY`.
    - Optional `amountPaise` (`1..1_000_000`) on `POST /approve` lets the organizer correct the actual received amount (e.g., player claimed `₹641` but transferred `₹500`) before allocating.
    - Rejecting an already-`REJECTED` payment returns idempotently (`200 OK`, `alreadyProcessed: true`); rejecting a non-`PENDING` payment fails with `422`. Rejection stores optional `reason` (`≤ 140` chars) in `payments.rejected_reason` and recomputes the share's status via `deriveShareStatus(..., { hasPendingClaim: false })` (`PARTIAL` if `paid + credit > 0`, else `UNPAID`).
  - **Rule 3 (Direct Payment Recording & Separate `receivedAt`):** `POST /api/v1/players/:playerId/payments` creates a `payments` row with `source = 'ORGANIZER'`, `verification_status = 'APPROVED'`, `approved_by = userId`, `approved_at = now`, and `received_at` defaulting to `now()` when omitted (editable by the organizer and stored independently of `sessions.session_date`). Requires a client UUID `idempotencyKey` (`200 OK` replay on exact match for the same player; `409 CONFLICT` if reused for a different player or non-organizer payment). Recording against an organizer self-player (`isOrganizer = true`), a `DRAFT` session share, or an explicitly targeted already-`SETTLED` share is rejected with `422 UNPROCESSABLE_ENTITY`.
  - **Rule 4 (Automatic Session Settlement):** Whenever an approval or direct payment moves a `session_shares` row to `SETTLED`, the transaction checks all shares of that `session_id`; once every share is `SETTLED`, `sessions.status` transitions from `PUBLISHED` to `SETTLED` (`settled_at = now`).
  - **Rule 5 (Dual Organizer Surfaces & 30s Queue Polling):** Organizers can verify claims from **both** `/groups/[groupId]/queue` (polling every 30s while visible + linked from `/groups/[groupId]` with a pending-count badge) **and** inline on each share row inside `/sessions/[sessionId]`.
  - **Rule 6 (Explicit Scope Boundary — Reversals Deferred):** Compensating payment reversals (`POST /api/v1/payments/:paymentId/reverse`), `credit_transactions`, cross-session FIFO across multiple shares, and per-player ledger history (`GET /api/v1/players/:playerId/ledger`) are deferred to **Slice `005` (`FEAT-05`)**.

---

## 2. Data Model & Schema Changes

Adds the append-only `payment_allocations` table (and `payment_allocation_kind` enum) in `src/server/db/schema/payment-allocation.ts`, matching [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) §3.1–§3.2. No destructive changes to `payments` or `session_shares` are needed.

| Table / Store | Column / Field | Type & Constraints | Indexes & Relations | Cascade / Audit |
|---|---|---|---|---|
| `payment_allocations` | `id` | `uuid` PK `DEFAULT gen_random_uuid()` | PRIMARY KEY | — |
| `payment_allocations` | `payment_id` | `uuid` NOT NULL | FK → `payments.id`; `INDEX(payment_id)` | `ON DELETE RESTRICT` |
| `payment_allocations` | `session_share_id` | `uuid` NULL | FK → `session_shares.id`; `INDEX(session_share_id)` | `ON DELETE RESTRICT` |
| `payment_allocations` | `beneficiary_player_id` | `uuid` NOT NULL | FK → `players.id` | `ON DELETE RESTRICT` |
| `payment_allocations` | `allocated_paise` | `integer` NOT NULL `CHECK (allocated_paise > 0)` | — | Integer minor units |
| `payment_allocations` | `kind` | `payment_allocation_kind` enum (`'SHARE'`, `'CREDIT'`) NOT NULL `CHECK ((kind = 'SHARE' AND session_share_id IS NOT NULL) OR (kind = 'CREDIT' AND session_share_id IS NULL))` | — | Share vs surplus |
| `payment_allocations` | `created_at` | `timestamptz` NOT NULL `DEFAULT now()` | — | Append-only audit |

---

## 3. API Contract Specifications

All endpoints require organizer authentication (`requireOrganizer()`), validate inputs with Zod v4, enforce `groups.owner_user_id = session.user.id`, and return `{ data }` or `{ error: { code, message, details? } }`.

### Endpoint: `GET /api/v1/groups/:groupId/queue`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:groupId` (`z.uuid()`)
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "groupId": "22222222-2222-4222-8222-222222222222",
    "groupName": "Indiranagar FC",
    "pendingCount": 1,
    "totalClaimedPaise": 21800,
    "items": [
      {
        "paymentId": "44444444-4444-4444-8444-444444444444",
        "sessionId": "11111111-1111-4111-8111-111111111111",
        "sessionTitle": "Sunday Morning Turf",
        "sessionDate": "2026-12-06",
        "shareId": "33333333-3333-4333-8333-333333333333",
        "payerPlayerId": "55555555-5555-4555-8555-555555555555",
        "playerName": "Aarav",
        "mode": "UPI",
        "claimedAmountPaise": 21800,
        "expectedNetDuePaise": 21800,
        "sharePaise": 21800,
        "paidPaise": 0,
        "creditAppliedPaise": 0,
        "note": "Paid via GPay",
        "claimedAt": "2026-12-06T09:20:00.000Z"
      }
    ]
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`VALIDATION_ERROR`): Invalid `:groupId` UUID.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Group missing, archived, or owned by another organizer.

### Endpoint: `POST /api/v1/payments/:paymentId/approve`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:paymentId` (`z.uuid()`)
- **Request Body (Optional — empty `{}` approves exact claimed amount; `amountPaise` edits before approving):**
```json
{
  "amountPaise": 20000
}
```
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "paymentId": "44444444-4444-4444-8444-444444444444",
    "groupId": "22222222-2222-4222-8222-222222222222",
    "sessionId": "11111111-1111-4111-8111-111111111111",
    "payerPlayerId": "55555555-5555-4555-8555-555555555555",
    "amountPaise": 20000,
    "mode": "UPI",
    "verificationStatus": "APPROVED",
    "approvedAt": "2026-12-06T09:35:00.000Z",
    "shareId": "33333333-3333-4333-8333-333333333333",
    "shareStatus": "PARTIAL",
    "sessionStatus": "PUBLISHED",
    "allocatedSharePaise": 20000,
    "surplusPaise": 0,
    "allocations": [
      {
        "id": "66666666-6666-4666-8666-666666666666",
        "sessionShareId": "33333333-3333-4333-8333-333333333333",
        "beneficiaryPlayerId": "55555555-5555-4555-8555-555555555555",
        "allocatedPaise": 20000,
        "kind": "SHARE"
      }
    ],
    "alreadyProcessed": false
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`BAD_REQUEST` / `VALIDATION_ERROR`): Invalid UUID or `amountPaise` outside `1..1_000_000`.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Payment missing or belongs to another organizer's group.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Payment is `REJECTED` or `REVERSED`.

### Endpoint: `POST /api/v1/payments/:paymentId/reject`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:paymentId` (`z.uuid()`)
- **Request Body (Optional):**
```json
{
  "reason": "UPI transfer not received yet"
}
```
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "paymentId": "44444444-4444-4444-8444-444444444444",
    "groupId": "22222222-2222-4222-8222-222222222222",
    "sessionId": "11111111-1111-4111-8111-111111111111",
    "verificationStatus": "REJECTED",
    "rejectedReason": "UPI transfer not received yet",
    "shareId": "33333333-3333-4333-8333-333333333333",
    "shareStatus": "UNPAID",
    "alreadyProcessed": false
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`BAD_REQUEST` / `VALIDATION_ERROR`): Invalid UUID or `reason > 140` chars.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Payment missing or unowned.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Payment is already `APPROVED` or `REVERSED`.

### Endpoint: `POST /api/v1/players/:playerId/payments`
- **Authentication:** Organizer Cookie (`requireOrganizer()`)
- **URL Params:** `:playerId` (`z.uuid()`)
- **Request Body (Example):**
```json
{
  "amountPaise": 21800,
  "mode": "CASH",
  "receivedAt": "2026-12-06T09:40:00.000Z",
  "sessionShareId": "33333333-3333-4333-8333-333333333333",
  "note": "Handed cash after match",
  "idempotencyKey": "77777777-7777-4777-8777-777777777777"
}
```
- **Success Response (`201 Created` for new payment, `200 OK` on exact `idempotencyKey` replay):**
```json
{
  "data": {
    "paymentId": "88888888-8888-4888-8888-888888888888",
    "groupId": "22222222-2222-4222-8222-222222222222",
    "payerPlayerId": "55555555-5555-4555-5555-555555555555",
    "amountPaise": 21800,
    "mode": "CASH",
    "source": "ORGANIZER",
    "verificationStatus": "APPROVED",
    "receivedAt": "2026-12-06T09:40:00.000Z",
    "allocatedSharePaise": 21800,
    "surplusPaise": 0,
    "affectedSessionId": "11111111-1111-4111-8111-111111111111",
    "affectedSessionStatus": "SETTLED",
    "allocations": [
      {
        "id": "99999999-9999-4999-8999-999999999999",
        "sessionShareId": "33333333-3333-4333-8333-333333333333",
        "beneficiaryPlayerId": "55555555-5555-4555-8555-555555555555",
        "allocatedPaise": 21800,
        "kind": "SHARE"
      }
    ],
    "created": true
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`BAD_REQUEST` / `VALIDATION_ERROR`): Invalid UUID, `amountPaise` outside `1..1_000_000`, invalid ISO `receivedAt`, or `note > 140` chars.
  - `401 Unauthorized` (`UNAUTHORIZED`): Not signed in.
  - `404 Not Found` (`NOT_FOUND`): Player or `sessionShareId` missing/unowned.
  - `409 Conflict` (`CONFLICT`): `idempotencyKey` already used for another player or claim.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Player is the organizer (`isOrganizer = true`), target session is still `DRAFT`, or explicitly targeted `sessionShareId` is already `SETTLED`.

### Enriched Contract: `GET /api/v1/sessions/:sessionId` (`SessionShareDtoSchema`)
- Extends each `shares[]` item in `SessionDetailDto` with `pendingClaim: { id, amountPaise, mode, note, claimedAt } | null` so `/sessions/[sessionId]` can render inline Approve / Edit / Reject controls without extra waterfall requests.

---

## 4. UI Surfaces & Interaction States

| Component / Screen | Route Path | State / Hook | Loading State | Empty State | Error State |
|---|---|---|---|---|---|
| `GroupVerificationQueuePage` & `<VerificationQueueList>` | `/groups/[groupId]/queue` | `useGroupQueueQuery(groupId)` (30s visible polling + focus refetch) | Shimmer queue skeleton cards | `"All caught up — no pending payment claims"` card with link back to group | Destructive alert card with Retry button |
| Group Queue Nav Card | `/groups/[groupId]` | `useGroupQueueQuery(groupId)` | Subtle badge placeholder | `"0 pending"` quiet link card | Falls back to static `"Verification Queue"` link |
| `<ClaimReviewActions>` | Embedded in Queue cards & `/sessions/[sessionId]` rows | `useApprovePaymentMutation()`, `useRejectPaymentMutation()` | Active button spinner + sibling buttons disabled | — | Inline error banner under row/card |
| `<RecordPaymentDialog>` | Modal / bottom sheet from `/sessions/[sessionId]` | `useRecordPaymentMutation()` | Submit spinner + disabled inputs | — | Inline validation + API error alert (`409`/`422`) |
| `<PublishedSessionBanner>` | `/sessions/[sessionId]` | `SessionDetailDto` (`shares[].pendingClaim`) | Mutation spinners per row | Celebratory `"Session Settled"` header when all shares settle | Inline row action error feedback |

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
| `TASK-01` | Data Layer | `payment_allocations` Drizzle Schema & Enums | `COMPLETED` |
| `TASK-02` | Data Layer | Generate & Apply `payment_allocations` SQL Migration | `COMPLETED` |
| `TASK-03` | Pure Domain | Target-Share Payment Allocator (`allocation.ts`) & Unit/Property Tests | `COMPLETED` |
| `TASK-04` | Contracts | Verification Queue & Payment Ledger Zod v4 Contracts & Unit Tests | `COMPLETED` |
| `TASK-05` | Session Enrichment | Enrich Organizer `SessionDetailDto` with `pendingClaim` Metadata | `COMPLETED` |
| `TASK-06` | Domain Service | Class-Based `PaymentLedgerService` & Service Unit Tests | `COMPLETED` |
| `TASK-07` | API Routes | Group Queue `GET` & Direct Player Payment `POST` Route Handlers | `COMPLETED` |
| `TASK-08` | API Routes | Payment `approve` & `reject` `POST` Route Handlers | `COMPLETED` |
| `TASK-09` | Client Hooks | Verification Queue Query (30s Polling) & Payment Action Mutations | `COMPLETED` |
| `TASK-10` | UI Components | `<RecordPaymentDialog>` & `<ClaimReviewActions>` Organizer Controls | `COMPLETED` |
| `TASK-11` | UI & Route | `<VerificationQueueList>`, `/groups/[groupId]/queue` Page & Group Badge Link | `COMPLETED` |
| `TASK-12` | UI Components | Inline Claim Verification & Record Payment Actions in `<PublishedSessionBanner>` | `COMPLETED` |
| `TASK-13` | Verification & Smoke | End-to-End `FEAT-04` Smoke Test Suite & Full Build Verification | `COMPLETED` |

---

### `TASK-01` [Data Layer]: `payment_allocations` Drizzle Schema & Enums
- **Target Files (2):**
  1. `src/server/db/schema/payment-allocation.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Create `src/server/db/schema/payment-allocation.ts` defining `paymentAllocationKindEnum` (`'SHARE'`, `'CREDIT'`) and the `paymentAllocations` (`payment_allocations`) table matching Section 2: FKs to `payments.id`, `session_shares.id` (nullable), and `players.id` (all `onDelete: 'restrict'`), `CHECK (allocated_paise > 0)`, `CHECK ((kind = 'SHARE' AND session_share_id IS NOT NULL) OR (kind = 'CREDIT' AND session_share_id IS NULL))`, `INDEX(payment_id)`, and `INDEX(session_share_id)`. Export `PaymentAllocationKind`, `PaymentAllocation` (`InferSelectModel`), and `NewPaymentAllocation` (`InferInsertModel`). Re-export `./payment-allocation` from `src/server/db/schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-02` [Data Layer]: Generate & Apply `payment_allocations` SQL Migration
- **Target Files (3):**
  1. `drizzle/0003_add_payment_allocations.sql`
  2. `drizzle/meta/_journal.json`
  3. `drizzle/meta/0003_snapshot.json`
- **Description:** Run `pnpm db:generate --name add_payment_allocations` to generate the Drizzle SQL migration for `payment_allocation_kind` and `payment_allocations`, inspect the SQL to verify all foreign keys, indexes, and check constraints, and apply it cleanly to local Docker Postgres (`pnpm db:migrate`).
- **Verification Command:** `pnpm db:migrate && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-03` [Pure Domain]: Target-Share Payment Allocator (`allocation.ts`) & Unit/Property Tests
- **Target Files (2):**
  1. `src/domain/allocation.ts`
  2. `tests/unit/allocation.test.ts`
- **Description:** Implement framework-free `allocatePayment()` in `src/domain/allocation.ts` (no Next.js, React, Drizzle, or `server-only` imports): accepts `{ amountPaise, payerPlayerId, targetShares }`, validates safe positive integer `amountPaise > 0`, allocates `min(remainingPaise, netDuePaise)` sequentially across eligible open `targetShares` (`!isOrganizer && netDuePaise > 0`) as `{ kind: 'SHARE', sessionShareId, beneficiaryPlayerId, allocatedPaise, newPaidPaise, nextStatus }`, and emits any leftover `surplusPaise > 0` as `{ kind: 'CREDIT', sessionShareId: null, beneficiaryPlayerId: payerPlayerId, allocatedPaise: surplusPaise }` so `Σ allocatedPaise === amountPaise` always holds. Add unit tests and a `fast-check` property test in `tests/unit/allocation.test.ts` covering exact match, partial payment, overpayment surplus, already-settled/organizer share skipping, and paise conservation across 5,000 random inputs.
- **Verification Command:** `pnpm test tests/unit/allocation.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-04` [Contracts]: Verification Queue & Payment Ledger Zod v4 Contracts & Unit Tests
- **Target Files (2):**
  1. `src/contracts/payments.ts`
  2. `tests/unit/payments-contracts.test.ts`
- **Description:** Create Zod v4 contracts in `src/contracts/payments.ts` using top-level validators (`z.uuid()`, `z.iso.datetime()`, `z.iso.date()`): `PaymentAllocationKindSchema`, `ApprovePaymentInputSchema` (optional `amountPaise` in `1..1_000_000`), `RejectPaymentInputSchema` (optional trimmed `reason` `≤ 140` chars transforming blank strings to `null`), `RecordDirectPaymentInputSchema` (`amountPaise` in `1..1_000_000`, `mode` defaulting to `'CASH'`, optional `receivedAt: z.iso.datetime()`, optional `sessionShareId: z.uuid().nullable()`, optional trimmed `note` `≤ 140` chars, and `idempotencyKey: z.uuid()`), plus response DTO schemas `PaymentAllocationDtoSchema`, `ApprovePaymentResultDtoSchema`, `RejectPaymentResultDtoSchema`, `RecordPaymentResultDtoSchema`, `VerificationQueueItemDtoSchema`, and `VerificationQueueDtoSchema`. Write boundary unit tests in `tests/unit/payments-contracts.test.ts`.
- **Verification Command:** `pnpm test tests/unit/payments-contracts.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-05` [Session Enrichment]: Enrich Organizer `SessionDetailDto` with `pendingClaim` Metadata
- **Target Files (3):**
  1. `src/contracts/sessions.ts`
  2. `src/server/services/sessions.service.ts`
  3. `tests/unit/sessions-contracts.test.ts`
- **Description:** Add `SessionPendingClaimDtoSchema` (`{ id: z.uuid(), amountPaise, mode: z.enum(['UPI', 'CASH']), note: z.string().nullable(), claimedAt: z.iso.datetime() }`) and `pendingClaim: SessionPendingClaimDtoSchema.nullable()` to `SessionShareDtoSchema` in `src/contracts/sessions.ts`. Update `SessionService.getSessionDetail()` in `src/server/services/sessions.service.ts` to batch-load active `PENDING` rows from `payments` for the session's share IDs and attach `pendingClaim` (or `null`) to each share DTO. Add unit test assertions in `tests/unit/sessions-contracts.test.ts`.
- **Verification Command:** `pnpm test tests/unit/sessions-contracts.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-06` [Domain Service]: Class-Based `PaymentLedgerService` & Service Unit Tests
- **Target Files (2):**
  1. `src/server/services/payment-ledger.service.ts`
  2. `tests/unit/payment-ledger.service.test.ts`
- **Description:** Implement class-based `PaymentLedgerService` (`server-only`, lazy `this.db` getter, optional DB/clock/store providers for cast-free deterministic testing, `paymentLedgerService` singleton, `DomainError.from(...)` with `@/constants/errors`):
  - `getGroupQueue(userId, groupId)`: verifies group ownership, queries `PENDING` claims ordered by `payments.created_at ASC` joined with `players`, `session_shares`, and `sessions`, computes `expectedNetDuePaise` via `computeNetDuePaise()`, and returns `VerificationQueueDto`.
  - `approvePayment(userId, paymentId, input)`: transactional `FOR UPDATE` on payer `players` row, tenant ownership check (`404`), idempotent return when already `APPROVED`, `422` when `REJECTED`/`REVERSED`, applies optional `input.amountPaise` override, runs `allocatePayment()` against the claimed share, inserts `payment_allocations`, updates `session_shares` (`paidPaise`, `status`, `settledAt`), updates `payments` (`APPROVED`, `amountPaise`, `approvedAt`, `approvedBy`), and marks `sessions.status = 'SETTLED'` when all session shares are `SETTLED`.
  - `rejectPayment(userId, paymentId, input)`: transactional `FOR UPDATE` on payer `players` row, tenant ownership check (`404`), idempotent return when already `REJECTED`, `422` when not `PENDING`, sets `verificationStatus = 'REJECTED'` & `rejectedReason`, and recomputes linked share status (`UNPAID` or `PARTIAL`).
  - `recordDirectPayment(userId, playerId, input)`: transactional `FOR UPDATE` on `players` row, tenant check (`404`), rejects organizer self-player (`422`), handles `idempotencyKey` replay (`200`, `created: false`) vs cross-player/claim conflict (`409`), resolves target share (`sessionShareId` validated as published & unsettled, or oldest open share in the group), inserts `ORGANIZER`/`APPROVED` payment with `receivedAt ?? now`, runs `allocatePayment()`, inserts `payment_allocations`, and updates share + session settlement status.
  - Write unit tests in `tests/unit/payment-ledger.service.test.ts` covering queue assembly, approve (exact, edited partial, edited overpayment surplus, idempotent retry, rejected `422`), reject (revert to `UNPAID` vs `PARTIAL`, idempotent retry), direct payment (`receivedAt`, auto-oldest share, explicit `sessionShareId`, session auto-`SETTLED`, `409` idempotency conflict, organizer `422`), and cross-tenant `404`.
- **Verification Command:** `pnpm test tests/unit/payment-ledger.service.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-07` [API Routes]: Group Queue `GET` & Direct Player Payment `POST` Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/groups/[groupId]/queue/route.ts`
  2. `src/app/api/v1/players/[playerId]/payments/route.ts`
- **Description:** Wire thin Next.js 16 Route Handlers (no `dynamic` or `runtime` exports):
  - `GET /api/v1/groups/:groupId/queue`: `requireOrganizer()`, validates `:groupId` (`z.uuid()`), calls `paymentLedgerService.getGroupQueue(organizer.user.id, groupId)`, and returns `okJson(data)` with `Cache-Control: no-store`.
  - `POST /api/v1/players/:playerId/payments`: `requireOrganizer()`, validates `:playerId` (`z.uuid()`) and body via `parseJsonBody(request, RecordDirectPaymentInputSchema)`, calls `paymentLedgerService.recordDirectPayment(organizer.user.id, playerId, input)`, and returns `okJson(result, result.created ? CREATED.statusCode : SUCCESS.statusCode)`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-08` [API Routes]: Payment `approve` & `reject` `POST` Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/payments/[paymentId]/approve/route.ts`
  2. `src/app/api/v1/payments/[paymentId]/reject/route.ts`
- **Description:** Wire thin Next.js 16 Route Handlers (no `dynamic` or `runtime` exports) with `requireOrganizer()`, `:paymentId` (`z.uuid()`) validation, optional JSON body parsing (treating an empty body as `{}`), calling `paymentLedgerService.approvePayment()` and `paymentLedgerService.rejectPayment()`, returning `okJson(result, SUCCESS.statusCode)` and mapping errors via `handleRouteError()`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-09` [Client Hooks]: Verification Queue Query (30s Polling) & Payment Action Mutations
- **Target Files (1):**
  1. `src/lib/queries/payments.ts`
- **Description:** Implement typed TanStack Query hooks in `src/lib/queries/payments.ts`: `QUEUE_POLL_INTERVAL_MS = 30_000`, `paymentQueryKeys` (`all`, `queue(groupId)`), `useGroupQueueQuery(groupId)` fetching `GET /api/v1/groups/${groupId}/queue` validated with `VerificationQueueDtoSchema` (`refetchInterval: 30_000`, `refetchIntervalInBackground: false`, `refetchOnWindowFocus: true`), `useApprovePaymentMutation()`, `useRejectPaymentMutation()`, and `useRecordPaymentMutation()` validating responses with their respective Zod schemas and invalidating both `paymentQueryKeys.all` and `sessionQueryKeys.all` on success.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-10` [UI Components]: `<RecordPaymentDialog>` & `<ClaimReviewActions>` Organizer Controls
- **Target Files (2):**
  1. `src/components/organizer/record-payment-dialog.tsx`
  2. `src/components/organizer/claim-review-actions.tsx`
- **Description:**
  - Build `<RecordPaymentDialog>` (`role="dialog"`, `aria-modal="true"`, `Escape` & backdrop close): allows recording a direct `CASH` or `UPI` payment for `{ playerId, playerName, sessionShareId?, sessionTitle?, defaultAmountPaise }` with ₹ amount input, `CASH`/`UPI` toggle, editable `datetime-local` **Received At** input defaulting to current local time (explicitly labeled separate from the session date), optional `140`-char note, stable UUID `idempotencyKey` regenerated on field edits, loading spinner, and inline error alert.
  - Build `<ClaimReviewActions>` taking `{ paymentId, claimedAmountPaise, expectedNetDuePaise }`: provides 1-tap **Approve ₹X**, **Edit Amount** inline override (`Approve Edited ₹Y`), and **Reject** inline disclosure (optional `140`-char rejection reason + **Confirm Reject**), disabling sibling buttons while a mutation is in flight and rendering inline error messages on failure.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-11` [UI & Route]: `<VerificationQueueList>`, `/groups/[groupId]/queue` Page & Group Badge Link
- **Target Files (3):**
  1. `src/components/organizer/verification-queue-list.tsx`
  2. `src/app/(organizer)/groups/[groupId]/queue/page.tsx`
  3. `src/app/(organizer)/groups/[groupId]/page.tsx`
- **Description:**
  - Build `<VerificationQueueList>` rendering queue summary metrics (`pendingCount`, `totalClaimedPaise`, 30s live-refresh indicator + manual **Refresh** button), shimmer loading skeleton, error Retry banner, `"All caught up — no pending payment claims"` empty state, and claim cards showing player name, session link/date, mode badge (`UPI`/`CASH`), claimed time (`Asia/Kolkata`), expected due vs claimed amount (highlighting partial/overpayment differences), player note, and `<ClaimReviewActions>`.
  - Build `/groups/[groupId]/queue/page.tsx` mounting `<VerificationQueueList groupId={groupId} />` with breadcrumb navigation back to `/groups/[groupId]`.
  - Update `/groups/[groupId]/page.tsx` to display a prominent **Verification Queue** callout/button with a live pending-claims count badge (`useGroupQueueQuery(groupId)`) linking to `/groups/[groupId]/queue`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-12` [UI Components]: Inline Claim Verification & Record Payment Actions in `<PublishedSessionBanner>`
- **Target Files (1):**
  1. `src/components/organizer/published-session-banner.tsx`
- **Description:** Upgrade `<PublishedSessionBanner>` on `/sessions/[sessionId]` so organizers can verify claims and record offline payments directly from the session screen: display session recovery totals (confirmed vs pending vs remaining), show `paidPaise` / `netDuePaise` per attendee row, render pending claim details + inline `<ClaimReviewActions>` on `PENDING_VERIFICATION` shares, and render a **Record Payment** button on `UNPAID` / `PARTIAL` non-organizer shares that opens `<RecordPaymentDialog>` pre-targeted to that `sessionShareId`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-13` [Verification & Smoke]: End-to-End `FEAT-04` Smoke Test Suite & Full Build Verification
- **Target Files (1):**
  1. `tests/unit/payment-ledger-smoke.test.ts`
- **Description:** Write an end-to-end `FEAT-04` smoke test suite exercising the full lifecycle across `PublicSessionService`, `PaymentLedgerService`, `allocatePayment()`, and Zod v4 contracts: (1) anonymous player submits an `"I've Paid"` claim on a published session and it surfaces in `getGroupQueue()` with accurate `expectedNetDuePaise` vs `claimedAmountPaise`; (2) organizer approves with an edited partial amount → share moves to `PARTIAL`, `SHARE` allocation is recorded, and retrying `approvePayment` is idempotent; (3) player submits a second claim for remaining due + overpayment and organizer approves → share moves to `SETTLED` and excess is recorded as a `CREDIT` allocation (`Σ allocations === amountPaise`); (4) another player's claim is rejected with a reason → share reverts cleanly to `UNPAID`; (5) organizer records a direct `CASH` payment with custom `receivedAt` on that final share → share settles and parent session automatically transitions to `SETTLED`. Run full workspace verification (`typecheck`, `lint`, `test`, `build`).
- **Verification Command:** `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **Status:** `COMPLETED`

---

## 6. Where We Ended & Continuity Notes
*(To be filled out by the implementation agent once all microtasks are complete)*

- **Final Status:** `Completed` (`2026-12-03` — all `13/13` microtasks verified with `typecheck`, `lint`, `117/117` unit tests, and `next build`)
- **Files Modified / Created:**
  - Data Layer: `src/server/db/schema/payment-allocation.ts`, `src/server/db/schema/index.ts`, `drizzle/0003_add_payment_allocations.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0003_snapshot.json`
  - Pure Domain & Contracts: `src/domain/allocation.ts`, `src/contracts/payments.ts`, `src/contracts/sessions.ts`
  - Domain Services: `src/server/services/sessions.service.ts`, `src/server/services/payment-ledger.service.ts`
  - API Routes: `src/app/api/v1/groups/[groupId]/queue/route.ts`, `src/app/api/v1/players/[playerId]/payments/route.ts`, `src/app/api/v1/payments/[paymentId]/approve/route.ts`, `src/app/api/v1/payments/[paymentId]/reject/route.ts`
  - Client Hooks & UI: `src/lib/queries/payments.ts`, `src/components/organizer/record-payment-dialog.tsx`, `src/components/organizer/claim-review-actions.tsx`, `src/components/organizer/verification-queue-list.tsx`, `src/components/organizer/published-session-banner.tsx`
  - Organizer Routes: `src/app/(organizer)/groups/[groupId]/queue/page.tsx`, `src/app/(organizer)/groups/[groupId]/page.tsx`
  - Tests: `tests/unit/allocation.test.ts`, `tests/unit/payments-contracts.test.ts`, `tests/unit/sessions-contracts.test.ts`, `tests/unit/payment-ledger.service.test.ts`, `tests/unit/payment-ledger-smoke.test.ts`
- **Known Limitations / Deferred to Future Slices:**
  - Compensating payment reversals (`POST /api/v1/payments/:paymentId/reverse`), `credit_transactions` ledger table, cross-session multi-share FIFO auto-settlement, automatic credit wallet application on session publish, and per-player ledger breakdown (`GET /api/v1/players/:playerId/ledger`) belong to **Slice `005` (`FEAT-05`)**.
- **Recommended Next Slice:** `005-fifo-settlement-credit-wallet.md` (`FEAT-05`)
