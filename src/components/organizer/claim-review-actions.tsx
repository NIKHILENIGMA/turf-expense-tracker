'use client';

import { AlertCircle, Check, Loader2, Pencil, XCircle } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MAX_PAYMENT_AMOUNT_PAISE, MAX_REJECTION_REASON_LENGTH } from '@/contracts/payments';
import { formatInr, paiseToRupees, rupeesToPaise } from '@/domain/money';
import { useApprovePaymentMutation, useRejectPaymentMutation } from '@/lib/queries/payments';

export type ClaimReviewActionsProps = {
  paymentId: string;
  claimedAmountPaise: number;
  expectedNetDuePaise: number;
};

type ActivePanel = 'idle' | 'edit' | 'reject';

function formatPaiseAsInputValue(paise: number): string {
  const rupees = paiseToRupees(paise);
  return Number.isInteger(rupees) ? String(rupees) : rupees.toFixed(2);
}

/**
 * Reusable organizer claim verification controls supporting 1-tap Approve,
 * Edit Amount & Approve, and Reject with optional reason.
 */
export function ClaimReviewActions({
  paymentId,
  claimedAmountPaise,
  expectedNetDuePaise,
}: ClaimReviewActionsProps) {
  const editAmountId = useId();
  const rejectReasonId = useId();

  const [panel, setPanel] = useState<ActivePanel>('idle');
  const [editedRupees, setEditedRupees] = useState<string>(() =>
    formatPaiseAsInputValue(claimedAmountPaise),
  );
  const [rejectReason, setRejectReason] = useState<string>('');
  const [localError, setLocalError] = useState<string | null>(null);

  const approveMutation = useApprovePaymentMutation();
  const rejectMutation = useRejectPaymentMutation();

  const isBusy = approveMutation.isPending || rejectMutation.isPending;

  const parsedEditedPaise = useMemo(() => {
    const trimmed = editedRupees.trim();
    if (!trimmed) return null;
    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric) || numeric <= 0) return null;
    return rupeesToPaise(numeric);
  }, [editedRupees]);

  async function handleQuickApprove() {
    setLocalError(null);
    try {
      await approveMutation.mutateAsync({ paymentId });
    } catch {
      // Surfaced via approveMutation.error
    }
  }

  async function handleApproveEdited() {
    setLocalError(null);
    if (parsedEditedPaise === null || parsedEditedPaise < 1) {
      setLocalError('Enter a valid amount greater than ₹0.');
      return;
    }
    if (parsedEditedPaise > MAX_PAYMENT_AMOUNT_PAISE) {
      setLocalError(`Amount cannot exceed ${formatInr(MAX_PAYMENT_AMOUNT_PAISE)}.`);
      return;
    }

    try {
      await approveMutation.mutateAsync({
        paymentId,
        amountPaise: parsedEditedPaise,
      });
      setPanel('idle');
    } catch {
      // Surfaced via approveMutation.error
    }
  }

  async function handleConfirmReject() {
    setLocalError(null);
    const trimmed = rejectReason.trim();
    if (trimmed.length > MAX_REJECTION_REASON_LENGTH) {
      setLocalError(`Reason must be at most ${MAX_REJECTION_REASON_LENGTH} characters.`);
      return;
    }

    try {
      await rejectMutation.mutateAsync({
        paymentId,
        reason: trimmed.length > 0 ? trimmed : null,
      });
      setPanel('idle');
    } catch {
      // Surfaced via rejectMutation.error
    }
  }

  const mutationError = approveMutation.error ?? rejectMutation.error;
  const errorMessage = localError ?? mutationError?.message ?? null;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isBusy}
          onClick={handleQuickApprove}
          className="bg-emerald-600 text-white hover:bg-emerald-700"
        >
          {approveMutation.isPending && panel === 'idle' ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              <span>Approving…</span>
            </>
          ) : (
            <>
              <Check className="size-3.5" />
              <span>Approve {formatInr(claimedAmountPaise)}</span>
            </>
          )}
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={() => {
            setLocalError(null);
            setEditedRupees(formatPaiseAsInputValue(claimedAmountPaise));
            setPanel((prev) => (prev === 'edit' ? 'idle' : 'edit'));
          }}
        >
          <Pencil className="size-3.5" />
          <span>Edit Amount</span>
        </Button>

        <Button
          type="button"
          variant="destructive"
          size="sm"
          disabled={isBusy}
          onClick={() => {
            setLocalError(null);
            setPanel((prev) => (prev === 'reject' ? 'idle' : 'reject'));
          }}
        >
          <XCircle className="size-3.5" />
          <span>Reject</span>
        </Button>
      </div>

      {panel === 'edit' && (
        <div className="space-y-2.5 rounded-xl border border-border bg-muted/40 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label htmlFor={editAmountId} className="font-medium text-foreground">
              Actual Amount Received (₹)
            </label>
            <span className="text-muted-foreground">
              Expected due:{' '}
              <strong className="text-foreground">{formatInr(expectedNetDuePaise)}</strong>
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                ₹
              </span>
              <input
                id={editAmountId}
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max="10000"
                disabled={isBusy}
                value={editedRupees}
                onChange={(event) => {
                  setEditedRupees(event.target.value);
                  setLocalError(null);
                }}
                className="h-9 w-full rounded-lg border border-input bg-background pr-3 pl-7 text-sm font-semibold text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
              />
            </div>

            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isBusy || parsedEditedPaise === null}
                onClick={handleApproveEdited}
                className="bg-emerald-600 text-white hover:bg-emerald-700"
              >
                {approveMutation.isPending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    <span>Saving…</span>
                  </>
                ) : (
                  <span>
                    Approve Edited {parsedEditedPaise ? formatInr(parsedEditedPaise) : ''}
                  </span>
                )}
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isBusy}
                onClick={() => setPanel('idle')}
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {panel === 'reject' && (
        <div className="space-y-2.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor={rejectReasonId} className="font-medium text-foreground">
              Rejection reason (optional)
            </label>
            <span className="text-[11px] text-muted-foreground">
              {rejectReason.length}/{MAX_REJECTION_REASON_LENGTH}
            </span>
          </div>

          <input
            id={rejectReasonId}
            type="text"
            maxLength={MAX_REJECTION_REASON_LENGTH}
            disabled={isBusy}
            placeholder="e.g. Payment not received in GPay yet"
            value={rejectReason}
            onChange={(event) => {
              setRejectReason(event.target.value);
              setLocalError(null);
            }}
            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
          />

          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isBusy}
              onClick={() => setPanel('idle')}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={isBusy}
              onClick={handleConfirmReject}
            >
              {rejectMutation.isPending ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  <span>Rejecting…</span>
                </>
              ) : (
                <span>Confirm Reject</span>
              )}
            </Button>
          </div>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
}
