'use client';

import { AlertCircle, Banknote, CalendarClock, Loader2, Smartphone, X } from 'lucide-react';
import { type FormEvent, useEffect, useId, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { MAX_PAYMENT_AMOUNT_PAISE, MAX_PAYMENT_NOTE_LENGTH } from '@/contracts/payments';
import type { PaymentModeDto } from '@/contracts/public-session';
import { formatInr, paiseToRupees, rupeesToPaise } from '@/domain/money';
import { useRecordPaymentMutation } from '@/lib/queries/payments';

export type RecordPaymentDialogProps = {
  playerId: string;
  playerName: string;
  sessionShareId?: string | null;
  sessionTitle?: string;
  defaultAmountPaise: number;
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

function toLocalDateTimeInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function parseRupeesToPaise(raw: string): number | null {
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
 * Organizer modal/sheet for recording a direct offline cash or UPI payment with an
 * editable `receivedAt` timestamp (kept distinct from the session date).
 */
export function RecordPaymentDialog({
  playerId,
  playerName,
  sessionShareId = null,
  sessionTitle,
  defaultAmountPaise,
  onClose,
}: RecordPaymentDialogProps) {
  const titleId = useId();
  const amountInputId = useId();
  const receivedAtInputId = useId();
  const noteInputId = useId();

  const [amountRupees, setAmountRupees] = useState<string>(() =>
    formatPaiseAsInputValue(defaultAmountPaise),
  );
  const [mode, setMode] = useState<PaymentModeDto>('CASH');
  const [receivedAtLocal, setReceivedAtLocal] = useState<string>(() =>
    toLocalDateTimeInputValue(new Date()),
  );
  const [note, setNote] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);
  const [validationError, setValidationError] = useState<string | null>(null);

  const recordMutation = useRecordPaymentMutation();
  const parsedAmountPaise = useMemo(() => parseRupeesToPaise(amountRupees), [amountRupees]);

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape' && !recordMutation.isPending) {
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose, recordMutation.isPending]);

  function handleFieldEdit() {
    setValidationError(null);
    setIdempotencyKey(generateIdempotencyKey());
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidationError(null);

    if (parsedAmountPaise === null || parsedAmountPaise < 1) {
      setValidationError('Enter a valid amount greater than ₹0.');
      return;
    }

    if (parsedAmountPaise > MAX_PAYMENT_AMOUNT_PAISE) {
      setValidationError(`Payment amount cannot exceed ${formatInr(MAX_PAYMENT_AMOUNT_PAISE)}.`);
      return;
    }

    const parsedDate = receivedAtLocal ? new Date(receivedAtLocal) : new Date();
    if (Number.isNaN(parsedDate.getTime())) {
      setValidationError('Enter a valid received date and time.');
      return;
    }

    const trimmedNote = note.trim();
    if (trimmedNote.length > MAX_PAYMENT_NOTE_LENGTH) {
      setValidationError(`Note must be at most ${MAX_PAYMENT_NOTE_LENGTH} characters.`);
      return;
    }

    try {
      await recordMutation.mutateAsync({
        playerId,
        input: {
          amountPaise: parsedAmountPaise,
          mode,
          receivedAt: parsedDate.toISOString(),
          sessionShareId,
          note: trimmedNote.length > 0 ? trimmedNote : null,
          idempotencyKey,
        },
      });
      onClose();
    } catch {
      // Error surfaced via recordMutation.error
    }
  }

  const errorMessage = validationError ?? recordMutation.error?.message ?? null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        aria-label="Close record payment dialog"
        onClick={() => {
          if (!recordMutation.isPending) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative z-10 max-h-[92vh] w-full overflow-y-auto rounded-t-2xl border border-border bg-background p-5 shadow-xl sm:max-w-md sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              Record Direct Payment
            </p>
            <h2 id={titleId} className="text-lg font-bold text-foreground">
              {playerName}
            </h2>
            {sessionTitle && (
              <p className="text-xs text-muted-foreground">Applied to: {sessionTitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={recordMutation.isPending}
            aria-label="Close dialog"
            className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-50"
          >
            <X className="size-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={amountInputId} className="block text-xs font-medium text-foreground">
              Amount Received (₹)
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
                disabled={recordMutation.isPending}
                value={amountRupees}
                onChange={(event) => {
                  setAmountRupees(event.target.value);
                  handleFieldEdit();
                }}
                className="h-10 w-full rounded-lg border border-border bg-background pr-3 pl-7 text-sm font-semibold text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
              />
            </div>
            {defaultAmountPaise > 0 && (
              <p className="text-[11px] text-muted-foreground">
                Remaining due on this share: {formatInr(defaultAmountPaise)}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-foreground">Payment Mode</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={recordMutation.isPending}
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
              <button
                type="button"
                disabled={recordMutation.isPending}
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
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor={receivedAtInputId}
              className="flex items-center gap-1.5 text-xs font-medium text-foreground"
            >
              <CalendarClock className="size-3.5 text-muted-foreground" />
              <span>Received At (kept separate from session date)</span>
            </label>
            <input
              id={receivedAtInputId}
              type="datetime-local"
              required
              disabled={recordMutation.isPending}
              value={receivedAtLocal}
              onChange={(event) => {
                setReceivedAtLocal(event.target.value);
                handleFieldEdit();
              }}
              className="h-10 w-full rounded-lg border border-border bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor={noteInputId} className="text-xs font-medium text-foreground">
                Note (optional)
              </label>
              <span className="text-[11px] text-muted-foreground">
                {note.length}/{MAX_PAYMENT_NOTE_LENGTH}
              </span>
            </div>
            <input
              id={noteInputId}
              type="text"
              maxLength={MAX_PAYMENT_NOTE_LENGTH}
              disabled={recordMutation.isPending}
              placeholder="e.g. Handed cash after game"
              value={note}
              onChange={(event) => {
                setNote(event.target.value);
                handleFieldEdit();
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

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={recordMutation.isPending}
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={recordMutation.isPending}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              {recordMutation.isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  <span>Recording…</span>
                </>
              ) : (
                <span>
                  Record {parsedAmountPaise ? formatInr(parsedAmountPaise) : ''} ({mode})
                </span>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
