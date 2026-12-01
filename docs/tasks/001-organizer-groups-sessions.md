# Slice `001`: Organizer Account, Group Roster & Itemized Session Builder (`FEAT-01`)

- **Feature ID:** `FEAT-01`
- **Phase / Priority:** `Phase 1: MVP Core / P0`
- **Status:** `Completed` *(`implement` sets `In Progress` when TASK-01 starts and `Completed` when all microtasks are `COMPLETED`)*
- **Derived From:** [`docs/PRD.md`](../PRD.md), [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md)
- **Started:** `2026-11-29`
- **Completed:** `2026-12-01`

---

## 1. Slice Boundary & Requirements Context

- **Goal:** Enable any organizer to sign in (Better-Auth email magic link + optional Google OAuth), complete mandatory UPI VPA onboarding, create groups with reusable player rosters, and build draft turf sessions with itemized expenses (`TURF`, `WATER`, `BALL`, `OTHER`) and attendees.
- **Actor / Client Surface:** Organizer on mobile-first Next.js App Router web app (`/login`, `/onboarding`, `/groups`, `/groups/[groupId]`, `/sessions/[sessionId]`).
- **Prerequisites & Dependencies:** Scaffolded Next.js 16 + Drizzle (`pg`) + Zod + Tailwind v4 + shadcn/ui + Biome + Vitest workspace (`docs/INITIALIZATION.md`).
- **Permissions & RBAC:**
  - `/login` and `/api/auth/[...all]` are public.
  - All `/api/v1/*` organizer endpoints and `/(organizer)/*` routes require an authenticated Better-Auth session (`requireOrganizer()`).
  - Every group, player, and session query enforces tenant isolation via `groups.owner_user_id = session.user.id`. Cross-organizer access returns `404 NOT_FOUND` (never leaks existence).
