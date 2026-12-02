import { Link2Off } from 'lucide-react';
import Link from 'next/link';

/**
 * Mobile-first 404 state for `/s/[slug]` when a session link is invalid,
 * deleted, belongs to an archived group, or has not been published yet.
 */
export default function PublicSessionNotFound() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-12 text-center">
      <div className="w-full space-y-4 rounded-2xl border border-border bg-card p-6 shadow-xs">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Link2Off className="size-6" />
        </div>

        <div className="space-y-1.5">
          <h1 className="text-lg font-bold tracking-tight text-foreground">
            Session link not found or not published yet
          </h1>
          <p className="text-sm text-muted-foreground">
            Double-check the link shared in your group chat, or ask your turf organizer to publish
            the session split first.
          </p>
        </div>

        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex h-10 items-center justify-center rounded-lg border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors hover:bg-muted"
          >
            Go to Turf Tracker
          </Link>
        </div>
      </div>
    </main>
  );
}
