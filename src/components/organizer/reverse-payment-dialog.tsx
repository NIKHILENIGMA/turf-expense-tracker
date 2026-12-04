'use client';

import { AlertCircle, AlertTriangle, Loader2, RotateCcw, X } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MAX_REJECTION_REASON_LENGTH } from '@/contracts/payments';
import type { PaymentModeDto } from '@/contracts/public-session';
import { formatInr } from '@/domain/money';
import { useReversePaymentMutation } from '@/lib/queries/payments';

export type ReversePaymentDialogProps = {
  paymentId: string;
  playerName: string;
  amountPaise: number;
  mode: PaymentModeDto;
  onClose: () => void;
};

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000';
}

/**
 * Organizer confirmation dialog for reversing an `APPROVED` payment via an
 * append-only compensating `REVERSAL` entry.
 */
export function ReversePaymentDialog({
  paymentId,
  playerName,
  amountPaise,
  mode,
  onClose,
}: ReversePaymentDialogProps) {
  const titleId = useId();
  const reasonId = useId();

  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);
  const [validationError, setValidationError] = useState<string | null>(null);

  const reverseMutation = useReversePaymentMutation();

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !reverseMutation.isPending) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, reverseMutation.isPending]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);

    const trimmed = reason.trim();
    if (trimmed.length > MAX_REJECTION_REASON_LENGTH) {
      setValidationError(`Reason must be at most ${MAX_REJECTION_REASON_LENGTH} characters.`);
      return;
    }

    try {
      await reverseMutation.mutateAsync({
        paymentId,
        input: {
          reason: trimmed.length > 0 ? trimmed : null,
          idempotencyKey,
        },
      });
      onClose();
    } catch {
      // Error surfaced via reverseMutation.error
    }
  }

  const errorMessage = validationError ?? reverseMutation.error?.message ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close reverse payment dialog"
        onClick={() => {
          if (!reverseMutation.isPending) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 w-full rounded-t-2xl border border-border bg-background p-5 shadow-xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-destructive">
              Reverse Approved Payment
            </p>
            <h2 id={titleId} className="text-lg font-bold text-foreground">
              {playerName} · {formatInr(amountPaise)} ({mode})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={reverseMutation.isPending}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </div>

        <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p>
            This adds a permanent compensating <strong>REVERSAL</strong> entry, restores unpaid
            balances on affected session shares, and reopens any settled session back to{' '}
            <strong>PUBLISHED</strong>.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={reasonId} className="font-medium text-foreground">
                Reversal reason (optional)
              </label>
              <span className="text-[11px] text-muted-foreground">
                {reason.length}/{MAX_REJECTION_REASON_LENGTH}
              </span>
            </div>
            <input
              id={reasonId}
              type="text"
              maxLength={MAX_REJECTION_REASON_LENGTH}
              disabled={reverseMutation.isPending}
              placeholder="e.g. Approved wrong player by mistake"
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setValidationError(null);
                setIdempotencyKey(generateIdempotencyKey());
              }}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
            />
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p>{errorMessage}</p>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={reverseMutation.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={reverseMutation.isPending}>
              {reverseMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Reversing…</span>
                </>
              ) : (
                <>
                  <RotateCcw className="size-4" />
                  <span>Confirm Reversal</span>
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
