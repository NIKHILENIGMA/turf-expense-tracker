'use client';

import { CheckCircle2, Clock3, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import type { PublicShareDto } from '@/contracts/public-session';
import { formatInr } from '@/domain/money';

export type PublicAttendeeListProps = {
  shares: readonly PublicShareDto[];
  rememberedShareId: string | null;
  onSelectShare: (share: PublicShareDto) => void;
};

const TIER_LABELS: Record<PublicShareDto['tier'], string> = {
  FULL: 'Full',
  STUDENT: 'Student',
  CUSTOM: 'Custom',
};

function renderStatusBadge(share: PublicShareDto) {
  if (share.status === 'SETTLED') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
        <CheckCircle2 className="size-3" />
        <span>Settled</span>
      </span>
    );
  }

  if (share.status === 'PENDING_VERIFICATION') {
    const claimedLabel = share.pendingClaim
      ? `Pending ${formatInr(share.pendingClaim.amountPaise)}`
      : 'Pending verification';
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
        <Clock3 className="size-3" />
        <span>{claimedLabel}</span>
      </span>
    );
  }

  if (share.status === 'PARTIAL') {
    return (
      <span className="inline-flex items-center rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
        Partial
      </span>
    );
  }

  return (
    <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800">
      Unpaid
    </span>
  );
}

/**
 * Renders the searchable, mobile-first attendee share list for `/s/[slug]` with
 * clear per-player status pills and pay / update-claim actions.
 */
export function PublicAttendeeList({
  shares,
  rememberedShareId,
  onSelectShare,
}: PublicAttendeeListProps) {
  const [query, setQuery] = useState('');
  const showSearch = shares.length > 6;

  const filteredShares = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return shares;
    }
    return shares.filter((share) => share.playerName.toLowerCase().includes(trimmed));
  }, [shares, query]);

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">Who Owes What ({shares.length})</h2>
        <p className="text-xs text-muted-foreground">Tap your name to pay</p>
      </div>

      {showSearch && (
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find your name..."
            aria-label="Search players by name"
            className="h-10 w-full rounded-xl border border-border bg-background pr-9 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          {query.length > 0 && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>
      )}

      {filteredShares.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-card p-6 text-center">
          <p className="text-sm text-muted-foreground">
            No players match{' '}
            <span className="font-medium text-foreground">&ldquo;{query}&rdquo;</span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => setQuery('')}
          >
            Clear Search
          </Button>
        </div>
      ) : (
        <ul className="space-y-2.5">
          {filteredShares.map((share) => {
            const isRemembered = rememberedShareId === share.id;
            const isSettled = share.status === 'SETTLED';
            const isPending = share.status === 'PENDING_VERIFICATION';
            const actionLabel = isSettled ? 'Settled' : isPending ? 'Update claim' : 'Pay';

            const cardContent = (
              <>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {share.playerName}
                    </span>
                    {isRemembered && (
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        You
                      </span>
                    )}
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {TIER_LABELS[share.tier]}
                    </span>
                    {share.isOrganizer && (
                      <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-800">
                        Organizer
                      </span>
                    )}
                    {share.isGuest && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">
                        Guest
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {renderStatusBadge(share)}
                    <span className="text-xs text-muted-foreground">
                      Share {formatInr(share.sharePaise)}
                      {share.paidPaise + share.creditAppliedPaise > 0 && !share.isOrganizer && (
                        <> · Covered {formatInr(share.paidPaise + share.creditAppliedPaise)}</>
                      )}
                    </span>
                  </div>

                  {share.lastRejectedReason && (
                    <p className="text-xs font-medium text-rose-700">
                      Last claim rejected: &ldquo;{share.lastRejectedReason}&rdquo;
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <span className="text-sm font-bold text-foreground">
                    {isSettled ? formatInr(share.sharePaise) : formatInr(share.netDuePaise)}
                  </span>
                  <span
                    className={
                      isSettled
                        ? 'text-xs font-medium text-emerald-700'
                        : isPending
                          ? 'rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900'
                          : 'rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white'
                    }
                  >
                    {actionLabel}
                  </span>
                </div>
              </>
            );

            return (
              <li key={share.id}>
                {isSettled ? (
                  <div
                    className={
                      isRemembered
                        ? 'flex items-center justify-between gap-3 rounded-xl border border-emerald-300 bg-emerald-50/40 p-3.5'
                        : 'flex items-center justify-between gap-3 rounded-xl border border-border bg-card/70 p-3.5'
                    }
                  >
                    {cardContent}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => onSelectShare(share)}
                    className={
                      isRemembered
                        ? 'flex w-full items-center justify-between gap-3 rounded-xl border-2 border-emerald-500 bg-card p-3.5 text-left shadow-xs transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600'
                        : 'flex w-full items-center justify-between gap-3 rounded-xl border border-border bg-card p-3.5 text-left shadow-xs transition-colors hover:border-emerald-300 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600'
                    }
                  >
                    {cardContent}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
