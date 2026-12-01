'use client';

import { AlertCircle, CheckCircle2, Loader2, LogOut } from 'lucide-react';
import { usePathname, useRouter } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { UpdateMeInputSchema } from '@/contracts/me';
import { isApiClientError } from '@/lib/api-client';
import { authClient } from '@/lib/auth-client';
import { useUpdateMeMutation } from '@/lib/queries/groups';

type OnboardingGateProps = {
  needsOnboarding: boolean;
  children: ReactNode;
};

/**
 * Client-side onboarding gate paired with the server-side auth check in `/(organizer)/layout.tsx`.
 * Redirects organizers missing a saved `upiVpa` to `/onboarding` unless they are already there,
 * preventing an infinite redirect loop when `/onboarding` shares the `/(organizer)` layout.
 */
export function OnboardingGate({ needsOnboarding, children }: OnboardingGateProps) {
  const pathname = usePathname();
  const router = useRouter();
  const shouldRedirect = needsOnboarding && pathname !== '/onboarding';

  useEffect(() => {
    if (shouldRedirect) {
      router.replace('/onboarding');
    }
  }, [router, shouldRedirect]);

  if (shouldRedirect) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 py-16 text-sm text-muted-foreground">
        <Loader2 className="mr-2 size-4 animate-spin" />
        Redirecting to UPI setup…
      </div>
    );
  }

  return <>{children}</>;
}

/** Signs the organizer out of Better-Auth and returns to `/login`. */
export function OrganizerSignOutButton() {
  const router = useRouter();
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await authClient.signOut();
      router.replace('/login');
      router.refresh();
    } finally {
      setIsSigningOut(false);
    }
  }

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={isSigningOut}
      onClick={handleSignOut}
      aria-label="Sign out"
    >
      {isSigningOut ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
      <span className="hidden sm:inline">Sign out</span>
    </Button>
  );
}

type OnboardingFormProps = {
  initialName: string;
  initialUpiVpa: string;
  initialUpiPayeeName: string;
};

type OnboardingFieldErrors = {
  name?: string;
  upiVpa?: string;
  upiPayeeName?: string;
};

/**
 * Mobile-first organizer UPI VPA onboarding form (`PATCH /api/v1/me`).
 * Validates display name, UPI VPA format, and payee name inline before submission.
 */
export function OnboardingForm({
  initialName,
  initialUpiVpa,
  initialUpiPayeeName,
}: OnboardingFormProps) {
  const router = useRouter();
  const updateMe = useUpdateMeMutation();

  const nameId = useId();
  const upiVpaId = useId();
  const upiPayeeNameId = useId();

  const [name, setName] = useState(initialName);
  const [upiVpa, setUpiVpa] = useState(initialUpiVpa);
  const [upiPayeeName, setUpiPayeeName] = useState(initialUpiPayeeName || initialName);
  const [fieldErrors, setFieldErrors] = useState<OnboardingFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  function clearFieldError(field: keyof OnboardingFieldErrors) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);
    setSavedNotice(false);

    const parsed = UpdateMeInputSchema.safeParse({
      name,
      upiVpa,
      upiPayeeName,
    });

    if (!parsed.success) {
      const nextErrors: OnboardingFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'name' || key === 'upiVpa' || key === 'upiPayeeName') {
          if (!nextErrors[key]) {
            nextErrors[key] = issue.message;
          }
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    try {
      await updateMe.mutateAsync(parsed.data);
      setSavedNotice(true);
      router.push('/groups');
      router.refresh();
    } catch (error) {
      if (isApiClientError(error)) {
        const serverFieldErrors: OnboardingFieldErrors = {
          name: error.getFieldError('name'),
          upiVpa: error.getFieldError('upiVpa'),
          upiPayeeName: error.getFieldError('upiPayeeName'),
        };
        if (serverFieldErrors.name || serverFieldErrors.upiVpa || serverFieldErrors.upiPayeeName) {
          setFieldErrors(serverFieldErrors);
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('Could not save your UPI details. Please try again.');
      }
    }
  }

  const isSubmitting = updateMe.isPending;

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      ) : null}

      {savedNotice ? (
        <output className="flex items-center gap-2 rounded-lg border border-border bg-muted/50 px-3.5 py-3 text-sm text-foreground">
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
          <span>UPI details saved! Taking you to your groups…</span>
        </output>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor={nameId} className="block text-sm font-medium text-foreground">
          Your display name
        </label>
        <input
          id={nameId}
          name="name"
          type="text"
          autoComplete="name"
          placeholder="e.g. Nikhil"
          value={name}
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.name)}
          onChange={(event) => {
            setName(event.target.value);
            clearFieldError('name');
          }}
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
        />
        {fieldErrors.name ? <p className="text-xs text-destructive">{fieldErrors.name}</p> : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={upiVpaId} className="block text-sm font-medium text-foreground">
          UPI ID (VPA)
        </label>
        <input
          id={upiVpaId}
          name="upiVpa"
          type="text"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="e.g. nikhil@okaxis"
          value={upiVpa}
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.upiVpa)}
          onChange={(event) => {
            setUpiVpa(event.target.value);
            clearFieldError('upiVpa');
          }}
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
        />
        <p className="text-xs text-muted-foreground">
          Used to pre-fill player UPI payment links and QR codes.
        </p>
        {fieldErrors.upiVpa ? (
          <p className="text-xs text-destructive">{fieldErrors.upiVpa}</p>
        ) : null}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={upiPayeeNameId} className="block text-sm font-medium text-foreground">
          UPI payee name
        </label>
        <input
          id={upiPayeeNameId}
          name="upiPayeeName"
          type="text"
          placeholder="e.g. Nikhil S"
          value={upiPayeeName}
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.upiPayeeName)}
          onChange={(event) => {
            setUpiPayeeName(event.target.value);
            clearFieldError('upiPayeeName');
          }}
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
        />
        <p className="text-xs text-muted-foreground">
          Shown to players in GPay, PhonePe, or Paytm when they tap Pay.
        </p>
        {fieldErrors.upiPayeeName ? (
          <p className="text-xs text-destructive">{fieldErrors.upiPayeeName}</p>
        ) : null}
      </div>

      <Button type="submit" size="lg" className="h-10 w-full" disabled={isSubmitting}>
        {isSubmitting ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Saving UPI details…
          </>
        ) : (
          'Save & Continue to Groups'
        )}
      </Button>
    </form>
  );
}
