# System Architecture: Turf Expense & Split Tracker

> **Status:** v1.0 · **Last Updated:** 2026-11-29 · **Owner:** Solo developer

## 1. Architecture Overview & 7-Layer Stack Matrix

- **Derived from PRD:** [`docs/PRD.md`](./PRD.md) (P0: FEAT-01 → FEAT-05 · P1: FEAT-06 → FEAT-09)
- **Target Scale Stage:** **Case 1: 1–10k Users (Baseline Production)**. Roughly 1k organizers, short evening and weekend traffic spikes, low write volume.
- **Architecture Pattern:** **Single Next.js full-stack modular monolith.** One deployable app serves the organizer PWA, the public session pages (`/s/[slug]`), and the versioned JSON API (`/api/v1`). Domain logic (split, allocation, money) is kept in framework-free TypeScript modules so it can be tested in isolation and moved into a separate API later if needed.
- **Key Decisions Log:**

| # | Decision | Choice | Rejected Alternatives & Why |
|---|---|---|---|
| A1 | Ecosystem | TypeScript, single Next.js app | Turborepo + separate API (more setup than one developer needs) · Python/Go (lose shared types) |
| A2 | Database | **Neon Postgres (free tier)** | **Notion as DB:** ~3 req/s API rate limit, no transactions (FIFO allocation must be atomic), no unique/check constraints, 300–1000 ms latency, and Better-Auth cannot store sessions in it · Turso/SQLite (weaker concurrency and row-locking) · Supabase (free projects pause after 7 days inactive) |
| A3 | Hosting | Vercel (Hobby → Pro when monetized) | Self-managed VPS (more maintenance work) |
| A4 | Organizer auth | Better-Auth (email magic link + Google) | Clerk (vendor lock-in) · SMS OTP (cost per SMS) |
| A5 | Live updates | Polling / refetch-on-focus | WebSockets/SSE (more than needed for ~20 viewers per session) |
| A6 | Money | Integer **paise** (`integer`), weights in **basis points** (`5000` = 0.5) | Floats/decimals in JS (rounding drift) |

### 1.1 Technology Stack Matrix (7 Layers)

| Layer | Decision / Technology | Rationale & Trade-Off |
|---|---|---|
| **1. Language & Runtime** | TypeScript 5.x (strict) on Node.js 22 LTS (Vercel Node runtime for DB routes) | End-to-end types from DB schema to UI. Node runtime (not Edge) because Neon transactions use a WebSocket `Pool`. |
| **2. Backend Framework** | Next.js 15 **Route Handlers** (`/api/v1/*`) calling a **service layer** (`src/server/services`). Server Components for reads. | One codebase and one deploy. REST handlers stay testable and documented. Server Actions are deliberately not used for money mutations, to keep explicit, idempotent contracts. |
| **3. Frontend Frameworks** | Next.js App Router: SSR for public `/s/[slug]` (fast first paint on 4G and WhatsApp link previews via OpenGraph), client components for the organizer dashboard. Installable **PWA** (manifest + minimal service worker). | Players never install anything. Organizers can add it to their home screen. |
| **4. Data Layer & Validation** | PostgreSQL 16 (Neon) + **Drizzle ORM** (`drizzle-orm/node-postgres` + `pg` Pool) + **drizzle-kit** migrations + **Zod** contracts shared by API and forms | SQL-like, zero-codegen, typed schema. Standard `pg` Pool works identically across local Docker, Testcontainers, and Neon's pooled TCP URL with full interactive transactions. |
| **5. Tooling & Compilers** | pnpm · Biome (lint + format) · Tailwind CSS v4 · Turbopack dev server | Fast, minimal config for a single-app repo (no Turborepo needed). |
| **6. Frontend State & UI** | TanStack Query (server state, polling, optimistic approve) · Zustand (small UI state only, e.g. session-builder draft) · shadcn/ui + Lucide · react-hook-form + Zod resolver · `qrcode` for UPI QR | Clear split between async cache and UI state. Accessible primitives that we own in the repo. |
| **7. Testing & Quality DX** | Vitest + **fast-check** property tests for split/allocation · Vitest integration with **Testcontainers Postgres** · Playwright E2E (mobile viewport) · Husky + lint-staged + Commitlint | Property tests prove "sum of shares == total" and "allocations == payment" for random inputs. Integration tests run against a real Postgres. |