- **Critical Business Rules & Edge Cases:**
  - **Rule 1 (Mandatory UPI Onboarding):** After first sign-in, if `user.upi_vpa` is null, `/(organizer)` layout redirects the organizer to `/onboarding` until a valid UPI VPA (`^[\w.\-]{2,256}@[a-zA-Z]{2,64}$`) and payee name are saved.
  - **Rule 2 (Dev Magic Link & Optional Google OAuth):** If `RESEND_API_KEY` is empty in non-production, Better-Auth logs the magic-link URL to the server console. Google OAuth is enabled only when `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are set.
  - **Rule 3 (Organizer Self-Player):** Creating a group atomically inserts an `is_organizer = true` player row for the organizer inside the same DB transaction. When the organizer is selected as a session attendee, their `session_shares` row is marked `SETTLED`.
  - **Rule 4 (Optional Normalized Phone):** Player phone is optional for quick on-field entry. When provided, strip spaces/`+91`/`0` prefix and validate as a 10-digit Indian mobile (`^[6-9]\d{9}$`), enforced unique per active player in the same group (`409 PLAYER_PHONE_EXISTS`).
  - **Rule 5 (Incremental Draft Sessions):** A draft session (`status = 'DRAFT'`) may be created and saved with 0 expense items and 0 attendees and edited incrementally. `sessions.total_paise` is always recomputed server-side as `Σ(unit_cost_paise × quantity)` in integer paise.
  - **Rule 6 (Soft Delete Only):** Archiving a player sets `archived_at = now()` instead of hard-deleting, preserving future ledger integrity.
  - **Scope Boundary:** Weighted share calculation (`preview-split`) and publishing (`POST /publish`) belong to **Slice `002` (`FEAT-02`)**; this slice stores raw draft `expense_items` and attendee `session_shares` rows (with `share_paise = 0` while in `DRAFT`).

---

## 2. Data Model & Schema Changes

| Table / Store | Column / Field | Type & Constraints | Indexes & Relations | Cascade / Audit |
|---|---|---|---|---|
| `user` (Better-Auth) | `id`, `email`, `name`, `email_verified`, `image`, `upi_vpa`, `upi_payee_name` | `text` PK; `email` NOT NULL; `upi_vpa` nullable regex-checked | `UNIQUE(email)` | `created_at`, `updated_at` |
| `session`, `account`, `verification` | Better-Auth standard Drizzle adapter columns | `text` PK, `user_id` FK | Standard Better-Auth indexes | `user_id → user.id (CASCADE)` |
| `groups` | `id` (uuid PK), `owner_user_id` (text FK), `name` (text), `public_slug` (text), `default_student_weight_bp` (int, default `5000`, `3000..7000`) | NOT NULL | `INDEX(owner_user_id)`, `UNIQUE(public_slug)` | `owner_user_id → user.id (CASCADE)`; `created_at`, `updated_at`, `archived_at` |
| `players` | `id` (uuid PK), `group_id` (uuid FK), `name`, `phone` (nullable 10-digit), `default_tier` (`FULL`/`STUDENT`/`CUSTOM`), `default_custom_paise` (nullable int > 0 when CUSTOM), `is_organizer` (bool), `is_guest` (bool, default false), `brought_by_player_id` (nullable uuid FK), `credit_balance_paise` (int >= 0, default 0) | CHECK constraints on tier & non-negative credit | `INDEX(group_id, is_guest, name)`, `UNIQUE(group_id) WHERE is_organizer`, `UNIQUE(group_id, phone) WHERE phone IS NOT NULL AND archived_at IS NULL` | `group_id → groups.id (CASCADE)`, `brought_by_player_id → players.id (SET NULL)`; `created_at`, `updated_at`, `archived_at` |
| `sessions` | `id` (uuid PK), `group_id` (uuid FK), `title`, `session_date` (`date`), `start_time` (`time`), `duration_min` (int `30..480`), `student_weight_bp` (int `3000..7000`), `status` (`DRAFT`/`PUBLISHED`/`SETTLED`), `public_slug` (nullable until published), `total_paise` (int >= 0) | CHECK constraints | `INDEX(group_id, session_date DESC)`, `UNIQUE(public_slug)` | `group_id → groups.id (CASCADE)`; `created_at`, `updated_at`, `published_at`, `settled_at` |
| `expense_items` | `id` (uuid PK), `session_id` (uuid FK), `category` (`TURF`/`WATER`/`BALL`/`OTHER`), `label` (text), `unit_cost_paise` (int > 0), `quantity` (int `1..999`) | CHECK constraints | `INDEX(session_id)` | `session_id → sessions.id (CASCADE)`; `created_at`, `updated_at` |
| `session_shares` | `id` (uuid PK), `session_id` (uuid FK), `player_id` (uuid FK), `tier` (`FULL`/`STUDENT`/`CUSTOM`), `weight_bp` (int `0..10000`), `custom_paise` (nullable int), `share_paise` (int >= 0, default 0), `credit_applied_paise` (int >= 0, default 0), `paid_paise` (int >= 0, default 0), `status` (`UNPAID`/`PARTIAL`/`PENDING_VERIFICATION`/`SETTLED`) | CHECK constraints | `UNIQUE(session_id, player_id)`, `INDEX(player_id, status, created_at)` | `session_id → sessions.id (CASCADE)` while draft, `player_id → players.id (RESTRICT)`; `created_at`, `updated_at`, `settled_at` |

---

## 3. API Contract Specifications

All endpoints return `{ data }` on success or `{ error: { code, message, details? } }` on failure.

### `PATCH /api/v1/me`
- **Authentication:** Cookie (Better-Auth `requireOrganizer()`)
- **Request Body:** `{ "name": "Nikhil", "upiVpa": "nikhil@okaxis", "upiPayeeName": "Nikhil S" }`
- **Success (`200 OK`):** `{ "data": { "id": "...", "email": "...", "name": "Nikhil", "upiVpa": "nikhil@okaxis", "upiPayeeName": "Nikhil S" } }`
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`

### `GET /api/v1/groups` & `POST /api/v1/groups`
- **Authentication:** Cookie (`requireOrganizer()`)
- **POST Body:** `{ "name": "Sunday Turf Squad", "defaultStudentWeightBp": 5000 }`
- **POST Success (`201 Created`):** `{ "data": { "id": "uuid", "name": "Sunday Turf Squad", "publicSlug": "a1b2c3d4e5", "defaultStudentWeightBp": 5000, "playerCount": 1 } }`
- **Errors:** `400 VALIDATION_ERROR`, `401 UNAUTHORIZED`

