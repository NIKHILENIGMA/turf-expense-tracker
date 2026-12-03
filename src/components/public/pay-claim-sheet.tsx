'use client';

import { AlertCircle, Banknote, CheckCircle2, Clock3, Loader2, Smartphone, X } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { UpiQrPanel } from '@/components/public/upi-qr-panel';
import { Button } from '@/components/ui/button';
import {
  MAX_CLAIM_AMOUNT_PAISE,
  MAX_CLAIM_NOTE_LENGTH,
  type PaymentModeDto,
  type PublicClaimResultDto,
  type PublicSessionDto,
  type PublicShareDto,
} from '@/contracts/public-session';
import { formatInr, paiseToRupees, rupeesToPaise } from '@/domain/money';
import { isApiClientError } from '@/lib/api-client';
import { useSubmitPublicClaimMutation } from '@/lib/queries/public-session';

export type PayClaimSheetProps = {
  session: PublicSessionDto;
  share: PublicShareDto;
  isRemembered: boolean;
  onRememberChange: (shareId: string, remember: boolean) => void;
  onClose: () => void;
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

function formatPaiseAsInputValue(paise: number): string {
  if (paise <= 0) {
    return '';
  }
  const rupees = paiseToRupees(paise);
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

function parseRupeesInputToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return null;
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return null;
  }
  return rupeesToPaise(numeric);
}

/**
 * Responsive mobile bottom-sheet / desktop centered dialog for paying a share via UPI
 * (deep link, QR code, or copied VPA) and submitting or updating an `"I've Paid"` claim.
 */