---

## 2. High-Level System Architecture Diagram

```mermaid
flowchart TD
  subgraph Clients["Client Surfaces"]
    Org["Organizer PWA - Next.js client components"]
    Pub["Player Public Link /s/slug - SSR, no login"]
    UPI["Player UPI App - GPay / PhonePe / Paytm"]
    WA["WhatsApp - share link and reminders"]
  end

  subgraph Edge["Vercel Edge Network"]
    CDN["TLS, CDN, static assets"]
    FW["Vercel Firewall - rate limits on /api/v1/public and /api/auth"]
  end

  subgraph App["Next.js App - Vercel Node Functions"]
    RSC["Server Components and SSR pages"]
    API["Route Handlers /api/v1"]
    AUTH["Better-Auth handler /api/auth"]
    SVC["Service Layer - sessions, claims, ledger"]
    DOM["Pure Domain - split engine, FIFO allocator, money, UPI builder"]
    CRON["Vercel Cron - nightly integrity check"]
  end

  subgraph Data["Managed Data and Third Parties"]
    POOL["Neon Pooler - PgBouncer, transaction mode"]
    DB[("Neon Postgres 16")]
    RESEND["Resend - magic-link email"]
    SENTRY["Sentry - errors and traces"]
    BACKUP["Cloudflare R2 - nightly pg_dump"]
  end

  Org --> CDN --> FW
  Pub --> CDN
  FW --> RSC
  FW --> API
  FW --> AUTH
  Pub -. "upi://pay deep link" .-> UPI
  Org -. "wa.me share" .-> WA
  RSC --> SVC
  API --> SVC --> DOM
  SVC --> POOL --> DB
  AUTH --> POOL
  AUTH --> RESEND
  CRON --> SVC
  App -. "exceptions" .-> SENTRY
  DB -. "GitHub Actions nightly dump" .-> BACKUP
```

**Request flow notes**
- UPI payment happens entirely in the player's UPI app. **No money passes through our system** and no payment callback exists, which is why there is a claim → organizer-approval loop (PRD D4).
- The public page polls `GET /api/v1/public/sessions/:slug` every 15 s while visible (TanStack Query `refetchInterval` + refetch on focus). The organizer queue polls every 30 s.

---

## 3. Data Model & Schema Specifications

### 3.1 Entity Relationship Diagram (`erDiagram`)

```mermaid
erDiagram
  USERS ||--o{ GROUPS : owns
  GROUPS ||--o{ PLAYERS : has
  GROUPS ||--o{ SESSIONS : schedules
  SESSIONS ||--o{ EXPENSE_ITEMS : itemizes
  SESSIONS ||--o{ SESSION_SHARES : splits_into
  PLAYERS ||--o{ SESSION_SHARES : owes
  PLAYERS ||--o{ PAYMENTS : pays
  PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : allocated_as
  SESSION_SHARES ||--o{ PAYMENT_ALLOCATIONS : settled_by
  PLAYERS ||--o{ CREDIT_TRANSACTIONS : wallet
  PLAYERS ||--o{ PLAYERS : brought_by

  USERS {
    text id PK
    text email UK
    text name
    text upi_vpa
    text upi_payee_name
  }
  GROUPS {
    uuid id PK
    text owner_user_id FK
    text name
    text public_slug UK
    int default_student_weight_bp
  }
  PLAYERS {
    uuid id PK
    uuid group_id FK
    text name
    text phone
    text default_tier "FULL | STUDENT | CUSTOM"
    int default_custom_paise
    bool is_organizer
    bool is_guest
    uuid brought_by_player_id FK
    int credit_balance_paise
  }
  SESSIONS {
    uuid id PK
    uuid group_id FK
    text title
    date session_date
    time start_time
    int duration_min
    int student_weight_bp
    text status "DRAFT | PUBLISHED | SETTLED"
    text public_slug UK
    int total_paise
  }
  EXPENSE_ITEMS {
    uuid id PK
    uuid session_id FK
    text category "TURF | WATER | BALL | OTHER"
    text label
    int unit_cost_paise
    int quantity
  }
  SESSION_SHARES {
    uuid id PK
    uuid session_id FK
    uuid player_id FK
    text tier "FULL | STUDENT | CUSTOM"
    int weight_bp
    int share_paise
    int credit_applied_paise
    int paid_paise
    text status "UNPAID | PARTIAL | PENDING_VERIFICATION | SETTLED"
  }
  PAYMENTS {
    uuid id PK
    uuid group_id FK
    uuid payer_player_id FK
    uuid claim_share_id FK
    int amount_paise
    text mode "UPI | CASH"
    text source "CLAIM | ORGANIZER | REVERSAL"
    text verification_status "PENDING | APPROVED | REJECTED | REVERSED"
    timestamptz received_at
    uuid reverses_payment_id FK
  }
  PAYMENT_ALLOCATIONS {
    uuid id PK
    uuid payment_id FK
    uuid session_share_id FK
    uuid beneficiary_player_id FK
    int allocated_paise
    text kind "SHARE | CREDIT"
  }
  CREDIT_TRANSACTIONS {
    uuid id PK
    uuid player_id FK
    int delta_paise
    text reason "SURPLUS | APPLIED | REVERSAL | RECALC"
    uuid payment_id FK
    uuid session_share_id FK
  }
```

