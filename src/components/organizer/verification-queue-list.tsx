'use client';

import {
  AlertCircle,
  Banknote,
  Calendar,
  CheckCircle2,
  Clock3,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  Smartphone,
} from 'lucide-react';
import Link from 'next/link';
import { ClaimReviewActions } from '@/components/organizer/claim-review-actions';
import { Button } from '@/components/ui/button';
import { formatInr } from '@/domain/money';
import { useGroupQueueQuery } from '@/lib/queries/payments';

export type VerificationQueueListProps = {
  groupId: string;
};

function formatClaimedAtIst(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return isoTimestamp;
  }
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(date);
}

function QueueSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <div className="h-16 animate-pulse rounded-xl border border-border bg-card" />
      {['queue-sk-1', 'queue-sk-2'].map((key) => (
        <div key={key} className="space-y-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex items-center justify-between">
            <div className="h-5 w-36 animate-pulse rounded bg-muted" />
            <div className="h-5 w-20 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-4 w-56 animate-pulse rounded bg-muted" />
          <div className="flex gap-2">
            <div className="h-8 w-28 animate-pulse rounded-lg bg-muted" />
            <div className="h-8 w-24 animate-pulse rounded-lg bg-muted" />
            <div className="h-8 w-20 animate-pulse rounded-lg bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Organizer group-level verification queue polling every 30s while visible,
 * displaying expected vs. claimed amounts and inline Approve / Edit / Reject controls.
 */
export function VerificationQueueList({ groupId }: VerificationQueueListProps) {
  const queueQuery = useGroupQueueQuery(groupId);

  if (queueQuery.isLoading) {
    return <QueueSkeleton />;
  }

  if (queueQuery.isError || !queueQuery.data) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div>
            <p className="font-medium">Could not load verification queue</p>
            <p className="text-xs opacity-90">
              {queueQuery.error?.message ?? 'Unexpected error loading pending claims'}
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            void queueQuery.refetch();
          }}
          disabled={queueQuery.isFetching}
        >
          <RefreshCw className={`size-3.5 ${queueQuery.isFetching ? 'animate-spin' : ''}`} />
          <span>Retry</span>
        </Button>
      </div>
    );
  }

  const queue = queueQuery.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
          <span className="font-semibold text-foreground">
            {queue.pendingCount} pending {queue.pendingCount === 1 ? 'claim' : 'claims'}
          </span>
          <span className="text-muted-foreground">
            Total claimed:{' '}
            <strong className="font-mono text-foreground">
              {formatInr(queue.totalClaimedPaise)}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span
              className={
                queueQuery.isFetching
                  ? 'size-2 animate-pulse rounded-full bg-emerald-500'
                  : 'size-2 rounded-full bg-emerald-500'
              }
            />
            <span>{queueQuery.isFetching ? 'Refreshing…' : 'Live · 30s'}</span>
          </span>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={queueQuery.isFetching}
          onClick={() => {
            void queueQuery.refetch();
          }}
        >
          <RefreshCw className={`size-3.5 ${queueQuery.isFetching ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </Button>
      </div>

      {queue.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <CheckCircle2 className="mb-2.5 size-9 text-emerald-600" />
          <h2 className="text-base font-semibold text-foreground">
            All caught up — no pending payment claims
          </h2>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            When players tap &ldquo;I&apos;ve Paid&rdquo; on a shared session link, their claims
            appear here for one-tap verification.
          </p>
          <Link
            href={`/groups/${groupId}`}
            className="mt-4 inline-flex h-9 items-center justify-center rounded-lg border border-border bg-background px-4 text-xs font-medium text-foreground transition-colors hover:bg-muted"
          >
            Back to {queue.groupName}
          </Link>
        </div>
      ) : (
        <ul className="space-y-3">
          {queue.items.map((item) => {
            const diffPaise = item.claimedAmountPaise - item.expectedNetDuePaise;
            const isShort = diffPaise < 0;
            const isOver = diffPaise > 0;

            return (
              <li
                key={item.paymentId}
                className="space-y-3.5 rounded-2xl border border-border bg-card p-4 shadow-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-semibold text-foreground">
                        {item.playerName}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {item.mode === 'UPI' ? (
                          <Smartphone className="size-3" />
                        ) : (
                          <Banknote className="size-3" />
                        )}
                        <span>{item.mode}</span>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <Link
                        href={`/sessions/${item.sessionId}`}
                        className="inline-flex items-center gap-1 font-medium text-foreground hover:underline"
                      >
                        <span>{item.sessionTitle}</span>
                        <ExternalLink className="size-3" />
                      </Link>
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="size-3" />
                        <span>{item.sessionDate}</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="size-3" />
                        <span>Claimed {formatClaimedAtIst(item.claimedAt)}</span>
                      </span>
                    </div>
                  </div>

                  <div className="text-right">
                    <p className="font-mono text-lg font-bold text-foreground">
                      {formatInr(item.claimedAmountPaise)}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Expected due:{' '}
                      <span className="font-mono font-medium text-foreground">
                        {formatInr(item.expectedNetDuePaise)}
                      </span>
                    </p>
                  </div>
                </div>

                {(isShort || isOver) && (
                  <div
                    className={
                      isShort
                        ? 'rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs text-amber-900'
                        : 'rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs text-sky-900'
                    }
                  >
                    {isShort
                      ? `Partial claim: ${formatInr(Math.abs(diffPaise))} less than remaining due.`
                      : `Overpayment claim: ${formatInr(diffPaise)} above remaining due (extra recorded as surplus).`}
                  </div>
                )}

                {item.note && (
                  <div className="flex items-start gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
                    <MessageSquare className="mt-0.5 size-3.5 shrink-0" />
                    <span className="text-foreground">&ldquo;{item.note}&rdquo;</span>
                  </div>
                )}

                <ClaimReviewActions
                  paymentId={item.paymentId}
                  claimedAmountPaise={item.claimedAmountPaise}
                  expectedNetDuePaise={item.expectedNetDuePaise}
                />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
