# Project Agent Instructions (`AGENTS.md`)

## 1. Source-of-Truth Specifications
- **Product Requirements:** [`docs/PRD.md`](./docs/PRD.md)
- **System Architecture & Stack Matrix:** [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md)
- **Workspace Initialization Record:** [`docs/INITIALIZATION.md`](./docs/INITIALIZATION.md)
- **Master Slice & Task Index:** [`docs/tasks/README.md`](./docs/tasks/README.md)

## 2. Mandatory Engineering Rules (`docs/rules/`)
Agents must read and obey all files in `docs/rules/` before modifying code:
- [`docs/rules/code-standards.md`](./docs/rules/code-standards.md)
- [`docs/rules/testing-integrity.md`](./docs/rules/testing-integrity.md)

## 3. Workspace Verification Commands
*(On Windows PowerShell where `pnpm.ps1` is blocked by execution policy, invoke `pnpm.cmd`.)*
- **Typecheck:** `pnpm typecheck` (`next typegen && tsc --noEmit`)
- **Lint:** `pnpm lint` (`biome check .`)
- **Format:** `pnpm format` (`biome check --write .`)
- **Unit / Integration Tests:** `pnpm test` (`vitest run`)
- **Build:** `pnpm build` (`next build`)
- **Local Database:** `pnpm db:up` / `pnpm db:down` (Postgres 16 on port `5432`)

## 4. Implementation Discipline
- Execute strictly **one microtask (`TASK-XX`) at a time** from the active `docs/tasks/00X-<slug>.md` slice.
- Never touch more than the **1–3 target files** declared in `TASK-XX` without following the 4th-File Deviation Protocol.
- Never commit without explicit developer approval.
- **Zod v4 Syntax:** This project uses **Zod v4** (`zod@^4`). Always use v4 top-level format validators (`z.email()`, `z.uuid()`, `z.cuid()`, `z.url()`, `z.iso.datetime()`, `z.iso.date()`, etc.) — never deprecated v3 chained methods (`z.string().email()`, `z.string().uuid()`, `z.string().url()`, `z.string().datetime()`).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
