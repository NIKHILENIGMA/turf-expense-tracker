# Slice `003`: Shareable Session Link, UPI Pay & "I've Paid" Claim (`FEAT-03`)

- **Feature ID:** `FEAT-03`
- **Phase / Priority:** `Phase 1: MVP Core / P0`
- **Status:** `Completed` *(`implement` sets `In Progress` when TASK-01 starts and `Completed` when all microtasks are `COMPLETED`)*
- **Derived From:** [`docs/PRD.md`](../PRD.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)
- **Started:** `2026-12-02`
- **Completed:** `2026-12-02`

---

## 1. Slice Boundary & Requirements Context

- **Goal:** Deliver the unauthenticated public session experience at `/s/[slug]` with SSR + WhatsApp OpenGraph previews, redacted expense/share breakdown, dual-segment recovery progress bar, pre-filled `upi://pay` deep link + QR code/VPA copy fallback, and rate-limited, idempotent anonymous `"I've Paid"` payment claim submission backed by the append-only `payments` ledger table.
- **Actor / Client Surface:** Anonymous Player (no login, no app install) on mobile/desktop web at `/s/[slug]`.
- **Prerequisites & Dependencies:** Completed `Slice 001` (`FEAT-01`) and `Slice 002` (`FEAT-02`) — `user` (`upi_vpa`, `upi_payee_name`), `groups`, `players`, `sessions` (`public_slug`, `status`, `total_paise`), `expense_items`, `session_shares`, `src/domain/money.ts`, `src/domain/share-status.ts`, `src/server/http.ts`, `src/constants/errors.ts`, and `<Providers>` (TanStack Query).
- **Permissions & RBAC:**
  - `GET /api/v1/public/sessions/:slug`, `POST /api/v1/public/sessions/:slug/claims`, and `/s/[slug]` are **Public** (no Better-Auth session required).
  - Access is capability-scoped strictly to the unguessable 10-char `sessions.public_slug` (~59 bits of entropy) and limited to `PUBLISHED` or `SETTLED` sessions (`DRAFT` or unknown slugs return `404 NOT_FOUND`).
  - **Privacy Redaction (CRITICAL):** Public payloads must **never** expose player phone numbers (`players.phone`), organizer email (`user.email`), `groupId`, `playerId`, or other groups' data. Only the organizer's `upiVpa` + `upiPayeeName` (for payment), itemized expenses, and share rows (`shareId`, `playerName`, tier, amounts, status, pending claim) are exposed.