### `GET /api/v1/groups/:groupId/players` & `POST /api/v1/groups/:groupId/players`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership)
- **POST Body:** `{ "name": "Aman", "phone": "9876543210", "defaultTier": "STUDENT", "defaultCustomPaise": null }`
- **POST Success (`201 Created`):** `{ "data": { "id": "uuid", "name": "Aman", "phone": "9876543210", "defaultTier": "STUDENT", "isOrganizer": false, "creditBalancePaise": 0 } }`
- **Errors:** `400 VALIDATION_ERROR`, `404 NOT_FOUND`, `409 PLAYER_PHONE_EXISTS`

### `PATCH /api/v1/players/:playerId` & `DELETE /api/v1/players/:playerId`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership via player)
- **PATCH Body:** Partial `{ name, phone, defaultTier, defaultCustomPaise }`
- **DELETE Behavior:** Soft-archives player (`archived_at = now()`). Rejects archiving the organizer's own row (`422 CANNOT_ARCHIVE_ORGANIZER`).

### `GET /api/v1/groups/:groupId/sessions` & `POST /api/v1/groups/:groupId/sessions`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership)
- **POST Body:** `{ "title": "Sunday Morning Turf", "sessionDate": "2026-12-06", "startTime": "07:00", "durationMin": 120, "studentWeightBp": 5000, "expenseItems": [...], "attendees": [...] }` *(items and attendees default to `[]`)*
- **POST Success (`201 Created`):** Full session object with `totalPaise`, `expenseItems[]`, and `shares[]`.

### `GET /api/v1/sessions/:sessionId` & `PATCH /api/v1/sessions/:sessionId`
- **Authentication:** Cookie (`requireOrganizer()` + group ownership via session)
- **PATCH Body:** Partial metadata + optional full replacement arrays `expenseItems[]` and `attendees[]` (`{ playerId, tier, customPaise? }`). Recomputes `totalPaise` server-side inside a transaction.

---

## 4. UI Surfaces & Interaction States