> Better-Auth's own tables (`user`, `session`, `account`, `verification`) are generated by its Drizzle adapter. Our `USERS` row **is** the Better-Auth `user` table, extended with `upi_vpa` and `upi_payee_name`.

### 3.2 Database Table Specifications & Constraints

| Table Name | Enums / Constraints | Indexes | Foreign Keys & Cascade Rules | Audit Columns |
|---|---|---|---|---|
| `user` (Better-Auth) | `upi_vpa ~ '^[\w.\-]{2,256}@[a-zA-Z]{2,64}$'` (nullable until onboarding) | `UNIQUE(email)` | — | `created_at`, `updated_at` |
| `groups` | `default_student_weight_bp BETWEEN 3000 AND 7000` (default 5000) | `INDEX(owner_user_id)`, `UNIQUE(public_slug)` | `owner_user_id → user.id (CASCADE)` | `created_at`, `updated_at`, `archived_at` |
| `players` | `default_tier` enum. `default_custom_paise > 0` when tier=CUSTOM. `credit_balance_paise >= 0`. Exactly one `is_organizer=true` per group (partial unique). | `INDEX(group_id, is_guest, name)`, `UNIQUE(group_id) WHERE is_organizer` | `group_id → groups.id (CASCADE)`, `brought_by_player_id → players.id (SET NULL)` | `created_at`, `updated_at`, `archived_at` (soft delete; never hard-delete players with ledger rows) |
| `sessions` | `status` enum. `student_weight_bp BETWEEN 3000 AND 7000`. `duration_min BETWEEN 30 AND 480`. `total_paise >= 0` (cached sum of items). | `INDEX(group_id, session_date DESC)`, `UNIQUE(public_slug)` (nanoid, 10 chars, unguessable) | `group_id → groups.id (CASCADE)` | `created_at`, `updated_at`, `published_at`, `settled_at` |
| `expense_items` | `category` enum. `unit_cost_paise > 0`. `quantity BETWEEN 1 AND 999`. | `INDEX(session_id)` | `session_id → sessions.id (CASCADE)` | `created_at`, `updated_at` |
| `session_shares` | `status` enum. `share_paise >= 0`. `0 <= credit_applied_paise <= share_paise`. `paid_paise >= 0`. `weight_bp BETWEEN 0 AND 10000`. | `UNIQUE(session_id, player_id)`, `INDEX(player_id, status, created_at)` (FIFO scan) | `session_id → sessions.id (RESTRICT once allocations exist)`, `player_id → players.id (RESTRICT)` | `created_at`, `updated_at`, `settled_at` |
| `payments` | `amount_paise > 0` (REVERSAL rows store a positive amount + reference). Enums for `mode`, `source`, `verification_status`. `reverses_payment_id` required iff source=REVERSAL. | `INDEX(group_id, verification_status, created_at)` (queue), `INDEX(payer_player_id, received_at DESC)`, **`UNIQUE(claim_share_id) WHERE verification_status='PENDING'`** (duplicate-claim merge), `UNIQUE(idempotency_key)` | `group_id → groups.id (CASCADE)`, `payer_player_id → players.id (RESTRICT)`, `claim_share_id → session_shares.id (SET NULL)`, `approved_by → user.id` | `created_at`, `claimed_at`, `received_at`, `approved_at`, `approved_by`, `rejected_reason`, `note`, `idempotency_key` |
| `payment_allocations` | `allocated_paise > 0`. `kind=SHARE ⇒ session_share_id NOT NULL`. `kind=CREDIT ⇒ session_share_id IS NULL`. **Append-only.** | `INDEX(payment_id)`, `INDEX(session_share_id)` | `payment_id → payments.id (RESTRICT)`, `session_share_id → session_shares.id (RESTRICT)`, `beneficiary_player_id → players.id (RESTRICT)` | `created_at` |
| `credit_transactions` | `delta_paise <> 0`. **Append-only ledger.** `players.credit_balance_paise` is the cached `SUM(delta)` updated in the same transaction. | `INDEX(player_id, created_at)` | `player_id → players.id (RESTRICT)`, `payment_id`/`session_share_id` (RESTRICT, nullable) | `created_at`, `created_by` |

