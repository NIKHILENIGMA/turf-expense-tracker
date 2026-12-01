# Slice `002`: Weighted Split Engine (`FEAT-02`)

- **Feature ID:** `FEAT-02`
- **Phase / Priority:** `Phase 1: MVP Core / P0`
- **Status:** `Completed` *(`implement` sets `In Progress` when TASK-01 starts and `Completed` when all microtasks are `COMPLETED`)*
- **Derived From:** [`docs/PRD.md`](../PRD.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)
- **Started:** `2026-12-01`
- **Completed:** `2026-12-01`

---

## 1. Slice Boundary & Requirements Context

- **Goal:** Implement the deterministic integer-paise weighted split engine (`FULL`, `STUDENT`, `CUSTOM`), prove exact paise conservation via unit and 10,000-case `fast-check` property tests, expose server-side `preview-split` and idempotent `publish` endpoints, and wire live split preview + publish + copyable `/s/[slug]` link UX into `/sessions/[sessionId]`.
- **Actor / Client Surface:** System domain engine (`src/domain/split.ts`) + Organizer on `/sessions/[sessionId]`.
- **Prerequisites & Dependencies:** Completed `Slice 001` (`FEAT-01`) — `sessions`, `expense_items`, and `session_shares` tables (`0000_init_feat01.sql`), `src/domain/money.ts`, `src/utils/slug.ts`, `SessionService`, and the draft Session Builder UI.
- **Permissions & RBAC:**
  - Both `POST /api/v1/sessions/:sessionId/preview-split` and `POST /api/v1/sessions/:sessionId/publish` require an authenticated Better-Auth organizer (`requireOrganizer()`).
  - Both enforce tenant isolation via `groups.owner_user_id = session.user.id` (`404 NOT_FOUND` on mismatch).
- **Critical Business Rules & Edge Cases:**
  - **Rule 1 (Pure Integer-Paise Weighted Formula):** Given integer total `T > 0`, fixed `CUSTOM` sum `F = Σ custom_paise`, and weights in basis points (`FULL = 10000`, `STUDENT = studentWeightBp ∈ [3000..7000]`, `CUSTOM = 0`), compute `pool = T - F` and `W = Σ weight_bp` across weighted (`FULL` + `STUDENT`) attendees. Each weighted attendee's exact numerator is `num_i = pool * weight_bp_i`, floored base share is `floor(num_i / W)`, and exact integer remainder is `rem_i = num_i % W` (zero floating-point division or remainder drift).
  - **Rule 2 (Deterministic Largest-Remainder Rounding + Fallback):** Leftover paise `leftover = pool - Σ floor_i` are distributed `+1` paisa at a time to `FULL`-tier attendees sorted by `rem_i` descending, tie-broken by `playerId` ascending (lexicographic). If there are **0 `FULL`-tier attendees** (only `STUDENT` + optional `CUSTOM`), leftover paise fall back to `STUDENT`-tier attendees using the exact same deterministic ordering (`rem_i` desc, `playerId` asc). This guarantees `Σ share_paise === T` whenever at least one weighted attendee exists.
  - **Rule 3 (`CUSTOM` Overflow Rejection):** If `F > T` (fixed custom amounts exceed the session total), reject with `422 UNPROCESSABLE_ENTITY` (both in preview validation and publish).
  - **Rule 4 (All-`CUSTOM` Unrecovered Gap):** If all attendees are `CUSTOM` (`W === 0`) and `F < T`, the split engine succeeds with `unrecoveredPaise = T - F` and a warning (`"Unrecovered ₹X"`). `POST /publish` requires explicit confirmation (`allowUnrecoveredGap: true`) to publish with a gap; otherwise it rejects with `422 UNPROCESSABLE_ENTITY` (`details: { unrecoveredPaise }`).
  - **Rule 5 (Publish Guards, Organizer Self-Share & Idempotency):** Publishing a draft requires `totalPaise > 0` and at least `1` attendee (`422 UNPROCESSABLE_ENTITY` otherwise). Inside one DB transaction (`FOR UPDATE` on the session row), `publishSession()` persists `weight_bp` and `share_paise` on every `session_shares` row, leaves `credit_applied_paise = 0` (hook point for `FEAT-05`), marks the organizer's own share `SETTLED` (`settled_at = now()`), generates a unique 10-char `public_slug` (retrying on Postgres `23505`), sets `published_at = now()`, and transitions session status to `SETTLED` (if every share is already `SETTLED`, e.g. organizer-only session) or `PUBLISHED`. Calling `POST /publish` on an already `PUBLISHED` or `SETTLED` session is **idempotent** and returns the existing `SessionDetailDto`.
  - **Scope Boundary:** Applying `players.credit_balance_paise` via `credit_transactions` belongs to **Slice `005` (`FEAT-05`)**. Public page `/s/[slug]` rendering and player claims belong to **Slice `003` (`FEAT-03`)** (in `FEAT-02`, the organizer sees and can copy the generated `/s/[slug]` URL right after publish).