| Component / Screen | Route Path | State / Hook | Loading State | Empty State | Error State |
|---|---|---|---|---|---|
| `LoginPage` | `/login` | `authClient.signIn` | Button spinner + disabled email input | — | Inline email validation + error banner |
| `OnboardingPage` | `/onboarding` | `useUpdateMeMutation()` | Submit spinner + disabled inputs | — | Inline VPA format error + banner |
| `GroupsPage` | `/groups` | `useGroupsQuery()`, `useCreateGroupMutation()` | Shimmer skeleton cards (3) | Empty card + **"Create your first group"** CTA | Error banner with **Retry** button |
| `GroupDetailPage` | `/groups/[groupId]` | `usePlayersQuery()`, `useSessionsQuery()` | Shimmer skeleton rows | Empty roster card (**"Add your first player"**) & empty sessions card (**"New Session"**) | Inline form errors + toast/banner with Retry |
| `SessionBuilderPage` | `/sessions/[sessionId]` | `useSessionQuery()`, `useUpdateSessionMutation()` | Shimmer skeleton form | Empty line-items CTA (**"Add Turf Slot"**) & empty attendees prompt | Inline field errors + save-error banner with Retry |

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
| `TASK-01` | Data Layer | Better-Auth Drizzle Schema (`user`, `session`, `account`, `verification`) | `COMPLETED` |
| `TASK-02` | Data Layer | `groups` & `players` Drizzle Schema | `COMPLETED` |
| `TASK-03` | Data Layer | `sessions`, `expense_items` & `session_shares` Drizzle Schema | `COMPLETED` |
| `TASK-04` | Data Layer | Generate & Apply Initial Drizzle SQL Migration | `COMPLETED` |
| `TASK-05` | Auth & Security | Better-Auth Config, Dev Magic Link & `requireOrganizer()` Guard | `COMPLETED` |
| `TASK-06` | Contracts | Organizer Profile & Group Zod Contracts | `COMPLETED` |
| `TASK-07` | Contracts | Player Roster Zod Contracts & Phone Normalizer | `COMPLETED` |
| `TASK-08` | Contracts | Session, Expense Item & Attendee Zod Contracts | `COMPLETED` |
| `TASK-09` | Service | Organizer Profile & Group Service + Unit Tests | `COMPLETED` |
| `TASK-10` | Service | Player Roster Service + Unit Tests | `COMPLETED` |
| `TASK-11` | Service | Draft Session & Itemized Expense Service + Unit Tests | `COMPLETED` |
| `TASK-12` | API Infra | Typed HTTP Error-to-Response Mapper | `COMPLETED` |
| `TASK-13` | API Routes | `/api/v1/me` & `/api/v1/groups` Route Handlers | `COMPLETED` |
| `TASK-14` | API Routes | Group Players & Player Mutation Route Handlers | `COMPLETED` |
| `TASK-15` | API Routes | Group Sessions & Session Detail Route Handlers | `COMPLETED` |
| `TASK-16` | Client State | Better-Auth Client, API Fetcher & Query Provider | `COMPLETED` |
| `TASK-17` | Client Hooks | React Query Hooks for Profile, Groups & Players | `COMPLETED` |
| `TASK-18` | Client Hooks | React Query Hooks for Sessions & Expense Builder | `COMPLETED` |
| `TASK-19` | UI Routes | Root Query Provider Mount & `/login` Page | `COMPLETED` |
| `TASK-20` | UI Routes | Auth-Guarded Organizer Shell & `/onboarding` UPI VPA Page | `COMPLETED` |
| `TASK-21` | UI Components | Groups Dashboard (`/groups`) & Create Group Form | `COMPLETED` |
| `TASK-22` | UI Components | Group Detail (`/groups/[groupId]`) & Player Roster Manager | `COMPLETED` |
| `TASK-23` | UI & Smoke | Itemized Session Builder (`/sessions/[sessionId]`) & Full Build Verification | `COMPLETED` |

---

### `TASK-01` [Data Layer]: Better-Auth Drizzle Schema (`user`, `session`, `account`, `verification`)
- **Target Files (2):**
  1. `src/server/db/schema/auth.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Define Better-Auth's `user` (extended with nullable `upiVpa` and `upiPayeeName`), `session`, `account`, and `verification` tables in PostgreSQL via Drizzle `pgTable`, and export them from `schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-02` [Data Layer]: `groups` & `players` Drizzle Schema
- **Target Files (2):**
  1. `src/server/db/schema/groups.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Define `playerTierEnum` (`FULL`, `STUDENT`, `CUSTOM`), `groups` table (`defaultStudentWeightBp` check `3000..7000`, unique `publicSlug`), and `players` table (partial unique indexes for one organizer per group and unique active phone per group, `creditBalancePaise >= 0`, self-referencing `broughtByPlayerId`), and re-export from `schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-03` [Data Layer]: `sessions`, `expense_items` & `session_shares` Drizzle Schema
- **Target Files (2):**
  1. `src/server/db/schema/sessions.ts`
  2. `src/server/db/schema/index.ts`
- **Description:** Define enums (`sessionStatusEnum`, `expenseCategoryEnum`, `shareStatusEnum`) and tables `sessions`, `expense_items`, and `session_shares` with all CHECK constraints, indexes, and foreign keys per Section 2, and re-export from `schema/index.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-04` [Data Layer]: Generate & Apply Initial Drizzle SQL Migration
- **Target Files (2):**
  1. `drizzle/0000_init_feat01.sql` *(generated via `pnpm db:generate`)*
  2. `drizzle/meta/_journal.json` *(generated via `pnpm db:generate`)*
- **Description:** Start local Postgres (`pnpm db:up`), run `pnpm db:generate` to create the initial SQL migration for `FEAT-01` tables, and apply it with `pnpm db:migrate` to confirm clean execution against PostgreSQL 16.
- **Verification Command:** `pnpm db:migrate && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-05` [Auth & Security]: Better-Auth Config, Dev Magic Link & `requireOrganizer()` Guard
- **Target Files (3):**
  1. `src/env.ts`
  2. `src/server/auth.ts`
  3. `src/app/api/auth/[...all]/route.ts`
