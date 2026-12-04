# Project Master Task & Slice Index (`docs/tasks/`)

> **Master Execution Index:**
> - This `README.md` is the single source of truth tracking all product features from [`docs/PRD.md`](../PRD.md) and [`docs/ARCHITECTURE.md`](../ARCHITECTURE.md).
> - Each feature has a dedicated vertical slice file (`001-<slug>.md`, `002-<slug>.md`, ...).
> - **The 1–3 File Rule:** Never edit 10–12 files at once. When implementing, open only the active `00X-<slug>.md` and execute one atomic microtask (`TASK-01`, `TASK-02`, ...) at a time with instant verification.
> - **Slice Statuses:** `Not Sliced` ➔ `Planned` ➔ `In Progress` ➔ `Completed`. `slice` sets `Not Sliced` / `Planned`; `implement` sets `In Progress` / `Completed`. **Only one slice may be `In Progress` at a time.**

## Master Execution Index

| Slice # | Slice File | Feature ID | Phase | Priority | Status | Started | Completed | Summary |
|---|---|---|---|---|---|---|---|---|
| `001` | [001-organizer-groups-sessions.md](./001-organizer-groups-sessions.md) | `FEAT-01` | Phase 1: MVP Core | **P0** | `Completed` | 2026-11-29 | 2026-12-01 | Organizer sign-in (Better-Auth), mandatory UPI VPA onboarding, group & player roster management, and itemized draft session builder |
| `002` | [002-weighted-split-engine.md](./002-weighted-split-engine.md) | `FEAT-02` | Phase 1: MVP Core | **P0** | `Completed` | 2026-12-01 | 2026-12-01 | Weighted split engine (FULL / STUDENT / CUSTOM), deterministic largest-remainder rounding, preview-split & session publish |
| `003` | [003-public-session-upi-claims.md](./003-public-session-upi-claims.md) | `FEAT-03` | Phase 1: MVP Core | **P0** | `Completed` | 2026-12-02 | 2026-12-02 | Public session link `/s/[slug]`, pre-filled `upi://pay` deep link + QR fallback, and anonymous "I've Paid" claim submission |
| `004` | [004-verification-queue-ledger.md](./004-verification-queue-ledger.md) | `FEAT-04` | Phase 1: MVP Core | **P0** | `Completed` | 2026-12-03 | 2026-12-03 | Organizer verification queue (Approve / Edit / Reject), direct cash/UPI recording with `received_at`, and append-only `payment_allocations` ledger |
| `005` | [005-fifo-settlement-credit-wallet.md](./005-fifo-settlement-credit-wallet.md) | `FEAT-05` | Phase 1: MVP Core | **P0** | `Completed` | 2026-12-03 | 2026-12-03 | Hybrid FIFO auto-settlement across oldest unpaid shares, player credit wallet, compensating reversals, and `/players/[playerId]` ledger |
| — | — | `FEAT-06` | Phase 2: Fast-Follow | **P1** | `Not Sliced` | — | — | Paying for friends (multi-player payment allocation across selected beneficiaries) |
| — | — | `FEAT-07` | Phase 2: Fast-Follow | **P1** | `Not Sliced` | — | — | 1-tap personalized and group WhatsApp (`wa.me`) payment reminders |
| — | — | `FEAT-08` | Phase 2: Fast-Follow | **P1** | `Not Sliced` | — | — | Public cross-session player dues summary page with "Pay total due" UPI link |
| — | — | `FEAT-09` | Phase 2: Fast-Follow | **P1** | `Not Sliced` | — | — | One-time guest players with optional "brought by" attribution and promote-to-player flow |
| — | — | `FEAT-10` | Phase 3: Backlog | **P2** | `Not Sliced` | — | — | Co-organizers / shared group admin with approval audit attribution |
| — | — | `FEAT-11` | Phase 3: Backlog | **P2** | `Not Sliced` | — | — | Monthly spend & recovery reports with CSV export |
| — | — | `FEAT-12` | Phase 3: Backlog | **P2** | `Not Sliced` | — | — | Recurring session templates pre-filled with regular attendees |
| — | — | `FEAT-13` | Phase 3: Backlog | **P2** | `Not Sliced` | — | — | Payment-gateway auto-verification via Razorpay/UPI webhooks |