---

## 2. Data Model & Schema Changes

*No new tables or SQL migrations are required for Slice `002`.* All columns used by the split engine and publishing flow already exist from `0000_init_feat01.sql`:

| Table | Existing Columns Used in `FEAT-02` | Notes |
|---|---|---|
| `sessions` | `status`, `student_weight_bp`, `total_paise`, `public_slug`, `published_at`, `settled_at`, `updated_at` | Transitions `DRAFT` → `PUBLISHED` (or `SETTLED` if all shares are already settled); sets unique 10-char `public_slug` |
| `session_shares` | `tier`, `weight_bp`, `custom_paise`, `share_paise`, `credit_applied_paise`, `paid_paise`, `status`, `settled_at`, `updated_at` | Persists exact integer `share_paise` and `weight_bp`; organizer self-share marked `SETTLED`; `credit_applied_paise` remains `0` until `FEAT-05` |

---

## 3. API Contract Specifications

All endpoints return `{ data }` on success or `{ error: { code, message, details? } }` on failure.

### `POST /api/v1/sessions/:sessionId/preview-split`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership via session)
- **Request Body (optional dry-run overrides — empty `{}` previews the persisted draft):**
```json
{
  "studentWeightBp": 5000,
  "totalPaise": 218000,
  "attendees": [
    { "playerId": "uuid-1", "tier": "FULL", "customPaise": null },
    { "playerId": "uuid-2", "tier": "STUDENT", "customPaise": null }
  ]
}
```
- **Success (`200 OK` — no DB writes):**
```json
{
  "data": {
    "totalPaise": 218000,
    "customTotalPaise": 0,
    "weightedPoolPaise": 218000,
    "allocatedTotalPaise": 218000,
    "unrecoveredPaise": 0,
    "studentWeightBp": 5000,
    "remainderRecipientTier": "FULL",
    "canPublish": true,
    "warnings": [],
    "shares": [
      {
        "playerId": "uuid-1",
        "playerName": "Nikhil",
        "isOrganizer": true,
        "tier": "FULL",
        "weightBp": 10000,
        "customPaise": null,
        "sharePaise": 21800,
        "resultingStatus": "SETTLED"
      }
    ]
  }
}
```
- **Errors:**
  - `400 Bad Request` (`VALIDATION_ERROR`): Invalid UUID or override payload.
  - `401 Unauthorized` (`UNAUTHORIZED`): Missing/expired organizer session.
  - `404 Not Found` (`NOT_FOUND`): Session not found or belongs to another organizer.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): `totalPaise <= 0`, `attendees.length === 0`, or `Σ customPaise > totalPaise`.

### `POST /api/v1/sessions/:sessionId/publish`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership via session)
- **Request Body (optional):**
```json
{
  "allowUnrecoveredGap": false
}
```
- **Success (`200 OK` — idempotent if already `PUBLISHED` or `SETTLED`):**
  - Returns the full `SessionDetailDto` (same contract as `GET /api/v1/sessions/:sessionId`) with `status: "PUBLISHED" | "SETTLED"`, non-null `publicSlug`, and finalized `shares[].sharePaise` + `shares[].status`.
- **Errors:**
  - `400 Bad Request` (`VALIDATION_ERROR`): Invalid UUID or JSON body.
  - `401 Unauthorized` (`UNAUTHORIZED`): Missing/expired organizer session.
  - `404 Not Found` (`NOT_FOUND`): Session not found or belongs to another organizer.
  - `422 Unprocessable Entity` (`UNPROCESSABLE_ENTITY`): Draft has `totalPaise === 0`, `0` attendees, `Σ customPaise > totalPaise`, or `unrecoveredPaise > 0` without `allowUnrecoveredGap: true`.