- **Description:** Install `better-auth` and `resend`. Extend `src/env.ts` with `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, optional `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`, and optional `RESEND_API_KEY`. Configure Better-Auth with Drizzle adapter, magic-link plugin (sends via Resend when key is present; logs link to console in dev when empty), conditional Google provider, and export `requireOrganizer()` helper. Mount `/api/auth/[...all]`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-06` [Contracts]: Organizer Profile & Group Zod Contracts
- **Target Files (2):**
  1. `src/contracts/me.ts`
  2. `src/contracts/groups.ts`
- **Description:** Define Zod schemas and inferred DTO types for `UpdateMeInput` (UPI VPA regex validation, payee name, display name) and `CreateGroupInput` / `GroupSummaryDto` (`defaultStudentWeightBp` 3000–7000, default 5000).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-07` [Contracts]: Player Roster Zod Contracts & Phone Normalizer
- **Target Files (1):**
  1. `src/contracts/players.ts`
- **Description:** Implement `normalizeIndianPhone()` (strips whitespace/`+91`/`0`, validates `^[6-9]\d{9}$`), plus `CreatePlayerInput`, `UpdatePlayerInput`, and `PlayerDto` schemas enforcing `defaultCustomPaise > 0` when `defaultTier === 'CUSTOM'`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-08` [Contracts]: Session, Expense Item & Attendee Zod Contracts
- **Target Files (1):**
  1. `src/contracts/sessions.ts`
- **Description:** Define `ExpenseItemInput`, `AttendeeInput`, `CreateSessionInput`, `UpdateSessionInput`, and `SessionDetailDto` Zod schemas using integer paise (`unitCostPaise > 0`, `quantity 1..999`, `durationMin 30..480`, `studentWeightBp 3000..7000`).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-09` [Service]: Organizer Profile & Group Service + Unit Tests
- **Target Files (2):**
  1. `src/server/services/groups.service.ts`
  2. `tests/unit/groups-contracts.test.ts`
- **Description:** Implement `updateOrganizerProfile`, `listOrganizerGroups`, `getOwnedGroup`, and `createGroup` (transactional: creates group with unguessable `publicSlug` + inserts organizer's own `is_organizer = true` player row). Add unit tests validating UPI VPA & group schemas.
- **Verification Command:** `pnpm test tests/unit/groups-contracts.test.ts && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-10` [Service]: Player Roster Service + Unit Tests
- **Target Files (2):**
  1. `src/server/services/players.service.ts`
  2. `tests/unit/players-contracts.test.ts`
- **Description:** Implement `listGroupPlayers`, `createPlayer` (normalizes phone, maps Postgres unique violation to `409 PLAYER_PHONE_EXISTS`), `updatePlayer`, and `archivePlayer` (soft delete; blocks archiving organizer row with `422 CANNOT_ARCHIVE_ORGANIZER`), all enforcing tenant ownership. Add unit tests for phone normalization and custom-tier validation.
- **Verification Command:** `pnpm test tests/unit/players-contracts.test.ts && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-11` [Service]: Draft Session & Itemized Expense Service + Unit Tests
- **Target Files (2):**
  1. `src/server/services/sessions.service.ts`
  2. `tests/unit/sessions-contracts.test.ts`
- **Description:** Implement `listGroupSessions`, `createDraftSession`, `getSessionDetail`, and `updateDraftSession` (transactional replacement of `expense_items` and attendee `session_shares`, server-side integer-paise `total_paise` computation, default tier carry-over with per-session override, organizer self-share marked `SETTLED`). Add unit tests for expense line-item total calculations and schema edge cases.
- **Verification Command:** `pnpm test tests/unit/sessions-contracts.test.ts && pnpm typecheck`
- **Status:** `COMPLETED`

### `TASK-12` [API Infra]: Typed HTTP Error-to-Response Mapper
- **Target Files (1):**
  1. `src/server/http.ts`
- **Description:** Create `okJson(data, status)` and `handleRouteError(error)` helpers that map `DomainError`, `ZodError`, and unexpected errors into the standard `{ data } | { error: { code, message, details } }` envelope with proper HTTP status codes.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-13` [API Routes]: `/api/v1/me` & `/api/v1/groups` Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/me/route.ts`
  2. `src/app/api/v1/groups/route.ts`
- **Description:** Wire thin Route Handlers for `PATCH /api/v1/me` and `GET`/`POST /api/v1/groups` using `requireOrganizer()`, Zod validation, `groups.service.ts`, and `handleRouteError()`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-14` [API Routes]: Group Players & Player Mutation Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/groups/[groupId]/players/route.ts`
  2. `src/app/api/v1/players/[playerId]/route.ts`
- **Description:** Wire thin Route Handlers for `GET`/`POST /api/v1/groups/:groupId/players` and `PATCH`/`DELETE /api/v1/players/:playerId` using `requireOrganizer()`, Zod validation, and `players.service.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-15` [API Routes]: Group Sessions & Session Detail Route Handlers
- **Target Files (2):**
  1. `src/app/api/v1/groups/[groupId]/sessions/route.ts`
  2. `src/app/api/v1/sessions/[sessionId]/route.ts`
- **Description:** Wire thin Route Handlers for `GET`/`POST /api/v1/groups/:groupId/sessions` and `GET`/`PATCH /api/v1/sessions/:sessionId` using `requireOrganizer()`, Zod validation, and `sessions.service.ts`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-16` [Client State]: Better-Auth Client, API Fetcher & Query Provider
- **Target Files (3):**
  1. `src/lib/auth-client.ts`
  2. `src/lib/api-client.ts`
  3. `src/components/providers.tsx`
