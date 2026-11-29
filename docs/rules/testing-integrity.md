# Verification & Testing Integrity Rules

1. **Never Cheat a Failing Check:**
   - Forbidden: Deleting failing tests, adding `.skip` / `.only` / `xit`, or commenting out assertions.
   - Forbidden: Weakening expected values just to make a broken implementation pass.
   - Forbidden: Suppressing compiler or linter errors with `@ts-ignore`, `@ts-expect-error`, `eslint-disable`, or `biome-ignore`.
2. **Financial Invariant Discipline:**
   - Domain money, split, and FIFO allocation logic must be covered by deterministic unit tests (and property tests once `fast-check` is added in `FEAT-02`/`FEAT-05`) proving exact paise conservation (`sum(shares) === total`, `sum(allocations) === payment`).
3. **Hook & Commit Discipline:**
   - Never bypass git hooks with `--no-verify`.
   - Never commit `.env` secrets, build artifacts (`.next/`), or `node_modules/`.
4. **3-Strike Escalation:**
   - If a verification command (`typecheck`, `lint`, `test`, `build`) fails 3 times in a row during self-healing, stop immediately and report the exact blocker to the developer.
