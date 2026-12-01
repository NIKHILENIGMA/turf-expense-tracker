import Link from 'next/link';
import { redirect } from 'next/navigation';
import { type ReactNode, Suspense } from 'react';
import { OnboardingGate, OrganizerSignOutButton } from '@/components/organizer/onboarding-form';
import { getOrganizerSession } from '@/server/auth';

async function OrganizerAuthShell({ children }: { children: ReactNode }) {
  const session = await getOrganizerSession();
  if (!session) {
    redirect('/login');
  }

  const needsOnboarding = !session.user.upiVpa;

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-muted/20">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-backdrop-filter:bg-background/80">
        <div className="mx-auto flex h-14 w-full max-w-3xl items-center justify-between gap-3 px-4">
          <Link
            href={needsOnboarding ? '/onboarding' : '/groups'}
            className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-foreground"
          >
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
              TT
            </span>
            <span>Turf Tracker</span>
          </Link>

          <div className="flex items-center gap-2">
            {!needsOnboarding ? (
              <Link
                href="/onboarding"
                className="rounded-md px-2 py-1 font-mono text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                title="Update UPI ID"
              >
                {session.user.upiVpa}
              </Link>
            ) : null}
            <OrganizerSignOutButton />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4 py-6">
        <OnboardingGate needsOnboarding={needsOnboarding}>{children}</OnboardingGate>
      </main>
    </div>
  );
}

function OrganizerShellFallback() {
  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-muted/20">
      <div className="h-14 border-b border-border bg-background" />
      <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
        <div className="h-8 w-44 animate-pulse rounded-lg bg-muted" />
        <div className="h-32 w-full animate-pulse rounded-xl bg-muted" />
      </div>
    </div>
  );
}

export default function OrganizerLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<OrganizerShellFallback />}>
      <OrganizerAuthShell>{children}</OrganizerAuthShell>
    </Suspense>
  );
}