- **Description:** Install `@tanstack/react-query`. Create the Better-Auth React client (`magicLinkClient`), a typed `apiFetch<T>()` wrapper that unwraps `{ data }` or throws typed API errors, and a client `Providers` component wrapping `QueryClientProvider`.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-17` [Client Hooks]: React Query Hooks for Profile, Groups & Players
- **Target Files (2):**
  1. `src/lib/queries/groups.ts`
  2. `src/lib/queries/players.ts`
- **Description:** Implement typed TanStack Query hooks (`useUpdateMeMutation`, `useGroupsQuery`, `useCreateGroupMutation`, `usePlayersQuery`, `useCreatePlayerMutation`, `useUpdatePlayerMutation`, `useArchivePlayerMutation`) with consistent query-key invalidation.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-18` [Client Hooks]: React Query Hooks for Sessions & Expense Builder
- **Target Files (1):**
  1. `src/lib/queries/sessions.ts`
- **Description:** Implement `useGroupSessionsQuery`, `useCreateSessionMutation`, `useSessionDetailQuery`, and `useUpdateSessionMutation` with cache invalidation for both session list and detail keys.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-19` [UI Routes]: Root Query Provider Mount & `/login` Page
- **Target Files (2):**
  1. `src/app/layout.tsx`
  2. `src/app/(auth)/login/page.tsx`
- **Description:** Mount `Providers` in `src/app/layout.tsx` and update app metadata title/description. Build the mobile-first `/login` page with email magic-link form (sent confirmation state + inline error) and optional Google sign-in button.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-20` [UI Routes]: Auth-Guarded Organizer Shell & `/onboarding` UPI VPA Page
- **Target Files (3):**
  1. `src/app/(organizer)/layout.tsx`
  2. `src/app/(organizer)/onboarding/page.tsx`
  3. `src/components/organizer/onboarding-form.tsx`