- **Critical Business Rules & Edge Cases:**
  - **Rule 1 (UPI Deep Link & QR Parity):** `src/domain/upi.ts` builds `upi://pay?pa=<vpa>&pn=<payee>&am=<rupees.2dp>&cu=INR&tn=Turf%20<dd-MMM>%20-%20<player>` with RFC-3986 `%20` percent-encoding (never `+` spaces), exact 2-decimal rupee formatting from integer paise, and transaction note `tn` truncated cleanly to `≤ 50` characters. The exact same URI powers both the mobile **"Pay via UPI"** deep link and the rendered `qrcode` image.
  - **Rule 2 (Claim Amount & `SETTLED` Guard):** Claims on an already-`SETTLED` share (including the organizer's self-share or shares where `paidPaise + creditAppliedPaise >= sharePaise`) are rejected with `422 UNPROCESSABLE_ENTITY`. For `UNPAID`, `PARTIAL`, or `PENDING_VERIFICATION` shares, any integer amount `1..1_000_000` paise (`₹0.01` to `₹10,000`) is allowed—supporting both partial payments and overpayments that feed future FIFO settlement / credit wallet (`FEAT-05`). `note` is capped at `140` chars.
  - **Rule 3 (Idempotency & Duplicate Pending Claim Merge):** Every claim carries a client-generated UUID `idempotencyKey`.
    - Exact retry with an already-processed `idempotencyKey` on the same `shareId` returns the existing `PENDING` claim idempotently (`200 OK`, `merged: false`); reusing an `idempotencyKey` for a different share returns `409 CONFLICT`.
    - A new claim (`idempotencyKey` not seen before) targeting a share that already has a `PENDING` claim **merges by replacing** `amount_paise`, `mode`, `note`, `claimed_at`, `received_at`, and `idempotency_key` on that single pending row inside a `FOR UPDATE` transaction (`200 OK`, `merged: true`), backed by Postgres partial unique index `UNIQUE(claim_share_id) WHERE verification_status = 'PENDING' AND claim_share_id IS NOT NULL`.
    - A brand-new claim inserts into `payments` (`source = 'CLAIM'`, `verification_status = 'PENDING'`), transitions `session_shares.status` to `'PENDING_VERIFICATION'`, and returns `201 Created` (`merged: false`).
  - **Rule 4 (Dual-Segment Recovery Progress):** Recovery progress counts confirmed recovery (`Σ min(sharePaise, organizer ? sharePaise : paidPaise + creditAppliedPaise)`) as the primary **green** bar, and pending claims (`Σ min(netDuePaise, pendingClaim.amountPaise)`) as a secondary **amber** bar (combined width capped at 100%). Nothing settles until organizer approval (`FEAT-04`).
  - **Rule 5 (Abuse & Rate Limiting):** In-app sliding-window IP rate limiter enforces **10 requests / 60 seconds / IP** on `POST /api/v1/public/sessions/:slug/claims`, returning `429 TOO_MANY_REQUESTS` with a `Retry-After` header as defense-in-depth alongside Vercel Firewall.
  - **Rule 6 (Live Sync & Device Memory):** `/s/[slug]` hydrates from SSR `initialData` and polls `GET /api/v1/public/sessions/:slug` every **15 seconds** while the tab is visible + refetches on window focus. Selected share ID is optionally remembered per-slug in `localStorage` so returning players immediately see their own payment/verification status.
  - **Scope Boundary:** Approving/editing/rejecting claims and direct cash recording belong to **Slice `004` (`FEAT-04`)**. FIFO allocation and player credit balances belong to **Slice `005` (`FEAT-05`)**. Paying for friends (`beneficiaryShareIds[]`) belongs to **Slice `006` (`FEAT-06`)**.

---

## 2. Data Model & Schema Changes

Adds the `payments` table (and its three Postgres enums) in a dedicated file `src/server/db/schema/payment.ts`, aligned with [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md) §3.1–§3.2 so `FEAT-04` and `FEAT-05` build on the exact same table without destructive migrations.

| Table / Store | Column / Field | Type & Constraints | Indexes & Relations | Cascade / Audit |
|---|---|---|---|---|
| `payments` | `id` | `uuid` PK `DEFAULT gen_random_uuid()` | PRIMARY KEY | — |
| `payments` | `group_id` | `uuid` NOT NULL | FK → `groups.id`; `INDEX(group_id, verification_status, created_at)` | `ON DELETE CASCADE` |
| `payments` | `payer_player_id` | `uuid` NOT NULL | FK → `players.id`; `INDEX(payer_player_id, received_at DESC)` | `ON DELETE RESTRICT` |
| `payments` | `claim_share_id` | `uuid` NULL | FK → `session_shares.id`; `UNIQUE(claim_share_id) WHERE verification_status = 'PENDING' AND claim_share_id IS NOT NULL` | `ON DELETE SET NULL` |
| `payments` | `amount_paise` | `integer` NOT NULL `CHECK (amount_paise > 0)` | — | Integer minor units |
| `payments` | `mode` | `payment_mode` enum (`'UPI'`, `'CASH'`) NOT NULL | — | — |
| `payments` | `source` | `payment_source` enum (`'CLAIM'`, `'ORGANIZER'`, `'REVERSAL'`) NOT NULL | — | — |
| `payments` | `verification_status` | `payment_verification_status` enum (`'PENDING'`, `'APPROVED'`, `'REJECTED'`, `'REVERSED'`) NOT NULL | Composite queue index | — |
| `payments` | `claimed_at` | `timestamptz` NULL | — | Set for `CLAIM` rows |
| `payments` | `received_at` | `timestamptz` NOT NULL `DEFAULT now()` | Descending payer index | Editable in `FEAT-04` |
| `payments` | `approved_at` | `timestamptz` NULL | — | Set in `FEAT-04` |
| `payments` | `approved_by` | `text` NULL | FK → `user.id` | `ON DELETE SET NULL` |
| `payments` | `rejected_reason` | `text` NULL | — | Set in `FEAT-04` |
| `payments` | `note` | `text` NULL | — | Max 140 chars in Zod |
| `payments` | `idempotency_key` | `text` NULL | `UNIQUE(idempotency_key) WHERE idempotency_key IS NOT NULL` | Exact-retry guard |
| `payments` | `reverses_payment_id` | `uuid` NULL `CHECK ((source = 'REVERSAL' AND reverses_payment_id IS NOT NULL) OR (source <> 'REVERSAL' AND reverses_payment_id IS NULL))` | Self-FK → `payments.id` | `ON DELETE RESTRICT` |
| `payments` | `created_at` | `timestamptz` NOT NULL `DEFAULT now()` | Composite queue index | Append-only audit |

---

## 3. API Contract Specifications

All handlers validate inputs with Zod v4 and return `{ data }` on success or `{ error: { code, message, details? } }` on failure.

### Endpoint: `GET /api/v1/public/sessions/:slug`
- **Authentication:** Public (capability-scoped via `public_slug`, only `PUBLISHED` / `SETTLED` sessions)
- **URL / Query Params:** `:slug` (URL-safe slug, 6–32 chars matching `^[A-Za-z0-9_-]+$`)
- **Success Response (`200 OK`):**
```json
{
  "data": {
    "slug": "aB3k9Lm2Qp",
    "title": "Sunday Morning Turf",
    "groupName": "Indiranagar FC",
    "sessionDate": "2026-12-06",
    "startTime": "07:00:00",
    "durationMin": 120,
    "studentWeightBp": 5000,
    "status": "PUBLISHED",
    "totalPaise": 218000,
    "publishedAt": "2026-12-06T09:15:00.000Z",
    "settledAt": null,
    "payee": {
      "upiVpa": "nikhil@okaxis",
      "payeeName": "Nikhil Sharma"
    },
    "items": [
      {
        "id": "11111111-1111-4111-8111-111111111111",
        "category": "TURF",
        "label": "2 hr turf booking",
        "unitCostPaise": 200000,
        "quantity": 1,
        "lineTotalPaise": 200000
      }
    ],
    "shares": [
      {
        "id": "22222222-2222-4222-8222-222222222222",
        "playerName": "Aarav",
        "isOrganizer": false,
        "isGuest": false,
        "tier": "FULL",
        "sharePaise": 21800,
        "creditAppliedPaise": 0,
        "paidPaise": 0,
        "netDuePaise": 21800,
        "status": "UNPAID",
        "pendingClaim": null
      }
    ],
    "recovery": {
      "totalPaise": 218000,
      "confirmedPaise": 21800,
      "pendingPaise": 0,
      "remainingPaise": 196200,
      "confirmedPercent": 10,
      "pendingPercent": 0,
      "settledCount": 1,
      "pendingCount": 0,
      "unpaidCount": 11,
      "totalAttendeeCount": 12
    }
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`VALIDATION_ERROR`): Malformed `:slug` parameter.
  - `404 Not Found` (`NOT_FOUND`): Session does not exist or is still `DRAFT`.

### Endpoint: `POST /api/v1/public/sessions/:slug/claims`
- **Authentication:** Public (rate-limited at `10 req / 60 s / IP`)
- **Request Body (Example):**
```json
{
  "shareId": "22222222-2222-4222-8222-222222222222",
  "amountPaise": 21800,
  "mode": "UPI",
  "note": "Paid via GPay",
  "idempotencyKey": "33333333-3333-4333-8333-333333333333"
}
```
- **Success Response (`201 Created` for new claim, `200 OK` for idempotent retry or merged duplicate pending claim):**
```json
{
  "data": {
    "claimId": "44444444-4444-4444-8444-444444444444",
    "shareId": "22222222-2222-4222-8222-222222222222",
    "amountPaise": 21800,
    "mode": "UPI",
    "note": "Paid via GPay",
    "verificationStatus": "PENDING",
    "shareStatus": "PENDING_VERIFICATION",
    "claimedAt": "2026-12-06T09:20:00.000Z",
    "merged": false
  }
}
```
- **Error Responses:**
  - `400 Bad Request` (`BAD_REQUEST` / `VALIDATION_ERROR`): Invalid JSON, invalid UUIDs, `amountPaise` outside `1..1_000_000`, or `note > 140` chars.
  - `404 Not Found` (`NOT_FOUND`): Unknown/draft slug, or `shareId` does not belong to this session.
  - `409 Conflict` (`CONFLICT`): `idempotencyKey` was already used for a different share.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Target share is already `SETTLED` (including organizer self-share).
  - `429 Too Many Requests` (`TOO_MANY_REQUESTS`): Exceeded 10 claims/min/IP (includes `Retry-After` header).

---

## 4. UI Surfaces & Interaction States

| Component / Screen | Route Path | State / Hook | Loading State | Empty State | Error State |
|---|---|---|---|---|---|
| `PublicSessionPage` | `/s/[slug]` | SSR `publicSessionService.getPublicSessionBySlug()` + `<Suspense>` | `PublicSessionSkeleton` shimmer cards | `not-found.tsx` ("Session link not found or not published yet") | Full-page error fallback or inline refresh banner with Retry |
| `PublicSessionView` | Mounted in `/s/[slug]` | `usePublicSessionQuery(slug, initialData)` (15s visible polling + window focus) + `localStorage` remembered share | Subtle background refresh indicator | All-settled celebratory banner when `status === 'SETTLED'` | Non-blocking amber banner if background poll fails (keeps last known data visible + Retry button) |
| `PublicSessionHeader` | Embedded in `/s/[slug]` | `PublicSessionDto` (`recovery`, `items`) | — | "No itemized expenses" fallback (guarded at publish) | — |
| `PublicAttendeeList` | Embedded in `/s/[slug]` | `shares[]`, search filter, remembered `shareId` | — | "No players match `<query>`" with Clear Search button | — |
| `PayClaimSheet` | Bottom sheet (mobile) / centered dialog (desktop) | `useSubmitPublicClaimMutation(slug)` | Submit button spinner + inputs disabled while submitting | — | Inline field errors (amount/note), `422` already-settled notice, and `429` rate-limit countdown banner |
| `UpiQrPanel` | Embedded in `PayClaimSheet` | Pure `buildUpiPayUri()` + `qrcode.toDataURL()` | Shimmer square while QR PNG generates | Fallback copyable VPA card if organizer VPA is missing | Inline QR generation fallback showing copyable VPA + raw amount |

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
| `TASK-01` | Data Layer | `payments` Drizzle Schema & Enums | `COMPLETED` |
| `TASK-02` | Data Layer | Generate & Apply `payments` SQL Migration | `COMPLETED` |
| `TASK-03` | Pure Domain | UPI Deep-Link Builder (`upi.ts`), Recovery Summary & Unit Tests | `COMPLETED` |
| `TASK-04` | Contracts | Public Session & Claim Zod v4 Contracts & Unit Tests | `COMPLETED` |
| `TASK-05` | Server Infra | Sliding-Window IP Rate Limiter & Unit Tests | `COMPLETED` |
| `TASK-06` | Domain Service | Class-Based `PublicSessionService` & Service Unit Tests | `COMPLETED` |
| `TASK-07` | API Routes | Public Session `GET` & Claims `POST` Route Handlers | `COMPLETED` |
| `TASK-08` | Client Hooks | Public Session Query (15s Polling), Claim Mutation & Device Memory | `COMPLETED` |
| `TASK-09` | UI Components | Install `qrcode` & Build `<UpiQrPanel>` (Deep Link, QR & Copy VPA) | `COMPLETED` |
| `TASK-10` | UI Components | `<PublicSessionHeader>` (Dual Recovery Bar & Breakdown) & `<PublicAttendeeList>` | `COMPLETED` |
| `TASK-11` | UI Components | Responsive `<PayClaimSheet>` & `<PublicSessionView>` Interactive Shell | `COMPLETED` |
| `TASK-12` | Route & SSR | `/s/[slug]` SSR Page with OpenGraph Metadata, Skeleton & `not-found.tsx` | `COMPLETED` |
| `TASK-13` | Verification & Smoke | End-to-End `FEAT-03` Smoke Test Suite & Full Build Verification | `COMPLETED` |

---

### `TASK-01` [Data Layer]: `payments` Drizzle Schema & Enums
- **Target Files (2):**
  1. `src/server/db/schema/payment.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Create `src/server/db/schema/payment.ts` defining `paymentModeEnum` (`'UPI'`, `'CASH'`), `paymentSourceEnum` (`'CLAIM'`, `'ORGANIZER'`, `'REVERSAL'`), `paymentVerificationStatusEnum` (`'PENDING'`, `'APPROVED'`, `'REJECTED'`, `'REVERSED'`), and the `payments` table matching Section 2 (all FKs, self-referencing `reversesPaymentId`, CHECK constraints for `amount_paise > 0` and reversal-reference invariant, queue index `(group_id, verification_status, created_at)`, payer index `(payer_player_id, received_at DESC)`, partial unique index on `claim_share_id` where `verification_status = 'PENDING' AND claim_share_id IS NOT NULL`, and partial unique index on `idempotency_key` where `idempotency_key IS NOT NULL`). Export `PaymentMode`, `PaymentSource`, `PaymentVerificationStatus`, `Payment` (`InferSelectModel`), and `NewPayment` (`InferInsertModel`). Re-export `./payment` from `src/server/db/schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-02` [Data Layer]: Generate & Apply `payments` SQL Migration
- **Target Files (3):**
  1. `drizzle/0002_add_payments.sql`
  2. `drizzle/meta/_journal.json`
  3. `drizzle/meta/0002_snapshot.json`
- **Description:** Run `pnpm db:generate --name add_payments` to generate the Drizzle SQL migration for the `payments` table, enums, partial unique indexes, and check constraints, inspect the generated SQL to confirm all partial unique indexes and check constraints are accurate, and apply it cleanly to local Docker Postgres (`pnpm db:migrate`).
- **Verification Command:** `pnpm db:migrate && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-03` [Pure Domain]: UPI Deep-Link Builder (`upi.ts`), Recovery Summary & Unit Tests
- **Target Files (3):**
  1. `src/domain/upi.ts`
  2. `src/domain/share-status.ts`
  3. `tests/unit/upi.test.ts`
- **Description:** Implement framework-free `buildUpiPayUri()` and `formatUpiNoteDate()` in `src/domain/upi.ts`: validates integer `amountPaise > 0` and non-empty `vpa`, formats `am` to exact 2-decimal rupees, constructs `tn` as `Turf <dd-MMM> - <playerName>` (whitespace-collapsed and truncated to `≤ 50` chars), and encodes query params with RFC-3986 `%20` spaces (`encodeURIComponent`, never `+`). Add `calculateRecoverySummary()` in `src/domain/share-status.ts` computing integer-paise `confirmedPaise`, `pendingPaise` (capped per share at `netDuePaise`), `remainingPaise`, `confirmedPercent`, `pendingPercent` (`confirmedPercent + pendingPercent <= 100`), and settled/pending/unpaid attendee counts. Write comprehensive unit tests in `tests/unit/upi.test.ts` covering canonical UPI URIs, special characters, `50`-char `tn` truncation, invalid input guards, and recovery-summary edge cases (overpayment claim capping, organizer self-share, 100% settled).
- **Verification Command:** `pnpm test tests/unit/upi.test.ts tests/unit/share-status.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-04` [Contracts]: Public Session & Claim Zod v4 Contracts & Unit Tests
- **Target Files (2):**
  1. `src/contracts/public-session.ts`
  2. `tests/unit/public-session-contracts.test.ts`
- **Description:** Create Zod v4 contracts in `src/contracts/public-session.ts` using top-level validators (`z.uuid()`, `z.iso.datetime()`, `z.iso.date()`): `MAX_CLAIM_AMOUNT_PAISE = 1_000_000`, `MAX_CLAIM_NOTE_LENGTH = 140`, `PublicSlugParamSchema`, `PaymentModeSchema`, `CreatePublicClaimInputSchema` (trimming blank notes to `null`), `PublicExpenseItemDtoSchema`, `PublicPendingClaimDtoSchema`, `PublicShareDtoSchema` (explicitly excluding PII such as phone/email), `PublicRecoveryDtoSchema`, `PublicSessionDtoSchema`, and `PublicClaimResultDtoSchema`. Add unit tests in `tests/unit/public-session-contracts.test.ts` validating boundaries (`amountPaise = 0`, `1`, `1_000_000`, `1_000_001`; note length `140` vs `141`; malformed slug/UUID rejection).
- **Verification Command:** `pnpm test tests/unit/public-session-contracts.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-05` [Server Infra]: Sliding-Window IP Rate Limiter & Unit Tests
- **Target Files (2):**
  1. `src/server/rate-limit.ts`
  2. `tests/unit/rate-limit.test.ts`
- **Description:** Implement `SlidingWindowRateLimiter` (`server-only`) with configurable `limit`, `windowMs`, injectable `now()` clock for deterministic testing, bounded memory cleanup of expired buckets, `extractClientIp(request)` (safely reading the left-most IP from `x-forwarded-for`, falling back to `x-real-ip` or `'unknown'`), and an exported `publicClaimRateLimiter` (`10` requests per `60_000` ms). Return `{ allowed, remaining, retryAfterSec }`. Add deterministic unit tests in `tests/unit/rate-limit.test.ts` verifying allow/block thresholds, sliding-window expiry recovery, per-IP isolation, and header extraction.
- **Verification Command:** `pnpm test tests/unit/rate-limit.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-06` [Domain Service]: Class-Based `PublicSessionService` & Service Unit Tests
- **Target Files (2):**
  1. `src/server/services/public-session.service.ts`
  2. `tests/unit/public-session.service.test.ts`
- **Description:** Implement class-based `PublicSessionService` (lazy `this.db` getter, optional constructor DB provider, JSDoc comments, `publicSessionService` singleton, using `DomainError.from(...)` with `@/constants/errors`):
  - `getPublicSessionBySlug(slug)`: queries published/settled session joined with `groups` & `user` (returning `404 NOT_FOUND` for missing/draft sessions), loads expense items, shares joined with redacted player fields (`name`, `isOrganizer`, `isGuest` only — never `phone`), and active `PENDING` claims; sorts shares alphabetically by `playerName`, derives share statuses and `calculateRecoverySummary()`, and returns `PublicSessionDto`.
  - `submitPublicClaim(slug, input)`: runs inside `this.db.transaction()`: validates published/settled session (`404`), handles exact `idempotencyKey` replay (`200` idempotent return if same `shareId`, `409 CONFLICT` if different share), locks target `session_shares` row `FOR UPDATE` (`404` if not in session), rejects already-settled/organizer shares (`422 UNPROCESSABLE_ENTITY`), merges duplicate `PENDING` claim by updating `amountPaise`/`mode`/`note`/`claimedAt`/`receivedAt`/`idempotencyKey` (`merged: true`) OR inserts a new `CLAIM` `PENDING` row (`merged: false`, `created: true`), updates `session_shares.status = 'PENDING_VERIFICATION'`, and returns `{ result, created }`.
  - Add unit tests in `tests/unit/public-session.service.test.ts` covering redaction, status/recovery assembly, settled rejection, duplicate merge, and idempotency-key conflict paths.
- **Verification Command:** `pnpm test tests/unit/public-session.service.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-07` [API Routes]: Public Session `GET` & Claims `POST` Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/public/sessions/[slug]/route.ts`
  2. `src/app/api/v1/public/sessions/[slug]/claims/route.ts`
- **Description:** Wire thin Next.js App Router Route Handlers (no `dynamic` or `runtime` exports for Next.js 16 `cacheComponents` compatibility):
  - `GET /api/v1/public/sessions/:slug`: validates `:slug` with `PublicSlugParamSchema`, calls `publicSessionService.getPublicSessionBySlug(slug)`, returns `okJson(data)` (`Cache-Control: no-store`), and catches via `handleRouteError()`.
  - `POST /api/v1/public/sessions/:slug/claims`: enforces `publicClaimRateLimiter.check(extractClientIp(request))` (returning `429 TOO_MANY_REQUESTS` with `Retry-After` header when exceeded), validates `:slug` and JSON body via `parseJsonBody(request, CreatePublicClaimInputSchema)`, calls `publicSessionService.submitPublicClaim(slug, input)`, and returns `okJson(result, created ? CREATED.statusCode : SUCCESS.statusCode)`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-08` [Client Hooks]: Public Session Query (15s Polling), Claim Mutation & Device Memory
- **Target Files (1):**
  1. `src/lib/queries/public-session.ts`
- **Description:** Implement TanStack Query hooks and SSR-safe `localStorage` helpers in `src/lib/queries/public-session.ts`: `publicSessionQueryKeys.detail(slug)`, `usePublicSessionQuery(slug, initialData)` fetching `GET /api/v1/public/sessions/${slug}` validated with `PublicSessionDtoSchema` (`refetchInterval: 15_000`, `refetchIntervalInBackground: false`, `refetchOnWindowFocus: true`), `useSubmitPublicClaimMutation(slug)` posting to `POST /api/v1/public/sessions/${slug}/claims` validated with `PublicClaimResultDtoSchema` and invalidating `publicSessionQueryKeys.detail(slug)` on success, plus `getRememberedShareId(slug)` / `setRememberedShareId(slug, shareId)` with `try/catch` safety.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-09` [UI Components]: Install `qrcode` & Build `<UpiQrPanel>` (Deep Link, QR & Copy VPA)
- **Target Files (3):**
  1. `package.json`
  2. `pnpm-lock.yaml`
  3. `src/components/public/upi-qr-panel.tsx`
- **Description:** Install `qrcode` and `@types/qrcode` (`pnpm add qrcode && pnpm add -D @types/qrcode`). Build client component `<UpiQrPanel>` taking `{ upiVpa, payeeName, amountPaise, sessionDate, playerName }`: computes the URI via `buildUpiPayUri()`, renders a prominent primary **"Pay ₹X via UPI"** `<a>` deep-link button, generates a scannable QR PNG data URL via `qrcode.toDataURL()` (with shimmer loading square and error fallback), and renders a copyable UPI VPA row with one-tap **Copy UPI ID** feedback. On desktop (`md:`), the QR + VPA section is expanded by default; on mobile (`< md`), it starts collapsed behind a **"Show QR code / Copy UPI ID"** toggle.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-10` [UI Components]: `<PublicSessionHeader>` (Dual Recovery Bar & Breakdown) & `<PublicAttendeeList>`
- **Target Files (2):**
  1. `src/components/public/public-session-header.tsx`
  2. `src/components/public/public-attendee-list.tsx`
- **Description:**
  - Build `<PublicSessionHeader>` displaying group name, session title, date/start time/duration (`en-IN` formatting), status badge (`PUBLISHED` / `SETTLED`), a **dual-segment recovery progress bar** (green confirmed recovery + amber pending claims segment, exact ₹ recovered / pending / remaining counts, and `"100% Recovered"` state), and an expandable **Expense Breakdown** card listing every `expense_items` row (`category`, `label`, `unitCost × qty`, `lineTotal`) summing to `totalPaise`.
  - Build `<PublicAttendeeList>` rendering an optional search input (when attendees > 6) and mobile-friendly tappable attendee cards showing player name, `"You"` badge (when matching remembered share), tier badge (`FULL`/`STUDENT`/`CUSTOM`), `Organizer` / `Guest` pill, status pill (`UNPAID`, `PARTIAL`, `PENDING_VERIFICATION` with claimed amount, `SETTLED`), and net due amount with a clear **"Pay"** / **"Update claim"** / **"Settled"** action affordance.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-11` [UI Components]: Responsive `<PayClaimSheet>` & `<PublicSessionView>` Interactive Shell
- **Target Files (2):**
  1. `src/components/public/pay-claim-sheet.tsx`
  2. `src/components/public/public-session-view.tsx`
- **Description:**
  - Build `<PayClaimSheet>` rendering a mobile bottom-sheet / desktop modal dialog (`role="dialog"`, `aria-modal="true"`, backdrop click & `Escape` close) for the selected share: shows share breakdown (total share, credit applied, already paid, net due), embeds `<UpiQrPanel>` wired to the live claim amount so editing the amount updates the UPI URI & QR code immediately, and provides the **"I've Paid"** form (rupees input pre-filled with `netDuePaise` or existing pending claim amount, `UPI` / `CASH` mode toggle, optional note with `140`-char counter, "Remember me on this device" checkbox, stable UUID `idempotencyKey` per submission attempt, loading spinner, inline validation + `422`/`429` error display, and submitted/updated confirmation state).
  - Build `<PublicSessionView>` hydrating from SSR `initialData` via `usePublicSessionQuery(slug, initialData)`, displaying a quick **"Welcome back, <Name>"** banner for a remembered player with 1-tap reopen/status summary, live-polling indicator + manual Refresh button, non-blocking poll-error retry banner, `<PublicSessionHeader>`, `<PublicAttendeeList>`, and `<PayClaimSheet>`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-12` [Route & SSR]: `/s/[slug]` SSR Page with OpenGraph Metadata, Skeleton & `not-found.tsx`
- **Target Files (3):**
  1. `src/app/s/[slug]/page.tsx`
  2. `src/app/s/[slug]/not-found.tsx`
  3. `src/components/public/public-session-skeleton.tsx`
- **Description:**
  - Build `src/components/public/public-session-skeleton.tsx` with shimmer placeholders for the header, recovery bar, breakdown, and attendee list.
  - Build `src/app/s/[slug]/not-found.tsx` with a clear mobile-first empty/404 state ("Session link not found or not published yet").
  - Build `src/app/s/[slug]/page.tsx` as a Next.js 16 Server Component compatible with `cacheComponents: true`: wraps the async slug resolution + `publicSessionService.getPublicSessionBySlug(slug)` data loader inside `<Suspense fallback={<PublicSessionSkeleton />}>`, calls `notFound()` when a slug is invalid/missing/draft, renders `<PublicSessionView initialData={session} />`, and exports `generateMetadata()` returning clean WhatsApp/OpenGraph tags (`title`, `description`, `openGraph`) without exposing private phone numbers or organizer email.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-13` [Verification & Smoke]: End-to-End `FEAT-03` Smoke Test Suite & Full Build Verification
- **Target Files (1):**
  1. `tests/unit/public-session-smoke.test.ts`
- **Description:** Write an end-to-end `FEAT-03` smoke test suite verifying the full vertical flow across domain helpers, Zod contracts, `PublicSessionService`, and `SlidingWindowRateLimiter`: (1) published session payload redacts PII (`phone`/`email`) and builds valid `upi://pay` URIs matching each share's `netDuePaise`; (2) first claim transitions share to `PENDING_VERIFICATION` (`created: true`, `merged: false`); (3) exact `idempotencyKey` retry returns the existing claim idempotently; (4) second claim with a new key merges/replaces amount, mode, and note (`merged: true`); (5) claim on a `SETTLED` or organizer self-share fails with `422`; (6) draft/unknown slug fails with `404`; (7) 11th request within 60 s from the same IP is rejected by the rate limiter (`429`). Run full workspace verification (`typecheck`, `lint`, `test`, `build`).
- **Verification Command:** `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **Status:** `COMPLETED`

---

## 6. Where We Ended & Continuity Notes
*(To be filled out by the implementation agent once all microtasks are complete)*

- **Final Status:** `Completed` (`2026-12-02` — all `13/13` microtasks verified with `typecheck`, `lint`, `96/96` unit tests, and `next build`)
- **Files Modified / Created:**
  - Data Layer: `src/server/db/schema/payment.ts`, `src/server/db/schema/index.ts`, `drizzle/0002_add_payments.sql`, `drizzle/meta/_journal.json`, `drizzle/meta/0002_snapshot.json`
  - Pure Domain & Contracts: `src/domain/upi.ts`, `src/domain/share-status.ts`, `src/contracts/public-session.ts`
  - Server Infra & Services: `src/server/rate-limit.ts`, `src/server/services/public-session.service.ts`
  - API Routes: `src/app/api/v1/public/sessions/[slug]/route.ts`, `src/app/api/v1/public/sessions/[slug]/claims/route.ts`
  - Client Hooks & UI: `src/lib/queries/public-session.ts`, `src/components/public/upi-qr-panel.tsx`, `src/components/public/public-session-header.tsx`, `src/components/public/public-attendee-list.tsx`, `src/components/public/pay-claim-sheet.tsx`, `src/components/public/public-session-view.tsx`, `src/components/public/public-session-skeleton.tsx`
  - SSR Route: `src/app/s/[slug]/page.tsx`, `src/app/s/[slug]/not-found.tsx`
  - Tests: `tests/unit/upi.test.ts`, `tests/unit/public-session-contracts.test.ts`, `tests/unit/rate-limit.test.ts`, `tests/unit/public-session.service.test.ts`, `tests/unit/public-session-smoke.test.ts`
- **Known Limitations / Deferred to Future Slices:**
  - Approving, editing, rejecting, reversing claims, and direct cash/UPI recording belong to Slice `004` (`FEAT-04`).
  - FIFO auto-settlement across sessions and player credit wallet application belong to Slice `005` (`FEAT-05`).
  - Paying for multiple beneficiaries in one claim belongs to Slice `006` (`FEAT-06`).
- **Recommended Next Slice:** `004-verification-queue-ledger.md` (`FEAT-04`)
