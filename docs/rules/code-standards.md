# Code & Architecture Standards

1. **Strict Type Safety:**
   - Never use `any`, unsafe `as unknown as T` casts, or untyped dictionaries.
   - All external inputs (HTTP bodies, route/query params, environment variables) must be validated at the boundary using **Zod** (`src/contracts/` and `src/env.ts`).
2. **Layer Boundaries:**
   - `src/domain/*`: Pure TypeScript business logic (money, weighted split, FIFO allocation, UPI link builder). Must **never** import Next.js, React, Drizzle, or `server-only`.
   - `src/contracts/*`: Shared Zod schemas and DTO types. Must **never** import backend ORM or `server-only` internals.
   - `src/app/api/**`: Thin Route Handlers — HTTP parsing, auth guards, error-to-HTTP mapping, and status codes only.
   - `src/server/services/*`: Business orchestration, ownership/tenant checks, and database transactions (`getDb().transaction(...)`).
   - `src/server/db/*`: Drizzle ORM schema and `pg` Pool client (`server-only`).
     - Place each database table in its own dedicated file under `src/server/db/schema/` (only tightly related tables/enums may share a file) and re-export all tables from `src/server/db/schema/index.ts`.
     - Always derive select and insert model types using `type InferSelectModel` and `type InferInsertModel` from `drizzle-orm` (never `$inferSelect` / `$inferInsert`).
3. **Money, Weights, Dates & Idempotency:**
   - Store and calculate all monetary values in **integer paise** (`Paise`), never floating-point rupees.
   - Store split weights in **integer basis points** (`5000` = `0.5`).
   - Store timestamps in UTC (`timestamptz`), session calendar dates as `date`, and format display in `Asia/Kolkata` / `en-IN`.
   - Never hard-delete approved ledger entries (`payments`, `payment_allocations`, `credit_transactions`); use compensating reversal rows.
   - Enforce idempotency on public payment claims and organizer approval/recording endpoints.
4. **Formatting & Linting:**
   - Root `biome.json` is the single source of truth for linting and formatting (`pnpm lint`, `pnpm format`).