- **Description:** Build the server-side auth-guarded `/(organizer)` layout (redirects unauthenticated users to `/login`; redirects users missing `upiVpa` to `/onboarding` unless already there) with a clean mobile top bar, plus the `/onboarding` UPI VPA + payee name form with inline validation errors.
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-21` [UI Components]: Groups Dashboard (`/groups`) & Create Group Form
- **Target Files (3):**
  1. `src/app/(organizer)/groups/page.tsx`
  2. `src/components/organizer/group-list.tsx`
  3. `src/components/organizer/create-group-form.tsx`
- **Description:** Build the organizer groups dashboard with shimmer skeleton cards while loading, empty-state card ("Create your first group" CTA), error banner with Retry, and inline-validated group creation form (group name + default student weight slider/select).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-22` [UI Components]: Group Detail (`/groups/[groupId]`) & Player Roster Manager
- **Target Files (3):**
  1. `src/app/(organizer)/groups/[groupId]/page.tsx`
  2. `src/components/organizer/player-roster.tsx`
  3. `src/components/organizer/player-form.tsx`
- **Description:** Build the group detail page showing recent sessions (with "New Session" CTA and empty state) and the player roster (shimmer skeletons, empty state, quick-add/edit player form with optional phone and default tier `FULL`/`STUDENT`/`CUSTOM`, archive action, inline field errors).
- **Verification Command:** `pnpm typecheck && pnpm lint`
- **Status:** `COMPLETED`

### `TASK-23` [UI & Smoke]: Itemized Session Builder (`/sessions/[sessionId]`) & Full Build Verification
- **Target Files (3):**
  1. `src/app/(organizer)/sessions/[sessionId]/page.tsx`
  2. `src/components/organizer/expense-builder.tsx`
  3. `src/components/organizer/attendee-picker.tsx`
- **Description:** Build the draft session builder page: session metadata header, dynamic itemized expense builder (`TURF`, `WATER`, `BALL`, `OTHER` with unit cost in ₹ → integer paise, quantity, and live ₹ total), attendee roster picker with quick-add new player and per-session tier override (showing `Self · Settled` badge for organizer), and save feedback. Run full workspace verification (`typecheck`, `lint`, `test`, `build`).
- **Verification Command:** `pnpm typecheck && pnpm lint && pnpm test && pnpm build`
- **Status:** `COMPLETED`

---

## 6. Where We Ended & Continuity Notes

- **Final Status:** `Completed` (`2026-12-01`) — All **23 / 23 microtasks** implemented, verified (`typecheck`, `lint`, `33/33` Vitest unit tests, production `next build`), and committed atomically on `feat/001-organizer-groups-sessions`.
- **Files Modified / Created:**
  - **Data Layer & Migration:** `src/server/db/schema/{user,session,account,verification,group,player,turf-session,expense-item,session-share,index}.ts`, `drizzle/0000_init_feat01.sql`
  - **Auth & Contracts:** `src/env.ts`, `src/server/auth.ts`, `src/app/api/auth/[...all]/route.ts`, `src/contracts/{me,groups,players,sessions}.ts`
  - **Services, HTTP & API Routes:** `src/constants/{errors,slug}.ts`, `src/utils/slug.ts`, `src/server/errors.ts`, `src/server/http.ts`, `src/server/services/{groups,players,sessions}.service.ts`, `src/app/api/v1/{me,groups,groups/[groupId]/players,players/[playerId],groups/[groupId]/sessions,sessions/[sessionId]}/route.ts`, `tests/unit/{groups,players,sessions}-contracts.test.ts`
  - **Client State & Hooks:** `src/lib/{auth-client,api-client}.ts`, `src/components/providers.tsx`, `src/lib/queries/{groups,players,sessions}.ts`
  - **Organizer UI Routes & Components:** `src/app/layout.tsx`, `src/app/(auth)/login/page.tsx`, `src/app/(organizer)/{layout,onboarding/page,groups/page,groups/[groupId]/page,sessions/[sessionId]/page}.tsx`, `src/components/organizer/{onboarding-form,group-list,create-group-form,player-roster,player-form,expense-builder,attendee-picker}.tsx`
- **Known Limitations / Deferred to Future Slices:**
  - Weighted split calculation (`preview-split`) and publishing (`POST /publish`) are deferred to Slice `002` (`FEAT-02`).
  - Public session link `/s/[slug]` and UPI deep links belong to Slice `003` (`FEAT-03`).
- **Recommended Next Slice:** `002-weighted-split-engine.md` (`FEAT-02`)