---

## 4. UI Surfaces & Interaction States

| Component / Screen | Route Path | State / Hook | Loading State | Empty State | Error State |
|---|---|---|---|---|---|
| `SplitPreviewCard` | Embedded in `/sessions/[sessionId]` | Live pure `calculateWeightedSplit()` + `usePreviewSplitMutation()` + `usePublishSessionMutation()` | Spinner on **"Verify & Publish"** button while saving draft, verifying server preview, and publishing | Helpful prompt when total is ₹0 or 0 attendees are selected ("Add expenses and attendees to preview shares") | Inline `CUSTOM > Total` error alert, amber **"Unrecovered ₹X"** warning banner with confirmation checkbox, and API error banner |
| `PublishedSessionBanner` | Embedded in `/sessions/[sessionId]` (when `status !== 'DRAFT'`) | `SessionDetailDto` (`publicSlug`, `status`, `shares`) | — | — | Clipboard copy fallback showing selectable `/s/[slug]` URL |
| `SessionBuilderPage` | `/sessions/[sessionId]` | `useSessionDetailQuery()`, `useUpdateSessionMutation()`, `usePreviewSplitMutation()`, `usePublishSessionMutation()` | Shimmer skeleton form | Empty line items / attendees CTAs | Inline validation + save/publish error banner |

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
| `TASK-01` | Pure Domain | Weighted Split Engine (`split.ts`) & Share Status Helper (`share-status.ts`) | `COMPLETED` |
| `TASK-02` | Domain Tests | Deterministic Unit Tests & 10k-Run `fast-check` Property Tests | `COMPLETED` |
| `TASK-03` | Contracts | Split Preview & Publish Zod v4 Contracts (`src/contracts/split.ts`) | `COMPLETED` |
| `TASK-04` | Domain Service | Class-Based `SessionSplitService` (`previewSplit`, `publishSession`) & Contract Tests | `COMPLETED` |
| `TASK-05` | API Routes | `preview-split` & `publish` Route Handlers | `COMPLETED` |
| `TASK-06` | Client Hooks | React Query Mutations for Split Preview & Session Publish | `COMPLETED` |
| `TASK-07` | UI Components | Live Split Preview Card & Published Share Banner Components | `COMPLETED` |
| `TASK-08` | UI Integration & Smoke | Wire Split Preview & Publish Flow into `/sessions/[sessionId]` + Full Build Verification | `COMPLETED` |

---

### `TASK-01` [Pure Domain]: Weighted Split Engine (`split.ts`) & Share Status Helper (`share-status.ts`)
- **Target Files (2):**
  1. `src/domain/split.ts`
  2. `src/domain/share-status.ts`
