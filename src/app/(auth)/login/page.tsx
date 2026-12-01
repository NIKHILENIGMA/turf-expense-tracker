'use client';

import { AlertCircle, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { authClient } from '@/lib/auth-client';

const LoginEmailSchema = z
  .string()
  .trim()
  .min(1, 'Email address is required')
  .pipe(z.email('Enter a valid email address'));

export default function LoginPage() {
  const emailInputId = useId();
  const emailErrorId = useId();

  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSendingLink, setIsSendingLink] = useState(false);
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [sentToEmail, setSentToEmail] = useState<string | null>(null);

  const isBusy = isSendingLink || isGoogleLoading;

  async function handleMagicLinkSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldError(null);
    setFormError(null);

    const parsed = LoginEmailSchema.safeParse(email);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? 'Enter a valid email address');
      return;
    }

    setIsSendingLink(true);
    try {
      const result = await authClient.signIn.magicLink({
        email: parsed.data,
        callbackURL: '/groups',
      });

      if (result.error) {
        setFormError(result.error.message ?? 'Could not send sign-in link. Please try again.');
        return;
      }

      setSentToEmail(parsed.data);
    } catch {
      setFormError('Network error while sending sign-in link. Please try again.');
    } finally {
      setIsSendingLink(false);
    }
  }

  async function handleGoogleSignIn() {
    setFieldError(null);
    setFormError(null);
    setIsGoogleLoading(true);

    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: '/groups',
      });

      if (result.error) {
        setFormError(result.error.message ?? 'Google sign-in is unavailable right now.');
        setIsGoogleLoading(false);
      }
    } catch {
      setFormError('Could not start Google sign-in. Please use email magic link.');
      setIsGoogleLoading(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-1 items-center justify-center bg-muted/30 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        <div className="mb-6 space-y-1.5 text-center">
          <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground font-semibold text-base">
            TT
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            Organizer Sign In
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage your turf groups, split sessions, and verify UPI payments.
          </p>
        </div>

        {formError ? (
          <div
            role="alert"
            className="mb-5 flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{formError}</span>
          </div>
        ) : null}

        {sentToEmail ? (
          <div className="space-y-4 rounded-xl border border-border bg-muted/40 p-5 text-center">
            <CheckCircle2 className="mx-auto size-9 text-primary" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">Check your email</h2>
              <p className="text-sm text-muted-foreground">
                We sent a sign-in link to{' '}
                <span className="font-medium text-foreground">{sentToEmail}</span>. The link expires
                in 15 minutes.
              </p>
            </div>
            <p className="text-xs text-muted-foreground">
              Running locally without Resend? Check your dev server console for the clickable link.
            </p>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              onClick={() => {
                setSentToEmail(null);
                setFormError(null);
              }}
            >
              Use a different email
            </Button>
          </div>
        ) : (
          <div className="space-y-5">
            <form onSubmit={handleMagicLinkSubmit} noValidate className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor={emailInputId} className="block text-sm font-medium text-foreground">
                  Email address
                </label>
                <input
                  id={emailInputId}
                  name="email"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  placeholder="organizer@example.com"
                  value={email}
                  disabled={isBusy}
                  aria-invalid={Boolean(fieldError)}
                  aria-describedby={fieldError ? emailErrorId : undefined}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    if (fieldError) {
                      setFieldError(null);
                    }
                  }}
                  className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
                />
                {fieldError ? (
                  <p id={emailErrorId} className="text-xs text-destructive">
                    {fieldError}
                  </p>
                ) : null}
              </div>

              <Button type="submit" size="lg" className="h-10 w-full" disabled={isBusy}>
                {isSendingLink ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Sending sign-in link…
                  </>
                ) : (
                  <>
                    <Mail className="size-4" />
                    Send Magic Link
                  </>
                )}
              </Button>
            </form>

            <div className="relative">
              <div className="absolute inset-0 flex items-center">
                <span className="w-full border-t border-border" />
              </div>
              <div className="relative flex justify-center text-xs uppercase">
                <span className="bg-card px-2 text-muted-foreground">or</span>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-10 w-full"
              disabled={isBusy}
              onClick={handleGoogleSignIn}
            >
              {isGoogleLoading ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Redirecting to Google…
                </>
              ) : (
                'Continue with Google'
              )}
            </Button>

            <p className="text-center text-xs text-muted-foreground">
              Players don&apos;t need an account — they pay directly via your shared session link.
            </p>
          </div>
        )}
      </div>
    </main>
  );
}