export function PayClaimSheet({
  session,
  share,
  isRemembered,
  onRememberChange,
  onClose,
}: PayClaimSheetProps) {
  const titleId = useId();
  const amountInputId = useId();
  const noteInputId = useId();
  const rememberInputId = useId();

  const defaultAmountPaise = share.pendingClaim?.amountPaise ?? share.netDuePaise;

  const [amountRupees, setAmountRupees] = useState<string>(() =>
    formatPaiseAsInputValue(defaultAmountPaise),
  );
  const [mode, setMode] = useState<PaymentModeDto>(share.pendingClaim?.mode ?? 'UPI');
  const [note, setNote] = useState<string>(share.pendingClaim?.note ?? '');
  const [rememberDevice, setRememberDevice] = useState<boolean>(isRemembered || true);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [rateLimitCountdown, setRateLimitCountdown] = useState<number>(0);
  const [submittedResult, setSubmittedResult] = useState<PublicClaimResultDto | null>(null);

  const submitMutation = useSubmitPublicClaimMutation(session.slug);

  const parsedAmountPaise = useMemo(() => parseRupeesInputToPaise(amountRupees), [amountRupees]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !submitMutation.isPending) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, submitMutation.isPending]);

  useEffect(() => {
    if (rateLimitCountdown <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setRateLimitCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [rateLimitCountdown]);

  function handleFieldEdit() {
    setValidationError(null);
    setIdempotencyKey(generateIdempotencyKey());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);

    if (parsedAmountPaise === null || parsedAmountPaise < 1) {
      setValidationError('Enter a valid payment amount greater than ₹0.');
      return;
    }

    if (parsedAmountPaise > MAX_CLAIM_AMOUNT_PAISE) {
      setValidationError(`Claim amount cannot exceed ${formatInr(MAX_CLAIM_AMOUNT_PAISE)}.`);
      return;
    }

    const trimmedNote = note.trim();
    if (trimmedNote.length > MAX_CLAIM_NOTE_LENGTH) {
      setValidationError(`Note must be at most ${MAX_CLAIM_NOTE_LENGTH} characters.`);
      return;
    }

    try {
      const result = await submitMutation.mutateAsync({
        shareId: share.id,
        amountPaise: parsedAmountPaise,
        mode,
        note: trimmedNote.length > 0 ? trimmedNote : null,
        idempotencyKey,
      });

      onRememberChange(share.id, rememberDevice);
      setSubmittedResult(result);
    } catch (error) {
      if (isApiClientError(error) && error.status === 429) {
        const retryAfter =
          typeof error.details?.retryAfterSec === 'number' ? error.details.retryAfterSec : 60;
        setRateLimitCountdown(Math.max(1, Math.ceil(retryAfter)));
      }
    }
  }

  const apiError = submitMutation.error;
  const isAlreadySettledError = isApiClientError(apiError) && apiError.status === 422;
  const isRateLimitedError = isApiClientError(apiError) && apiError.status === 429;
  const isOverpayment = parsedAmountPaise !== null && parsedAmountPaise > share.netDuePaise;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close payment sheet"
        onClick={() => {
          if (!submitMutation.isPending) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-background p-5 shadow-xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {share.pendingClaim ? 'Update Payment Claim' : 'Pay Your Share'}
            </p>
            <h2 id={titleId} className="text-lg font-bold text-foreground">
              {share.playerName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitMutation.isPending}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-xs sm:grid-cols-4">
          <div>
            <p className="text-muted-foreground">Share</p>
            <p className="font-semibold text-foreground">{formatInr(share.sharePaise)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Credit</p>
            <p className="font-semibold text-foreground">{formatInr(share.creditAppliedPaise)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Paid</p>
            <p className="font-semibold text-emerald-700">{formatInr(share.paidPaise)}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Net Due</p>
            <p className="font-bold text-foreground">{formatInr(share.netDuePaise)}</p>
          </div>
        </div>

        {submittedResult ? (
          <div className="mt-5 space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-center">
            <CheckCircle2 className="mx-auto size-10 text-emerald-600" />
            <div className="space-y-1">
              <h3 className="text-base font-bold text-emerald-950">
                {submittedResult.merged ? 'Payment claim updated!' : 'Payment claim submitted!'}
              </h3>
              <p className="text-sm text-emerald-900">
                Reported{' '}
                <span className="font-semibold">{formatInr(submittedResult.amountPaise)}</span> via{' '}
                <span className="font-semibold">{submittedResult.mode}</span>.
              </p>
              <p className="text-xs text-emerald-800">
                Your status is now <strong>Pending Verification</strong> until the organizer
                confirms receipt.
              </p>
            </div>
            <Button type="button" className="w-full" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <UpiQrPanel
              upiVpa={session.payee.upiVpa}
              payeeName={session.payee.payeeName}
              amountPaise={parsedAmountPaise ?? 0}
              sessionDate={session.sessionDate}
              playerName={share.playerName}
            />

            <form onSubmit={handleSubmit} className="space-y-4 border-t border-border pt-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-foreground">
                  Already paid? Let the organizer know
                </h3>
                <p className="text-xs text-muted-foreground">
                  Submitting marks your share as Pending Verification until approved.
                </p>
              </div>

              {share.lastRejectedReason && !share.pendingClaim && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                  <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-rose-600" />
                  <p>
                    <strong>Last claim rejected:</strong> &ldquo;{share.lastRejectedReason}&rdquo;.
                    Please verify your transfer and submit again.
                  </p>
                </div>
              )}

              {share.pendingClaim && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <Clock3 className="mt-0.5 size-3.5 shrink-0 text-amber-600" />
                  <p>
                    You already have a pending claim for{' '}
                    <strong>{formatInr(share.pendingClaim.amountPaise)}</strong> (
                    {share.pendingClaim.mode}). Submitting again will update that pending claim.
                  </p>
                </div>
              )}

              <div className="space-y-1.5">
                <label
                  htmlFor={amountInputId}
                  className="block text-xs font-medium text-foreground"
                >
                  Amount Paid (₹)
                </label>
                <div className="relative">
                  <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm font-semibold text-muted-foreground">
                    ₹
                  </span>
                  <input
                    id={amountInputId}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0.01"
                    max="10000"
                    required
                    disabled={submitMutation.isPending}
                    value={amountRupees}
                    onChange={(event) => {
                      setAmountRupees(event.target.value);
                      handleFieldEdit();
                    }}
                    className="h-10 w-full rounded-lg border border-border bg-background pr-3 pl-7 text-sm font-semibold text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
                  />
                </div>
                {isOverpayment && (
                  <p className="text-xs text-sky-700">
                    Extra {formatInr((parsedAmountPaise ?? 0) - share.netDuePaise)} above your due
                    will be recorded for organizer verification.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-medium text-foreground">Payment Mode</span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={submitMutation.isPending}
                    onClick={() => {
                      setMode('UPI');
                      handleFieldEdit();
                    }}
                    className={
                      mode === 'UPI'
                        ? 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border-2 border-emerald-600 bg-emerald-50 text-sm font-semibold text-emerald-900'
                        : 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:bg-muted'
                    }
                  >
                    <Smartphone className="size-4" />
                    <span>UPI</span>
                  </button>
                  <button
                    type="button"
                    disabled={submitMutation.isPending}
                    onClick={() => {
                      setMode('CASH');
                      handleFieldEdit();
                    }}
                    className={
                      mode === 'CASH'
                        ? 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border-2 border-emerald-600 bg-emerald-50 text-sm font-semibold text-emerald-900'
                        : 'inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-border bg-background text-sm font-medium text-muted-foreground hover:bg-muted'
                    }
                  >
                    <Banknote className="size-4" />
                    <span>Cash</span>
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor={noteInputId} className="text-xs font-medium text-foreground">
                    Note (optional)
                  </label>
                  <span className="text-[11px] text-muted-foreground">
                    {note.length}/{MAX_CLAIM_NOTE_LENGTH}
                  </span>
                </div>
                <input
                  id={noteInputId}
                  type="text"
                  maxLength={MAX_CLAIM_NOTE_LENGTH}
                  disabled={submitMutation.isPending}
                  placeholder="e.g. Paid via GPay, UTR ending 4821"
                  value={note}
                  onChange={(event) => {
                    setNote(event.target.value);
                    handleFieldEdit();
                  }}
                  className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
                />
              </div>

              <label
                htmlFor={rememberInputId}
                className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground"
              >
                <input
                  id={rememberInputId}
                  type="checkbox"
                  checked={rememberDevice}
                  disabled={submitMutation.isPending}
                  onChange={(event) => setRememberDevice(event.target.checked)}
                  className="size-4 rounded border-border accent-emerald-600"
                />
                <span>Remember me on this device for quick status updates</span>
              </label>

              {validationError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <p>{validationError}</p>
                </div>
              )}

              {isAlreadySettledError && (
                <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
                  <p>
                    This share is already settled. Close this sheet to see the latest session
                    status.
                  </p>
                </div>
              )}

              {isRateLimitedError && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  <p>
                    Too many claim attempts from this network.
                    {rateLimitCountdown > 0
                      ? ` Try again in ${rateLimitCountdown}s.`
                      : ' You can try again now.'}
                  </p>
                </div>
              )}

              {apiError && !isAlreadySettledError && !isRateLimitedError && (
                <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-rose-600" />
                  <p>{apiError.message}</p>
                </div>
              )}

              <Button
                type="submit"
                size="lg"
                disabled={submitMutation.isPending || rateLimitCountdown > 0}
                className="h-11 w-full bg-foreground text-background hover:bg-foreground/90"
              >
                {submitMutation.isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    <span>Submitting claim...</span>
                  </>
                ) : share.pendingClaim ? (
                  'Update Claim'
                ) : (
                  "I've Paid"
                )}
              </Button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