- **Description:** Implement framework-free pure TypeScript split math in `src/domain/split.ts`: `FULL_WEIGHT_BP = 10_000`, `CUSTOM_WEIGHT_BP = 0`, typed `SplitError` (`EMPTY_ATTENDEES`, `NON_POSITIVE_TOTAL`, `INVALID_STUDENT_WEIGHT`, `INVALID_CUSTOM_AMOUNT`, `CUSTOM_EXCEEDS_TOTAL`, `DUPLICATE_PLAYER`), and `calculateWeightedSplit()` using exact integer division + integer remainder (`(pool * weightBp) % totalWeightBp`) with deterministic largest-remainder distribution (`FULL`-tier first, falling back to `STUDENT`-tier when 0 `FULL` attendees, tie-broken by `playerId` ascending) and `unrecoveredPaise` detection for all-`CUSTOM` gaps. Add `deriveShareStatus()` in `src/domain/share-status.ts` implementing Architecture §3.2 invariant 4 (organizer self-share → `SETTLED`, `paid + credit >= share` → `SETTLED`, pending claim → `PENDING_VERIFICATION`, `paid + credit > 0` → `PARTIAL`, else `UNPAID`).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-02` [Domain Tests]: Deterministic Unit Tests & 10k-Run `fast-check` Property Tests
- **Target Files (2):**
  1. `tests/unit/split.test.ts`
  2. `tests/unit/share-status.test.ts`
- **Description:** Install `fast-check` as a devDependency (`pnpm add -D fast-check`). Write deterministic unit tests in `tests/unit/split.test.ts` covering the PRD canonical case (8 FULL + 4 STUDENT on ₹2,180 @ 50% = ₹218 / ₹109), odd paise remainders going to FULL first and falling back to STUDENT when 0 FULL exist, deterministic `playerId` tie-breaking, all-CUSTOM exact & unrecovered-gap cases, `CUSTOM > T` rejection, duplicate player rejection, and a **10,000-run `fast-check` property test** proving exact paise conservation (`Σ sharePaise + unrecoveredPaise === totalPaise`), non-negativity, and input-order invariance. Write unit tests in `tests/unit/share-status.test.ts` covering all status derivation branches.
- **Verification Command:** `pnpm test tests/unit/split.test.ts tests/unit/share-status.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-03` [Contracts]: Split Preview & Publish Zod v4 Contracts (`src/contracts/split.ts`)
- **Target Files (1):**
  1. `src/contracts/split.ts`
- **Description:** Define Zod v4 schemas and DTO types for `FEAT-02`: `PreviewSplitInputSchema` (optional `studentWeightBp`, optional `totalPaise`, optional `attendees[]`), `SplitPreviewShareDtoSchema`, `SplitPreviewWarningSchema`, `SplitPreviewDtoSchema`, and `PublishSessionInputSchema` (`allowUnrecoveredGap` boolean defaulting to `false`). Follow Zod v4 top-level validator rules (`z.uuid()`, etc.).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-04` [Domain Service]: Class-Based `SessionSplitService` (`previewSplit`, `publishSession`) & Contract Tests
- **Target Files (2):**
  1. `src/server/services/session-split.service.ts`
  2. `tests/unit/split-contracts.test.ts`
- **Description:** Implement class-based `SessionSplitService` (with lazy `this.db` getter, constructor injection for tests, JSDoc comments, and `sessionSplitService` singleton) providing: (1) `previewSplit(userId, sessionId, input)` performing a read-only tenant-checked dry-run split using persisted draft items/shares (with optional request overrides) and returning `SplitPreviewDto`; (2) `publishSession(userId, sessionId, input)` executing inside a single `this.db.transaction()` with `FOR UPDATE` row locking on `sessions`, idempotent return when already `PUBLISHED`/`SETTLED`, draft guards (`totalPaise > 0`, `≥ 1` attendee, `allowUnrecoveredGap` gate), transactional persistence of `session_shares.share_paise`/`weight_bp`/`status`/`settled_at`, unique 10-char `publicSlug` generation via `generatePublicSlug()` with `23505` retry, and auto-`SETTLED` when every share is already `SETTLED`. Add unit tests in `tests/unit/split-contracts.test.ts` covering Zod contract parsing and `SplitError` mapping.
- **Verification Command:** `pnpm test tests/unit/split-contracts.test.ts && pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-05` [API Routes]: `preview-split` & `publish` Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/sessions/[sessionId]/preview-split/route.ts`
  2. `src/app/api/v1/sessions/[sessionId]/publish/route.ts`
- **Description:** Wire thin Next.js App Router Route Handlers for `POST /api/v1/sessions/:sessionId/preview-split` and `POST /api/v1/sessions/:sessionId/publish` using `requireOrganizer()`, Zod v4 `z.uuid()` route-param validation, optional JSON body parsing (gracefully treating empty body as `{}`), `sessionSplitService`, `okJson()`, and `handleRouteError()`. Do not export `dynamic` or `runtime` (Next.js 16 `cacheComponents` compatibility).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-06` [Client Hooks]: React Query Mutations for Split Preview & Session Publish
- **Target Files (1):**
  1. `src/lib/queries/sessions.ts`
- **Description:** Add `usePreviewSplitMutation(sessionId)` (`POST /api/v1/sessions/:sessionId/preview-split` validated with `SplitPreviewDtoSchema`) and `usePublishSessionMutation(sessionId)` (`POST /api/v1/sessions/:sessionId/publish` validated with `SessionDetailDtoSchema`, updating `sessionQueryKeys.detail(sessionId)` and invalidating both detail and `sessionQueryKeys.byGroup(published.groupId)` caches) to `src/lib/queries/sessions.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-07` [UI Components]: Live Split Preview Card & Published Share Banner Components
- **Target Files (2):**
  1. `src/components/organizer/split-preview-card.tsx`
  2. `src/components/organizer/published-session-banner.tsx`
