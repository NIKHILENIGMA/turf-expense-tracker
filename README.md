# Turf Expense & Split Tracker

A mobile-first web app for turf organizers to split session expenses fairly, collect payments via UPI, and track who has paid—without chasing friends in messy WhatsApp threads.

---

## Why This Exists

When a group books a 2–3 hour turf slot, one organizer usually pays everything upfront (turf booking, water bottles, balls). Afterward, tracking partial payments, cash settled days later, overpayments, and discounted student shares quickly turns into guesswork.

**Turf Expense & Split Tracker** gives organizers a 2-minute workflow:
1. Log the session with itemized expenses (`TURF`, `WATER`, `BALL`, `OTHER`).
2. Auto-calculate weighted shares (e.g., students pay 50% while working professionals cover the rest so the organizer recovers 100%).
3. Share a single public link (`/s/[slug]`)—**no app install or login required for players**.
4. Players pay via a pre-filled `upi://pay` link and tap **"I've Paid"**.
5. The organizer approves claims (or logs on-field cash) in one tap, automatically clearing the player's oldest unpaid sessions first (**FIFO**) and carrying any extra into a **credit wallet**.

---

## Features

### P0 — MVP
- **Organizer Accounts, Groups & Itemized Sessions (`FEAT-01`):** Multi-tenant organizer accounts, reusable group rosters with default player tiers, and itemized session expense builders.
- **Weighted Split Engine (`FEAT-02`):** Exact integer-paise calculation for `FULL`, `STUDENT` (configurable weight, default `0.5`), and `CUSTOM` tiers with deterministic rounding so shares always sum to 100% of the total.
- **Public Session Link & UPI Pay (`FEAT-03`):** Frictionless `/s/[slug]` page with expense breakdown, recovery progress, pre-filled `upi://pay` deep link (plus QR code for desktop), and **"I've Paid"** claim submission.
- **Verification Queue & Timestamped Ledger (`FEAT-04`):** 1-tap Approve / Edit / Reject queue, direct cash/UPI recording with separate `received_at` timestamps, and append-only ledger integrity (reversals instead of deletes).
- **FIFO Auto-Settlement & Credit Wallet (`FEAT-05`):** Late or lump-sum payments clear oldest unpaid shares first; surplus is stored as group credit and applied automatically to future sessions.

### P1 — Fast-Follow
- **Paying for Friends (`FEAT-06`):** Split one payment across multiple attendees (`Settled — Paid by <Name>`).
- **1-Tap WhatsApp Reminders (`FEAT-07`):** Pre-filled `wa.me` nudges with exact balances and UPI links.
- **Cross-Session Player Dues (`FEAT-08`):** One-page summary of total outstanding balance and credit per player.
- **Guest Players (`FEAT-09`):** One-time attendees with optional "brought by" attribution and one-tap promotion to regular player.

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Framework** | Next.js 16 (App Router, Turbopack, TypeScript strict) |
| **Styling & UI** | Tailwind CSS v4, shadcn/ui, Lucide Icons |
| **Database & ORM** | PostgreSQL 16 (Neon in prod, Docker locally), Drizzle ORM (`pg`), Zod |
| **Auth** | Better-Auth (Email Magic Link via Resend + Google OAuth) |
| **Linting & Formatting** | Biome |
| **Testing** | Vitest |
| **Hosting** | Vercel (`bom1` / Mumbai) + Neon (`aws-ap-south-1`) |

---

## Project Structure

```text
.
├── docs/
│   ├── PRD.md                  # Product Requirements Document
│   ├── ARCHITECTURE.md         # System architecture, schema, API & infra plan
│   ├── INITIALIZATION.md       # Workspace scaffold record
│   └── rules/                  # Code standards & testing integrity rules
├── src/
│   ├── app/                    # Next.js App Router pages & /api/* Route Handlers
│   ├── domain/                 # Pure TypeScript business logic (integer paise, splits, FIFO)
│   ├── contracts/              # Shared Zod request/response schemas
│   ├── server/                 # Drizzle DB client, schema, services & domain errors
│   ├── components/             # shadcn/ui primitives & organizer/public UI components
│   └── lib/                    # Shared client utilities
├── tests/
│   ├── unit/                   # Vitest unit tests (domain logic)
│   └── integration/            # Service & DB integration tests
├── drizzle/                    # Generated SQL migrations
├── docker-compose.yml          # Local PostgreSQL 16 service
└── AGENTS.md                   # Engineering workflow & verification commands
```

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js** `>= 22`
- **pnpm** `>= 12` *(on Windows PowerShell, use `pnpm.cmd` if script execution policy blocks `pnpm.ps1`)*
- **Docker** (for local PostgreSQL 16)

### Setup
1. **Install dependencies:**
   ```bash
   pnpm install
   ```
2. **Configure environment variables:**
   ```bash
   cp .env.example .env
   ```
   The defaults in `.env.example` match the local Docker Postgres container.
3. **Start local PostgreSQL (port `5432`):**
   ```bash
   pnpm db:up
   ```
4. **Run the development server:**
   ```bash
   pnpm dev
   ```
5. **Verify everything is running:**
   - App: [http://localhost:3000](http://localhost:3000)
   - Health check (verifies DB connectivity): [http://localhost:3000/api/health](http://localhost:3000/api/health)

---

## Available Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Start Next.js dev server (Turbopack) |
| `pnpm build` | Create production build |
| `pnpm start` | Start production server |
| `pnpm typecheck` | Run `next typegen && tsc --noEmit` |
| `pnpm lint` | Run Biome linter & format check |
| `pnpm format` | Auto-format and fix lint issues with Biome |
| `pnpm test` | Run Vitest test suite once |
| `pnpm test:watch` | Run Vitest in watch mode |
| `pnpm db:up` / `pnpm db:down` | Start / stop local Postgres Docker container |
| `pnpm db:generate` | Generate Drizzle SQL migrations |
| `pnpm db:migrate` | Apply Drizzle SQL migrations |
| `pnpm db:studio` | Open Drizzle Studio database browser |

---

## Documentation

- [Product Requirements Document (`docs/PRD.md`)](./docs/PRD.md)
- [System Architecture (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)
- [Workspace Initialization (`docs/INITIALIZATION.md`)](./docs/INITIALIZATION.md)
- [Engineering & Testing Rules (`docs/rules/`)](./docs/rules/)
