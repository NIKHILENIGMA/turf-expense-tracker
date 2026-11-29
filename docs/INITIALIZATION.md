# Workspace Initialization Plan (`docs/INITIALIZATION.md`)

- **Architecture Source:** [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md)
- **Workspace Mode:** Mode A, Greenfield (only `docs/`, `.agents/`, `skills-lock.json` exist; no git repo yet)
- **Status:** 🟢 COMPLETED
- **Initialized At:** 2026-11-29

---

## 1. Locked Decisions Matrix

| Surface / Tooling | Decision | Exact Flags / Configuration |
|---|---|---|
| **Repo Topology** | Single Next.js app at repo root (`src/`), per ARCHITECTURE §5. **No monorepo / no `@repo/*` packages**, so contracts live in `src/contracts`, DB in `src/server/db`. | — |
| **Package Manager** | pnpm 12 (invoked as `pnpm.cmd`, because the PowerShell execution policy blocks `pnpm.ps1`) | `packageManager` field + `pnpm-lock.yaml` |
| **Runtime** | Node.js 22 LTS (`v22.20.0` detected) | `"engines": { "node": ">=22" }` |
| **App Shell** | Next.js (latest, App Router, TS, `src/`, Turbopack) | `pnpm dlx create-next-app@latest .scaffold-tmp --ts --tailwind --biome --app --src-dir --turbopack --import-alias "@/*" --use-pnpm --yes --skip-install --disable-git` → contents moved to repo root (root has non-empty `.agents/`, which create-next-app rejects) |
| **UI & Styling** | Tailwind CSS v4 + shadcn/ui (neutral base, CSS variables) + Lucide | `pnpm dlx shadcn@latest init --defaults --yes` → `components.json`, `src/lib/utils.ts`, `src/components/ui/` |
| **Data Layer** | PostgreSQL 16 + Drizzle ORM + **`pg` (node-postgres) driver** + drizzle-kit + Zod | `drizzle.config.ts`, `src/server/db/client.ts`, empty `src/server/db/schema/index.ts` (**no feature tables**) |
| **Driver Deviation from ARCHITECTURE** | `drizzle-orm/node-postgres` instead of `neon-serverless` | The same driver works for local Docker, Testcontainers, and Neon's pooled TCP URL on Vercel Node runtime. Interactive transactions are supported. ARCHITECTURE.md is updated to match. |
| **Env Validation** | Zod-parsed `src/env.ts` (server-only) | Fails fast on missing `DATABASE_URL` |
| **Linter & Formatter** | Biome (root `biome.json` from `templates/linters/`, adapted to the installed Biome major version) | `pnpm lint` = `biome check .`, `pnpm format` = `biome check --write .` |
| **Editor** | `.editorconfig` from template | — |
| **Testing** | Vitest (+ `vite-tsconfig-paths`) with one sample test on a framework-free `src/domain/money.ts` helper | `pnpm test` = `vitest run` |
| **Git Guardrails** | ❌ **Skipped by developer choice** (no Commitlint / Husky / lint-staged) | Can be added later |
| **CI/CD Pipeline** | ❌ **Skipped by developer choice** (no `.github/workflows/ci.yml` yet) | Vercel Git integration can be wired at deploy time |
| **E2E** | ❌ Playwright skipped for now | — |
| **Local Services** | Docker Compose: `postgres:16-alpine` on **5432** with healthcheck + named volume | `DATABASE_URL=postgres://turf:turf@localhost:5432/turf` |
| **Ops Starter Shell** | `GET /api/health` route handler (DB `select 1` + version) | Only non-feature endpoint created |

---

## 2. Foundation Step-by-Step Execution Board

- [x] **STEP-01: Git Init & Next.js App Shell**
  - *Action:* `git init` at root. Run create-next-app (non-interactive, Biome, no git, no install) into `.scaffold-tmp/`, move the output to root without overwriting `docs/` or `.agents/`, delete the temp dir, and confirm no nested `.git` exists.
  - *Status:* `[DONE]`

- [x] **STEP-02: Root Manifest, Scripts & TS Strictness**
  - *Action:* Rename package to `turf-expense-split-tracker`, add `engines` and scripts (`dev`, `build`, `start`, `typecheck`, `lint`, `format`, `test`, `test:watch`, `db:generate`, `db:migrate`, `db:studio`, `db:up`, `db:down`). Harden `tsconfig.json` (`noUncheckedIndexedAccess`). Extend `.gitignore` (`.env*` except `.env.example`, `.scaffold-tmp`).
  - *Status:* `[DONE]`

- [x] **STEP-03: shadcn/ui + Lucide**
  - *Action:* `shadcn init --defaults --yes`, add the `button` primitive as a smoke component, install `lucide-react`.
  - *Status:* `[DONE]`

- [x] **STEP-04: Data Layer Skeleton & Health Route**
  - *Action:* Add `drizzle-orm`, `pg`, `zod`, `server-only`. Dev deps: `drizzle-kit`, `@types/pg`. Create `drizzle.config.ts`, `src/env.ts`, `src/server/db/client.ts`, `src/server/db/schema/index.ts` (empty), `src/app/api/health/route.ts`.
  - *Status:* `[DONE]`

- [x] **STEP-05: Architecture Folder Skeleton**
  - *Action:* Create `src/domain/money.ts` (paise helpers, used by the sample test), `src/contracts/api-response.ts` (`ApiResponse<T>` envelope), `src/server/errors.ts` (base `DomainError`), plus `.gitkeep` in `src/server/services/`, `src/components/{organizer,public}/`, `tests/{unit,integration}/`, `drizzle/`.
  - *Status:* `[DONE]`

- [x] **STEP-06: Biome & EditorConfig**
  - *Action:* Merge the template `biome.json` rules (`noExplicitAny: error`, single quotes, line width 100) into the CLI-generated Biome config. Copy `.editorconfig`.
  - *Status:* `[DONE]`

- [x] **STEP-07: Local Backing Services & Env Stubs**
  - *Action:* Write `docker-compose.yml` (Postgres 16, port 5432, healthcheck, volume), `.env.example` (all keys from ARCHITECTURE §6 with placeholders), and a local `.env` (git-ignored) pointing at Docker.
  - *Status:* `[DONE]`

- [x] **STEP-08: Vitest Setup & Sample Test**
  - *Action:* Add `vitest`, `vite-tsconfig-paths`, `vitest.config.ts`, and `tests/unit/money.test.ts`.
  - *Status:* `[DONE]`

- [x] **STEP-09: Agent Engineering Rules**
  - *Action:* Create root `AGENTS.md`, `docs/rules/code-standards.md`, `docs/rules/testing-integrity.md`.
  - *Status:* `[DONE]`

- [x] **STEP-10: Install, Format Normalization & Verification**
  - *Action:* `pnpm install`, `pnpm format`, then verify that `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` all exit `0`. Optional smoke test: `docker compose up -d` + `GET /api/health`.
  - *Status:* `[DONE]`