- **Description:** Build `SplitPreviewCard` rendering a live instant breakdown powered by pure `calculateWeightedSplit()` (per-player name, tier pill, `Self · Settled` badge, exact ₹ share, `"Shares sum = ₹X"` conservation check badge, empty prompt when ₹0 or 0 attendees, inline `CUSTOM > Total` error state, amber `"Unrecovered ₹X"` warning with explicit confirmation checkbox, and **"Preview & Publish"** CTA). Build `PublishedSessionBanner` displaying the published/settled badge, finalized share breakdown with `formatInr()`, and a shareable `/s/[slug]` link card with one-tap **Copy Link** button and copied feedback.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-08` [UI Integration & Smoke]: Wire Split Preview & Publish Flow into `/sessions/[sessionId]` + Full Build Verification
- **Target Files (1):**
  1. `src/app/(organizer)/sessions/[sessionId]/page.tsx`
- **Description:** Integrate `<SplitPreviewCard>` (for `DRAFT` sessions) and `<PublishedSessionBanner>` (for `PUBLISHED` / `SETTLED` sessions) into `/sessions/[sessionId]`. When the organizer clicks **"Verify & Publish"**, automatically save any pending draft changes (`PATCH`), verify with server `POST /preview-split`, and call `POST /publish` (passing `allowUnrecoveredGap` when confirmed), transitioning cleanly to the published view with copyable `/s/[slug]` link. Run full workspace verification (`typecheck`, `lint`, `test`, `build`).
- **Verification Command:** `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **Status:** `COMPLETED`

---

## 6. Where We Ended & Continuity Notes

- **Final Status:** `Completed` (`2026-12-01`) — All 8/8 microtasks verified (`pnpm typecheck`, `pnpm lint`, `62/62` unit + 10,000-run property tests, and `pnpm build` passing).
- **Files Modified / Created:**
  - `src/domain/split.ts` — Pure integer-paise weighted split engine (`BigInt` numerators, deterministic largest-remainder rounding, `FULL` → `STUDENT` fallback, `CUSTOM > total` rejection, `UNRECOVERED_GAP` warning)
  - `src/domain/share-status.ts` — Canonical share status and net-due derivation helpers
  - `tests/unit/split.test.ts` — Deterministic unit tests + 10,000-run `fast-check` property test proving exact paise conservation and input-order invariance
  - `tests/unit/share-status.test.ts` — Unit tests for `deriveShareStatus()` and `computeNetDuePaise()`
  - `src/contracts/split.ts` — Zod v4 schemas and DTOs for split preview & session publish
  - `src/server/services/session-split.service.ts` — Class-based `SessionSplitService` (`previewSplit`, transactional `FOR UPDATE` idempotent `publishSession` with `23505` savepoint slug retry)
  - `tests/unit/split-contracts.test.ts` — Contract & error-mapping unit tests
  - `src/app/api/v1/sessions/[sessionId]/preview-split/route.ts` — `POST /api/v1/sessions/:sessionId/preview-split` Route Handler
  - `src/app/api/v1/sessions/[sessionId]/publish/route.ts` — `POST /api/v1/sessions/:sessionId/publish` Route Handler
  - `src/lib/queries/sessions.ts` — `usePreviewSplitMutation` and `usePublishSessionMutation` hooks
  - `src/components/organizer/split-preview-card.tsx` — Live instant split preview card with unrecovered-gap confirmation
  - `src/components/organizer/published-session-banner.tsx` — Published/settled banner with copyable `/s/[slug]` link and finalized share breakdown
  - `src/app/(organizer)/sessions/[sessionId]/page.tsx` — Integrated live preview + sequential save/preview/publish flow + published view
- **Known Limitations / Deferred to Future Slices:**
  - Applying existing `players.credit_balance_paise` at publish time via `credit_transactions` is deferred to Slice `005` (`FEAT-05`).
  - Public session page `/s/[slug]` rendering, UPI deep link + QR code, and anonymous "I've Paid" claims are deferred to Slice `003` (`FEAT-03`).
- **Recommended Next Slice:** `003-public-session-upi-claims.md` (`FEAT-03`)
