'use client';

import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  Calendar,
  ExternalLink,
  Phone,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { RecordPaymentDialog } from '@/components/organizer/record-payment-dialog';
import { ReversePaymentDialog } from '@/components/organizer/reverse-payment-dialog';
import { Button } from '@/components/ui/button';
import type { PlayerLedgerPaymentDto } from '@/contracts/ledger';
import type { ShareStatusDto } from '@/contracts/sessions';
import { formatInr } from '@/domain/money';
import { usePlayerLedgerQuery } from '@/lib/queries/payments';

export type PlayerLedgerViewProps = {
  playerId: string;
};

function formatIstDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function shareStatusClasses(status: ShareStatusDto): string {
  switch (status) {
    case 'SETTLED':
      return 'bg-emerald-100 text-emerald-800';
    case 'PENDING_VERIFICATION':
      return 'bg-amber-100 text-amber-900';
    case 'PARTIAL':
      return 'bg-sky-100 text-sky-800';
    case 'UNPAID':
      return 'bg-rose-100 text-rose-800';
  }
}

function shareStatusLabel(status: ShareStatusDto): string {
  switch (status) {
    case 'SETTLED':
      return 'Settled';
    case 'PENDING_VERIFICATION':
      return 'Pending';
    case 'PARTIAL':
      return 'Partial';
    case 'UNPAID':
      return 'Unpaid';
  }
}

function LedgerSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-5 w-32 animate-pulse rounded bg-muted" />
      <div className="h-14 animate-pulse rounded-2xl bg-muted" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
        <div className="h-20 animate-pulse rounded-xl bg-muted" />
      </div>
      <div className="h-44 animate-pulse rounded-2xl bg-muted" />
      <div className="h-44 animate-pulse rounded-2xl bg-muted" />
    </div>
  );
}

/**
 * Organizer per-player financial passbook showing total outstanding across sessions,
 * credit wallet balance, FIFO lump-sum payment recording, session shares, payment
 * allocation history, and compensating reversal controls.
 */
