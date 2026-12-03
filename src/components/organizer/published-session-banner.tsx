'use client';

import {
  Banknote,
  Check,
  CheckCircle2,
  Clock3,
  Copy,
  Link2,
  MessageSquare,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ClaimReviewActions } from '@/components/organizer/claim-review-actions';
import { RecordPaymentDialog } from '@/components/organizer/record-payment-dialog';
import { Button } from '@/components/ui/button';
import type { SessionDetailDto, SessionShareDto, ShareStatusDto } from '@/contracts/sessions';
import { formatInr } from '@/domain/money';
import { calculateRecoverySummary, computeNetDuePaise } from '@/domain/share-status';

export type PublishedSessionBannerProps = {
  session: SessionDetailDto;
};

function formatShareStatusLabel(status: ShareStatusDto, isOrganizer: boolean): string {
  if (isOrganizer) return 'Self · Settled';
  switch (status) {
    case 'SETTLED':
      return 'Settled';
    case 'PENDING_VERIFICATION':
      return 'Pending Verification';
    case 'PARTIAL':
      return 'Partial';
    case 'UNPAID':
      return 'Unpaid';
  }
}

function getShareStatusClasses(status: ShareStatusDto): string {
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

/**
 * Displays the published/settled session banner, copyable `/s/[slug]` player payment link,
 * live recovery summary, and per-share organizer verification / direct payment controls.
 */
export function PublishedSessionBanner({ session }: PublishedSessionBannerProps) {
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState(false);
  const [copyFallback, setCopyFallback] = useState(false);
  const [recordTargetShareId, setRecordTargetShareId] = useState<string | null>(null);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const relativePath = session.publicSlug ? `/s/${session.publicSlug}` : null;
  const shareUrl = relativePath ? `${origin}${relativePath}` : null;

  const allocatedTotalPaise = session.shares.reduce((sum, share) => sum + share.sharePaise, 0);

  const recovery = useMemo(
    () =>
      calculateRecoverySummary(
        session.shares.map((share) => ({
          sharePaise: share.sharePaise,
          creditAppliedPaise: share.creditAppliedPaise,
          paidPaise: share.paidPaise,
          isOrganizer: share.isOrganizer,
          pendingClaimPaise: share.pendingClaim?.amountPaise ?? 0,
        })),
        session.totalPaise,
      ),
    [session.shares, session.totalPaise],
  );

  const recordTargetShare: SessionShareDto | null = useMemo(
    () => session.shares.find((share) => share.id === recordTargetShareId) ?? null,
    [session.shares, recordTargetShareId],
  );

  async function handleCopy() {
    if (!shareUrl) return;
    setCopyFallback(false);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopyFallback(true);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-primary/30 bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="size-5 text-primary" />
          <div>
            <h2 className="text-base font-semibold text-foreground">
              {session.status === 'SETTLED' ? 'Session Settled' : 'Session Published'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {session.status === 'SETTLED'
                ? 'All attendee shares are settled (100% recovered).'
                : 'Share the link below, approve player claims, or record cash payments inline.'}
            </p>
          </div>
        </div>

        <span
          className={
            session.status === 'SETTLED'
              ? 'rounded-full bg-emerald-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-emerald-800'
              : 'rounded-full bg-primary/10 px-2.5 py-0.5 font-mono text-xs font-semibold text-primary'
          }
        >
          {session.status}
        </span>
      </div>

      <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5">
        <div
          className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
          role="img"
          aria-label={`Recovery: ${recovery.confirmedPercent}% confirmed, ${recovery.pendingPercent}% pending`}
        >
          {recovery.confirmedPercent > 0 && (
            <div
              className="h-full bg-emerald-600 transition-all duration-300"
              style={{ width: `${recovery.confirmedPercent}%` }}
            />
          )}
          {recovery.pendingPercent > 0 && (
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${recovery.pendingPercent}%` }}
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-xs">
          <div>
            <p className="text-muted-foreground">Confirmed</p>
            <p className="font-mono font-semibold text-emerald-700">
              {formatInr(recovery.confirmedPaise)}
            </p>
          </div>
          <div className="text-center">
            <p className="text-muted-foreground">Pending</p>
            <p className="font-mono font-semibold text-amber-700">
              {formatInr(recovery.pendingPaise)}
            </p>
          </div>
          <div className="text-right">
            <p className="text-muted-foreground">Remaining</p>
            <p className="font-mono font-semibold text-foreground">
              {formatInr(recovery.remainingPaise)}
            </p>
          </div>
        </div>
      </div>

      {shareUrl ? (
        <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground">
            <Link2 className="size-3.5 text-primary" />
            <span>Shareable Player Link</span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              readOnly
              value={shareUrl}
              aria-label="Shareable public session link"
              onFocus={(event) => event.currentTarget.select()}
              className="h-9 flex-1 rounded-lg border border-input bg-background px-3 font-mono text-xs text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            />
            <Button type="button" variant="default" size="sm" onClick={handleCopy}>
              {copied ? (
                <>
                  <Check className="size-3.5" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="size-3.5" />
                  Copy Link
                </>
              )}
            </Button>
          </div>

          {copyFallback ? (
            <p className="text-xs text-muted-foreground">
              Clipboard access was blocked — select and copy the URL above manually.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">
            Finalized Shares ({session.shares.length})
            {recovery.remainingPaise > 0 && (
              <span className="ml-1.5 font-normal text-rose-700">
                · {recovery.unpaidCount + recovery.pendingCount} unsettled (
                {formatInr(recovery.remainingPaise)} remaining)
              </span>
            )}
          </span>
          <span className="font-mono font-medium text-foreground">
            Shares sum = {formatInr(allocatedTotalPaise)}
          </span>
        </div>

        <div className="divide-y divide-border rounded-xl border border-border bg-background">
          {session.shares.map((share) => {
            const netDuePaise = computeNetDuePaise({
              sharePaise: share.sharePaise,
              creditAppliedPaise: share.creditAppliedPaise,
              paidPaise: share.paidPaise,
              isOrganizer: share.isOrganizer,
            });
            const canRecordDirect =
              !share.isOrganizer &&
              (share.status === 'UNPAID' || share.status === 'PARTIAL') &&
              netDuePaise > 0;

            return (
              <div key={share.id} className="space-y-3 px-3.5 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/players/${share.playerId}`}
                        className="truncate text-sm font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                      >
                        {share.playerName}
                      </Link>
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                        {share.tier}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium ${getShareStatusClasses(share.status)}`}
                      >
                        {share.isOrganizer ? <ShieldCheck className="size-3" /> : null}
                        {formatShareStatusLabel(share.status, share.isOrganizer)}
                      </span>
                      <Link
                        href={`/players/${share.playerId}`}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                        aria-label={`View ledger for ${share.playerName}`}
                      >
                        <ReceiptText className="size-3" />
                        <span>Ledger</span>
                      </Link>
                    </div>

                    {!share.isOrganizer && (
                      <p className="text-xs text-muted-foreground">
                        {share.paidPaise + share.creditAppliedPaise > 0 ? (
                          <>
                            Paid{' '}
                            <strong className="font-mono text-emerald-700">
                              {formatInr(share.paidPaise + share.creditAppliedPaise)}
                            </strong>{' '}
                            of <span className="font-mono">{formatInr(share.sharePaise)}</span>
                            {share.creditAppliedPaise > 0 && (
                              <>
                                {' '}
                                (incl.{' '}
                                <span className="font-mono text-emerald-700">
                                  {formatInr(share.creditAppliedPaise)} credit
                                </span>
                                )
                              </>
                            )}
                          </>
                        ) : (
                          <>
                            Share <span className="font-mono">{formatInr(share.sharePaise)}</span>
                          </>
                        )}
                        {netDuePaise > 0 && (
                          <>
                            {' '}
                            ·{' '}
                            <strong className="font-mono text-rose-700">
                              {formatInr(netDuePaise)} unpaid
                            </strong>
                          </>
                        )}
                      </p>
                    )}

                    {share.lastRejectedReason && (
                      <p className="text-xs font-medium text-rose-700">
                        Last claim rejected: &ldquo;{share.lastRejectedReason}&rdquo;
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1.5">
                    {netDuePaise > 0 ? (
                      <div className="text-right">
                        <span className="font-mono text-sm font-bold text-rose-700">
                          {formatInr(netDuePaise)} due
                        </span>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          of {formatInr(share.sharePaise)}
                        </p>
                      </div>
                    ) : (
                      <span className="font-mono text-sm font-semibold text-emerald-700">
                        {formatInr(share.sharePaise)}
                      </span>
                    )}
                    {canRecordDirect && (
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => setRecordTargetShareId(share.id)}
                      >
                        <Banknote className="size-3.5" />
                        <span>Record Payment</span>
                      </Button>
                    )}
                  </div>
                </div>

                {share.pendingClaim && (
                  <div className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Clock3 className="size-3.5 text-amber-700" />
                        <span>
                          Pending claim: {formatInr(share.pendingClaim.amountPaise)} (
                          {share.pendingClaim.mode})
                        </span>
                      </span>
                      <span className="text-amber-800">
                        Expected due:{' '}
                        <strong className="font-mono">{formatInr(netDuePaise)}</strong>
                      </span>
                    </div>

                    {share.pendingClaim.note && (
                      <p className="flex items-start gap-1.5 text-xs text-amber-900">
                        <MessageSquare className="mt-0.5 size-3.5 shrink-0 text-amber-700" />
                        <span>&ldquo;{share.pendingClaim.note}&rdquo;</span>
                      </p>
                    )}

                    <ClaimReviewActions
                      paymentId={share.pendingClaim.id}
                      claimedAmountPaise={share.pendingClaim.amountPaise}
                      expectedNetDuePaise={netDuePaise}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {recordTargetShare && (
        <RecordPaymentDialog
          key={recordTargetShare.id}
          playerId={recordTargetShare.playerId}
          playerName={recordTargetShare.playerName}
          sessionShareId={recordTargetShare.id}
          sessionTitle={session.title}
          defaultAmountPaise={computeNetDuePaise({
            sharePaise: recordTargetShare.sharePaise,
            creditAppliedPaise: recordTargetShare.creditAppliedPaise,
            paidPaise: recordTargetShare.paidPaise,
            isOrganizer: recordTargetShare.isOrganizer,
          })}
          onClose={() => setRecordTargetShareId(null)}
        />
      )}
    </section>
  );
}
