/**
 * Shimmer loading skeleton for `/s/[slug]` while the public session Server Component
 * resolves `params` and streams initial data inside `<Suspense>`.
 */
export function PublicSessionSkeleton() {
  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div className="h-4 w-36 animate-pulse rounded bg-muted" />
          <div className="h-7 w-20 animate-pulse rounded-lg bg-muted" />
        </div>

        <div className="space-y-4 rounded-2xl border border-border bg-card p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-2">
              <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
              <div className="h-7 w-56 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-6 w-28 animate-pulse rounded-full bg-muted" />
          </div>

          <div className="flex flex-wrap gap-3">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="h-4 w-28 animate-pulse rounded bg-muted" />
            <div className="h-4 w-24 animate-pulse rounded bg-muted" />
          </div>

          <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3.5">
            <div className="flex items-baseline justify-between">
              <div className="space-y-1.5">
                <div className="h-3 w-24 animate-pulse rounded bg-muted" />
                <div className="h-7 w-28 animate-pulse rounded bg-muted" />
              </div>
              <div className="h-4 w-28 animate-pulse rounded bg-muted" />
            </div>
            <div className="h-2.5 w-full animate-pulse rounded-full bg-muted" />
            <div className="grid grid-cols-3 gap-2">
              <div className="h-8 animate-pulse rounded bg-muted" />
              <div className="h-8 animate-pulse rounded bg-muted" />
              <div className="h-8 animate-pulse rounded bg-muted" />
            </div>
          </div>

          <div className="h-10 w-full animate-pulse rounded-xl bg-muted" />
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="h-5 w-36 animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-28 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-18 w-full animate-pulse rounded-xl bg-muted" />
          <div className="h-18 w-full animate-pulse rounded-xl bg-muted" />
          <div className="h-18 w-full animate-pulse rounded-xl bg-muted" />
        </div>
      </div>
    </main>
  );
}