export function PlayerLedgerView({ playerId }: PlayerLedgerViewProps) {
  const ledgerQuery = usePlayerLedgerQuery(playerId);
  const [showRecordDialog, setShowRecordDialog] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<PlayerLedgerPaymentDto | null>(null);

  if (ledgerQuery.isLoading) {
    return <LedgerSkeleton />;
  }

  if (ledgerQuery.isError || !ledgerQuery.data) {
    return (
      <div className="space-y-4">
        <Link
          href="/groups"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to Groups</span>
        </Link>
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Could not load player ledger</p>
              <p className="text-xs opacity-90">
                {ledgerQuery.error?.message ?? 'Player not found'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={ledgerQuery.isFetching}
            onClick={() => {
              void ledgerQuery.refetch();
            }}
          >
            <RefreshCw className={`size-3.5 ${ledgerQuery.isFetching ? 'animate-spin' : ''}`} />
            <span>Retry</span>
          </Button>
        </div>
      </div>
    );
  }

  const { player, summary, shares, payments, creditTransactions } = ledgerQuery.data;

  return (
    <div className="space-y-6 pb-8">
      <div className="space-y-2">
        <Link
          href={`/groups/${player.groupId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          <span>Back to {player.groupName}</span>
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-foreground">
                {player.name}
              </h1>
              <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                {player.defaultTier}
              </span>
              {player.isOrganizer && (
                <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                  <ShieldCheck className="size-3" />
                  <span>Organizer</span>
                </span>
              )}
            </div>
            {player.phone && (
              <p className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                <Phone className="size-3" />
                <span>+91 {player.phone}</span>
              </p>
            )}
          </div>

          {!player.isOrganizer && (
            <Button
              type="button"
              onClick={() => setShowRecordDialog(true)}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Banknote className="size-4" />
              <span>Record Lump-Sum Payment</span>
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">Total Outstanding</p>
          <p
            className={`mt-1 font-mono text-2xl font-bold ${
              summary.totalOutstandingPaise > 0 ? 'text-rose-700' : 'text-emerald-700'
            }`}
          >
            {formatInr(summary.totalOutstandingPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            {summary.openShareCount} open {summary.openShareCount === 1 ? 'session' : 'sessions'}
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <p className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
            <Wallet className="size-3.5" />
            <span>Credit Wallet</span>
          </p>
          <p
            className={`mt-1 font-mono text-2xl font-bold ${
              summary.creditBalancePaise > 0 ? 'text-emerald-700' : 'text-foreground'
            }`}
          >
            {formatInr(summary.creditBalancePaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Auto-applied on next session publish
          </p>
        </div>

        <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
          <p className="text-xs font-medium text-muted-foreground">Lifetime Paid + Credit</p>
          <p className="mt-1 font-mono text-2xl font-bold text-foreground">
            {formatInr(summary.totalPaidPaise + summary.totalCreditAppliedPaise)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            of {formatInr(summary.totalSharesPaise)} total shares
          </p>
        </div>
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">
          Session Shares ({shares.length})
        </h2>

        {shares.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card px-5 py-8 text-center text-xs text-muted-foreground">
            No published turf sessions for {player.name} yet.
          </div>
        ) : (
          <div className="divide-y divide-border rounded-2xl border border-border bg-card shadow-xs">
            {shares.map((share) => (
              <div
                key={share.shareId}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/sessions/${share.sessionId}`}
                      className="inline-flex items-center gap-1 text-sm font-semibold text-foreground hover:underline"
                    >
                      <span>{share.sessionTitle}</span>
                      <ExternalLink className="size-3 text-muted-foreground" />
                    </Link>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${shareStatusClasses(share.status)}`}
                    >
                      {shareStatusLabel(share.status)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="size-3" />
                      <span>{share.sessionDate}</span>
                    </span>
                    <span>Share {formatInr(share.sharePaise)}</span>
                    {share.creditAppliedPaise > 0 && (
                      <span className="text-emerald-700">
                        Credit -{formatInr(share.creditAppliedPaise)}
                      </span>
                    )}
                    {share.paidPaise > 0 && <span>Paid {formatInr(share.paidPaise)}</span>}
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  {share.netDuePaise > 0 ? (
                    <span className="font-mono text-sm font-bold text-rose-700">
                      {formatInr(share.netDuePaise)} due
                    </span>
                  ) : (
                    <span className="font-mono text-sm font-semibold text-emerald-700">
                      Settled
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold text-foreground">
          Payment History ({payments.length})
        </h2>

        {payments.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-card px-5 py-8 text-center text-xs text-muted-foreground">
            No payments recorded yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {payments.map((payment) => {
              const isReversal = payment.source === 'REVERSAL';
              const isReversed = payment.verificationStatus === 'REVERSED';

              return (
                <div
                  key={payment.id}
                  className="space-y-2.5 rounded-2xl border border-border bg-card p-4 shadow-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`font-mono text-base font-bold ${
                            isReversal
                              ? 'text-rose-700'
                              : isReversed
                                ? 'text-muted-foreground line-through'
                                : 'text-foreground'
                          }`}
                        >
                          {isReversal ? '-' : ''}
                          {formatInr(payment.amountPaise)}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {payment.mode === 'UPI' ? (
                            <Smartphone className="size-3" />
                          ) : (
                            <Banknote className="size-3" />
                          )}
                          <span>{payment.mode}</span>
                        </span>
                        <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                          {payment.source}
                        </span>
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                            payment.verificationStatus === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-800'
                              : payment.verificationStatus === 'PENDING'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {payment.verificationStatus}
                        </span>
                      </div>

                      <p className="text-xs text-muted-foreground">
                        Received {formatIstDateTime(payment.receivedAt)}
                      </p>
                      {payment.note && (
                        <p className="text-xs text-foreground">&ldquo;{payment.note}&rdquo;</p>
                      )}
                      {payment.rejectedReason && (
                        <p className="text-xs text-rose-700">
                          Rejected: &ldquo;{payment.rejectedReason}&rdquo;
                        </p>
                      )}
                    </div>

                    {payment.canReverse && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setReverseTarget(payment)}
                      >
                        <RotateCcw className="size-3" />
                        <span>Reverse</span>
                      </Button>
                    )}
                  </div>

                  {payment.allocations.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {payment.allocations.map((alloc) => (
                        <span
                          key={alloc.id}
                          className={
                            alloc.kind === 'CREDIT'
                              ? 'rounded-full bg-emerald-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800 ring-1 ring-emerald-200'
                              : 'rounded-full bg-muted px-2.5 py-0.5 font-mono text-[11px] font-medium text-foreground'
                          }
                        >
                          {formatInr(alloc.allocatedPaise)} →{' '}
                          {alloc.kind === 'CREDIT'
                            ? 'Credit Wallet'
                            : (alloc.sessionTitle ?? 'Session Share')}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {creditTransactions.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-semibold text-foreground">
            Credit Wallet Activity ({creditTransactions.length})
          </h2>

          <div className="divide-y divide-border rounded-2xl border border-border bg-card shadow-xs">
            {creditTransactions.map((tx) => (
              <div
                key={tx.id}
                className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-medium text-foreground">
                    {tx.reason}
                    {tx.sessionTitle ? ` · ${tx.sessionTitle}` : ''}
                  </p>
                  <p className="text-muted-foreground">{formatIstDateTime(tx.createdAt)}</p>
                </div>
                <span
                  className={`font-mono text-sm font-semibold ${
                    tx.deltaPaise > 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  {tx.deltaPaise > 0 ? '+' : ''}
                  {formatInr(tx.deltaPaise)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {showRecordDialog && (
        <RecordPaymentDialog
          playerId={player.id}
          playerName={player.name}
          sessionShareId={null}
          sessionTitle="Oldest unpaid shares (FIFO) + Credit Wallet"
          defaultAmountPaise={summary.totalOutstandingPaise}
          onClose={() => setShowRecordDialog(false)}
        />
      )}

      {reverseTarget && (
        <ReversePaymentDialog
          paymentId={reverseTarget.id}
          playerName={player.name}
          amountPaise={reverseTarget.amountPaise}
          mode={reverseTarget.mode}
          onClose={() => setReverseTarget(null)}
        />
      )}
    </div>
  );
}