**Derived-state invariants** (checked by the nightly cron, which alerts Sentry on any mismatch):
1. `sessions.total_paise = Σ(expense_items.unit_cost_paise × quantity)` = `Σ(session_shares.share_paise)`.
2. `session_shares.paid_paise = Σ(payment_allocations.allocated_paise WHERE kind=SHARE AND payment APPROVED)` − reversals.
3. `players.credit_balance_paise = Σ(credit_transactions.delta_paise) >= 0`.
4. Share status = `SETTLED` if `paid + credit_applied >= share`, `PENDING_VERIFICATION` if there is a pending claim, `PARTIAL` if `paid + credit_applied > 0`, otherwise `UNPAID`. Organizer self-share is `SETTLED` at publish time.

---

## 4. API Boundaries & Summary Endpoints

All handlers validate with Zod, return `{ data } | { error: { code, message } }`, and are scoped by `group.owner_user_id = session.user.id` (organizer) or by unguessable `slug` (public).

| Feature ID | Method | Endpoint Path | Client Surface | Auth Required | Description |
|---|---|---|---|---|---|
| `FEAT-01` | `*` | `/api/auth/[...all]` | Organizer | — | Better-Auth: magic link (Resend), Google OAuth, sign-out |
| `FEAT-01` | `PATCH` | `/api/v1/me` | Organizer | Yes | Update name, UPI VPA, payee name (onboarding) |
| `FEAT-01` | `GET/POST` | `/api/v1/groups` | Organizer | Yes | List / create groups (auto-creates organizer's own player row) |
| `FEAT-01` | `GET/POST` | `/api/v1/groups/:groupId/players` | Organizer | Yes | Roster list / add player (name, phone, default tier) |
| `FEAT-01` | `PATCH/DELETE` | `/api/v1/players/:playerId` | Organizer | Yes | Edit / archive player (soft delete) |
| `FEAT-01` | `GET/POST` | `/api/v1/groups/:groupId/sessions` | Organizer | Yes | List sessions (paginated, by date) / create draft session |
| `FEAT-01` | `GET/PATCH` | `/api/v1/sessions/:sessionId` | Organizer | Yes | Full session detail / edit meta, items, attendees (triggers recalculation) |
| `FEAT-02` | `POST` | `/api/v1/sessions/:sessionId/preview-split` | Organizer | Yes | Dry-run split engine for live preview (no writes) |
| `FEAT-02` | `POST` | `/api/v1/sessions/:sessionId/publish` | Organizer | Yes | Persist shares, apply credit (FEAT-05), mark self-share settled, generate slug |
| `FEAT-03` | `GET` | `/api/v1/public/sessions/:slug` | Player | No | Breakdown, shares, statuses, recovery %, payee VPA (phones redacted) |
| `FEAT-03` | `POST` | `/api/v1/public/sessions/:slug/claims` | Player | No (rate-limited) | "I've Paid": `{ shareId, amountPaise, mode, note, idempotencyKey }` → PENDING payment (merged if duplicate) |
| `FEAT-04` | `GET` | `/api/v1/groups/:groupId/queue` | Organizer | Yes | Pending claims with expected vs. claimed amount |
| `FEAT-04` | `POST` | `/api/v1/payments/:paymentId/approve` | Organizer | Yes | Approve (optional edited amount) → FIFO allocation in one transaction |
| `FEAT-04` | `POST` | `/api/v1/payments/:paymentId/reject` | Organizer | Yes | Reject with optional reason; share reverts to previous status |
| `FEAT-04` | `POST` | `/api/v1/players/:playerId/payments` | Organizer | Yes | Record cash/UPI directly (auto-approved, editable `receivedAt`) |
| `FEAT-04` | `POST` | `/api/v1/payments/:paymentId/reverse` | Organizer | Yes | Compensating REVERSAL entry (never deletes) |
| `FEAT-05` | `GET` | `/api/v1/players/:playerId/ledger` | Organizer | Yes | Outstanding, credit, per-session shares, payments with allocation breakdown |
| `FEAT-06` *(P1)* | `POST` | `/api/v1/public/sessions/:slug/claims` | Player | No | Adds `beneficiaryShareIds[]` to the claim body; approval allocates payer first by default |
| `FEAT-07` *(P1)* | `GET` | `/api/v1/sessions/:sessionId/reminders` | Organizer | Yes | Pre-rendered per-player and group messages + `wa.me` URLs |
| `FEAT-08` *(P1)* | `GET` | `/api/v1/public/groups/:groupSlug/players/:playerId/dues` | Player | No (toggle per group) | Cross-session dues, credit, "pay total" amount |
| `FEAT-09` *(P1)* | `POST` | `/api/v1/sessions/:sessionId/guests` · `/api/v1/players/:playerId/promote` | Organizer | Yes | Add one-off guest (`is_guest=true`) / promote guest to regular player |
| Ops | `GET` | `/api/health` | Monitor | No | DB ping + version (used by uptime monitor) |
| Ops | `GET` | `/api/cron/integrity` | Vercel Cron | `CRON_SECRET` | Nightly invariant check (§3.2) |

**UPI deep link (built by `src/domain/upi.ts`):** `upi://pay?pa=<vpa>&pn=<payee>&am=<rupees.2dp>&cu=INR&tn=Turf <dd-MMM> - <player>` (all params URL-encoded, `tn` ≤ 50 chars). The same string is rendered as a QR code for desktop.

---

## 5. Repository Topology & Folder Structure

```text
.
├── src/
│   ├── app/
│   │   ├── (marketing)/page.tsx              # Landing page
│   │   ├── (auth)/login/page.tsx             # Magic link + Google
│   │   ├── (organizer)/                      # Auth-guarded layout
│   │   │   ├── onboarding/                   # UPI VPA setup
│   │   │   ├── groups/[groupId]/             # Roster, sessions list
│   │   │   ├── sessions/[sessionId]/         # Builder, split preview, publish
│   │   │   ├── queue/                        # Verification queue (FEAT-04)
│   │   │   └── players/[playerId]/           # Ledger & credit (FEAT-05)
│   │   ├── s/[slug]/page.tsx                 # Public session page (FEAT-03, SSR + OG image)
│   │   ├── api/
│   │   │   ├── auth/[...all]/route.ts        # Better-Auth
│   │   │   ├── v1/...                        # Route handlers (thin: parse → service → respond)
│   │   │   ├── health/route.ts
│   │   │   └── cron/integrity/route.ts
│   │   └── manifest.ts                       # PWA manifest
│   ├── domain/                               # PURE TS: no Next/DB imports
│   │   ├── money.ts                          # paise helpers, formatting ₹
│   │   ├── split.ts                          # Weighted split + largest-remainder (FEAT-02)
│   │   ├── allocation.ts                     # FIFO allocator + credit surplus (FEAT-05)
│   │   ├── share-status.ts                   # Status derivation (§3.2 invariant 4)
│   │   └── upi.ts                            # upi:// + wa.me builders
│   ├── server/
│   │   ├── db/
│   │   │   ├── schema/                       # Drizzle tables (one file per aggregate)
│   │   │   └── client.ts                     # Neon Pool + drizzle instance
│   │   ├── services/                         # sessions, claims, payments, ledger (transactions here)
│   │   ├── auth.ts                           # Better-Auth config + requireOrganizer() guard
│   │   └── errors.ts                         # Typed domain errors → HTTP mapping
│   ├── contracts/                            # Zod request/response schemas (shared UI + API)
│   ├── components/{ui,organizer,public}/     # shadcn/ui + feature components
│   └── lib/                                  # query client, fetcher, utils
├── drizzle/                                  # Generated SQL migrations (committed)
├── tests/
│   ├── unit/                                 # Vitest + fast-check (domain/)
│   ├── integration/                          # Testcontainers Postgres (services/)
│   └── e2e/                                  # Playwright (mobile viewport)
├── .github/workflows/{ci.yml,backup.yml}
├── docs/{PRD.md,ARCHITECTURE.md,DISCUSSION.md}
├── drizzle.config.ts · biome.json · next.config.ts · package.json
└── .env.example
```

---

## 6. Cross-Cutting Concerns & Security

- **Authentication & RBAC:**
  - Organizers use Better-Auth with DB-backed sessions in HTTP-only, `Secure`, `SameSite=Lax` cookies. Magic link expires in 15 min.
  - Every organizer service call goes through `requireOrganizer()`, then an **ownership check** (`groups.owner_user_id = userId`) that joins from the target resource. This is tenant isolation at the query level, so no cross-organizer reads are possible.
  - Players are anonymous. Their access is limited to the capability in the unguessable `public_slug` (nanoid 10, ~59 bits). Public responses never include phone numbers, internal IDs other than share IDs, or other groups' data.
- **Data Integrity & Concurrency (money paths):**
  - **Approve / record / reverse payment** runs as a single `db.transaction()` over Neon WebSocket `Pool` (the HTTP driver cannot do interactive transactions):
    1. `SELECT … FROM players WHERE id = $payer FOR UPDATE` locks the player row, serializing all money operations for that player.
    2. Conditional update `payments SET status='APPROVED' WHERE id=$id AND status='PENDING'`. If 0 rows change, the request is treated as idempotent and returns the existing result.
    3. Load open shares `ORDER BY sessions.session_date, session_shares.created_at`, then run the pure `allocate()` and insert the allocations.
    4. Update `paid_paise`/`status` on the affected shares. Insert a `credit_transactions` SURPLUS row and bump `credit_balance_paise`. Mark the session `SETTLED` once all its shares are settled.
  - **Session recalculation** (edit after publish) locks the session and its attendees. It recalculates shares, and if `paid + credit_applied > new share`, the excess becomes a `RECALC` credit row. Allocations are never deleted.
  - **Public claims** require a client-generated `idempotencyKey` (UUID, unique index). A partial unique index on `claim_share_id` for PENDING claims merges duplicates (upsert updates amount and note).
  - Ledgers (`payments`, `payment_allocations`, `credit_transactions`) are **append-only**. Corrections go through REVERSAL rows.
- **Split Engine Determinism:** integer maths only: `weightUnits = Σ weight_bp`, `rawShare_i = (T − F) × w_i / W`. Each value is floored, then the leftover paise go one at a time to FULL-tier shares ordered by largest fractional remainder, tie-broken by `player_id`. A property test asserts `Σ shares == T` for 10k random cases.
- **Abuse & Rate Limiting:** Vercel Firewall rules: `/api/v1/public/*/claims` 10 req/min/IP, `/api/auth/*` 5 req/min/IP. Zod caps `amountPaise ≤ 10,00,000` (₹10k) and `note ≤ 140` chars.
- **Privacy:** Phone numbers are visible only to the owning organizer. Account deletion cascades the user's groups and data (DPDP-friendly).
- **Secrets Management:** Vercel Environment Variables (per environment: Development / Preview / Production): `DATABASE_URL` (pooled), `DATABASE_URL_UNPOOLED` (migrations), `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `RESEND_API_KEY`, `SENTRY_DSN`, `CRON_SECRET`. `.env.example` is committed and `.env*` is git-ignored. Move to Infisical if more people join the team.
- **Time & Locale:** Store `timestamptz` in UTC. `session_date` is a `date` in the organizer's local calendar. All display uses `Asia/Kolkata` and `en-IN` number formatting (₹1,00,000).

---

## 7. Operational Infrastructure & Scaling Stage

*(Case 1: 1–10k users. Target running cost: **$0/mo** on free tiers, about $20/mo once on Vercel Pro.)*

| Component | Target Architecture | Operational Strategy |
|---|---|---|
| **Hosting & Compute** | Vercel (Hobby to start, Pro before any monetization since Hobby is non-commercial). Node.js serverless functions in `bom1` (Mumbai) next to the DB. | Git push → automatic Preview deploy per PR. Merge to `main` → Production. Instant rollback through Vercel's deployment history. |
| **Edge & Reverse Proxy** | Vercel Edge Network (replaces Nginx/Caddy) | Automatic TLS, HTTP/2+3, Brotli, CDN for static/PWA assets. Firewall rate-limit rules (§6). Custom domain through Cloudflare DNS (DNS-only mode). |
| **Object Storage & CDN** | **Not required in v1** (no user uploads) | Future: if payment-screenshot proof is added, use Cloudflare R2 with **pre-signed direct uploads** (`POST /api/v1/uploads/presign`). Files never pass through the functions. |
| **Database & Pooling** | Neon Postgres 16, free tier (0.5 GB, scale-to-zero), region `aws-ap-south-1` | App uses the **pooled** connection string (Neon's built-in PgBouncer, transaction mode) so serverless bursts can't exhaust connections. Migrations use the unpooled URL. **Neon branching** gives each Vercel Preview its own DB copy. Expect a cold start of ~300–500 ms after idle periods. |
| **Async Queues & Workers** | **None in v1** (by design) | No heavy background jobs: magic-link email is a synchronous Resend call, and WhatsApp/UPI are client-side deep links. **Vercel Cron** runs the nightly integrity check. Add Inngest/QStash only if scheduled automatic reminders are ever built. |
| **Observability & Alerts** | Sentry (free tier: client + server errors, performance traces) + Better Stack / UptimeRobot (free) | 60 s pings to `/api/health`. Alerts to email/Telegram. Sentry alert rule for any `IntegrityViolation` from the nightly cron. Vercel Analytics for Web Vitals on `/s/[slug]`. |
| **Database Backups & PITR** | Neon built-in history (free-tier restore window) + **nightly `pg_dump`** via GitHub Actions to Cloudflare R2 (free 10 GB, 30-day retention) | Monthly restore drill into a Neon branch. Upgrade to Neon Launch plan (7-day PITR) once real money volume grows. |
| **CI/CD** | GitHub Actions `ci.yml`: Biome check → `tsc --noEmit` → Vitest unit → Vitest integration (Testcontainers) → Playwright against the Preview URL | `drizzle-kit migrate` runs as a gated job on `main` **before** Vercel promotes the build. Migrations must be backward-compatible (expand → migrate → contract). |
| **Email** | Resend (free 3k/mo) with SPF/DKIM/DMARC on the custom domain | Used only for magic links in v1. |

### 7.1 Case 2 Upgrade Triggers (10k–100k users)
- **DB CPU > 60% or more than 0.5 GB of data:** move to Neon Launch/Scale and add a read replica for public `GET` pages.
- **Public page reads dominate:** cache `GET /public/sessions/:slug` with short-TTL Upstash Redis or Next.js `revalidateTag` on every money mutation.
- **Scheduled automatic reminders (beyond FEAT-07's manual tap):** add Inngest/QStash durable jobs.
- **Real automatic payment confirmation (FEAT-13):** add a payment gateway webhook endpoint plus a signature-verified, idempotent processor.
