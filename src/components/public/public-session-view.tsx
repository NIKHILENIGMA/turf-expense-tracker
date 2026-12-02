'use client';

import { AlertTriangle, CheckCircle2, RefreshCw, Sparkles, UserCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PayClaimSheet } from '@/components/public/pay-claim-sheet';
import { PublicAttendeeList } from '@/components/public/public-attendee-list';
import { PublicSessionHeader } from '@/components/public/public-session-header';
import { Button } from '@/components/ui/button';
import type { PublicSessionDto, PublicShareDto } from '@/contracts/public-session';
import { formatInr } from '@/domain/money';
import {
  getRememberedShareId,
  setRememberedShareId,
  usePublicSessionQuery,
} from '@/lib/queries/public-session';

export type PublicSessionViewProps = {
  initialData: PublicSessionDto;
};

/**
 * Interactive client shell for `/s/[slug]` hydrated from SSR `initialData`:
 * polls every 15s while visible, remembers the player's share in `localStorage`,
 * and coordinates the header, attendee list, and `<PayClaimSheet>`.
 */
export function PublicSessionView({ initialData }: PublicSessionViewProps) {
  const {
    data: session = initialData,
    isFetching,
    isError,
    refetch,
  } = usePublicSessionQuery(initialData.slug, initialData);

  const [rememberedShareId, setRememberedShareIdState] = useState<string | null>(null);
  const [selectedShareId, setSelectedShareId] = useState<string | null>(null);

  useEffect(() => {
    setRememberedShareIdState(getRememberedShareId(initialData.slug));
  }, [initialData.slug]);

  const rememberedShare = useMemo(
    () => session.shares.find((share) => share.id === rememberedShareId) ?? null,
    [session.shares, rememberedShareId],
  );

  const selectedShare = useMemo(
    () => session.shares.find((share) => share.id === selectedShareId) ?? null,
    [session.shares, selectedShareId],
  );

  function handleSelectShare(share: PublicShareDto) {
    setSelectedShareId(share.id);
  }

  function handleRememberChange(shareId: string, remember: boolean) {
    if (remember) {
      setRememberedShareId(session.slug, shareId);
      setRememberedShareIdState(shareId);
    } else if (rememberedShareId === shareId) {
      setRememberedShareId(session.slug, null);
      setRememberedShareIdState(null);
    }
  }

  function handleForgetRemembered() {
    setRememberedShareId(session.slug, null);
    setRememberedShareIdState(null);
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={
                isFetching
                  ? 'size-2 animate-pulse rounded-full bg-emerald-500'
                  : 'size-2 rounded-full bg-emerald-500'
              }
            />
            <span>{isFetching ? 'Refreshing...' : 'Live updates every 15s'}</span>
          </span>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              void refetch();
            }}
            disabled={isFetching}
          >
            <RefreshCw className={isFetching ? 'size-3.5 animate-spin' : 'size-3.5'} />
            <span>Refresh</span>
          </Button>
        </div>

        {isError && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950">
            <span className="inline-flex items-center gap-2">
              <AlertTriangle className="size-4 shrink-0 text-amber-600" />
              <span>Could not refresh live status. Showing last known data.</span>
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                void refetch();
              }}
            >
              Retry
            </Button>
          </div>
        )}

        {session.status === 'SETTLED' && (
          <div className="flex items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
            <Sparkles className="size-4 shrink-0 text-emerald-600" />
            <p className="font-medium">
              All shares for this turf session are settled! Thanks everyone.
            </p>
          </div>
        )}

        {rememberedShare && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
            <div className="min-w-0 space-y-0.5">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-800">
                <UserCheck className="size-3.5" />
                <span>Welcome back, {rememberedShare.playerName}</span>
              </p>
              <p className="text-xs text-emerald-900">
                {rememberedShare.status === 'SETTLED' ? (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <CheckCircle2 className="size-3.5 text-emerald-600" />
                    Your share ({formatInr(rememberedShare.sharePaise)}) is settled.
                  </span>
                ) : rememberedShare.status === 'PENDING_VERIFICATION' ? (
                  <>
                    Claim of{' '}
                    <strong>
                      {formatInr(
                        rememberedShare.pendingClaim?.amountPaise ?? rememberedShare.netDuePaise,
                      )}
                    </strong>{' '}
                    is awaiting organizer verification.
                  </>
                ) : (
                  <>
                    Your net due is <strong>{formatInr(rememberedShare.netDuePaise)}</strong>.
                  </>
                )}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {rememberedShare.status !== 'SETTLED' && (
                <Button type="button" size="sm" onClick={() => handleSelectShare(rememberedShare)}>
                  {rememberedShare.status === 'PENDING_VERIFICATION' ? 'Update claim' : 'Pay now'}
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={handleForgetRemembered}
                className="text-emerald-900 hover:bg-emerald-100"
              >
                Not you?
              </Button>
            </div>
          </div>
        )}

        <PublicSessionHeader session={session} />

        <PublicAttendeeList
          shares={session.shares}
          rememberedShareId={rememberedShareId}
          onSelectShare={handleSelectShare}
        />
      </div>

      {selectedShare && selectedShare.status !== 'SETTLED' && (
        <PayClaimSheet
          key={selectedShare.id}
          session={session}
          share={selectedShare}
          isRemembered={rememberedShareId === selectedShare.id}
          onRememberChange={handleRememberChange}
          onClose={() => setSelectedShareId(null)}
        />
      )}
    </main>
  );
}
