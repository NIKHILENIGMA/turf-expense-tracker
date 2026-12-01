import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Suspense } from 'react';
import { OnboardingForm } from '@/components/organizer/onboarding-form';
import { getOrganizerSession } from '@/server/auth';

export const metadata: Metadata = {
  title: 'UPI Setup',
};

async function OnboardingContent() {
  const session = await getOrganizerSession();
  if (!session) {
    redirect('/login');
  }

  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <div className="rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 space-y-1.5">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Organizer Setup
          </p>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Set up your UPI details
          </h1>
          <p className="text-sm text-muted-foreground">
            Add the UPI ID where players will send their turf split. You can update this anytime.
          </p>
        </div>

        <OnboardingForm
          initialName={session.user.name ?? ''}
          initialUpiVpa={session.user.upiVpa ?? ''}
          initialUpiPayeeName={session.user.upiPayeeName ?? ''}
        />
      </div>
    </div>
  );
}

function OnboardingFallback() {
  return (
    <div className="mx-auto w-full max-w-md py-4 sm:py-8">
      <div className="space-y-4 rounded-2xl border border-border bg-card p-6 sm:p-8">
        <div className="h-6 w-40 animate-pulse rounded bg-muted" />
        <div className="h-10 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-10 w-full animate-pulse rounded-lg bg-muted" />
        <div className="h-10 w-full animate-pulse rounded-lg bg-muted" />
      </div>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<OnboardingFallback />}>
      <OnboardingContent />
    </Suspense>
  );
}
