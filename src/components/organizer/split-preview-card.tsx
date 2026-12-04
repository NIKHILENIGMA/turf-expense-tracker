'use client';

import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  Loader2,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { DraftAttendeeRow } from '@/components/organizer/attendee-picker';
import { Button } from '@/components/ui/button';
import type { PlayerDto, PlayerTierDto } from '@/contracts/players';
import { computeCreditApplication } from '@/domain/allocation';
import { formatInr, rupeesToPaise } from '@/domain/money';
import {
  calculateWeightedSplit,
  type SplitAttendeeInput,
  type SplitCalculationResult,
  SplitError,
} from '@/domain/split';

export type SplitPreviewCardProps = {
  totalPaise: number;
  studentWeightBp: number;
  attendees: readonly DraftAttendeeRow[];
  players: readonly PlayerDto[];
  isPublishing: boolean;
  publishError: string | null;
  onPublish: (options: { allowUnrecoveredGap: boolean }) => void;
};

type PreviewEvaluation =
  | { kind: 'empty'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; result: SplitCalculationResult };

function formatTierLabel(tier: PlayerTierDto, studentWeightBp: number): string {
  if (tier === 'FULL') return 'Full';
  if (tier === 'STUDENT') return `Student (${Math.round(studentWeightBp / 100)}%)`;
  return 'Custom';
}

/**
 * Live instant weighted-split preview card powered by the pure domain engine
 * (`calculateWeightedSplit`), displaying per-player shares, exact paise conservation,
 * `CUSTOM > Total` errors, unrecovered-gap confirmation, and the Verify & Publish CTA.
 */
export function SplitPreviewCard({
  totalPaise,
  studentWeightBp,
  attendees,
  players,
  isPublishing,
  publishError,
  onPublish,
}: SplitPreviewCardProps) {
  const confirmGapId = useId();
  const [confirmedGapPaise, setConfirmedGapPaise] = useState<number | null>(null);

  const playerMap = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  const evaluation: PreviewEvaluation = useMemo(() => {
    if (totalPaise <= 0 || attendees.length === 0) {
      return {
        kind: 'empty',
        message: 'Add expenses and attendees to preview shares.',
      };
    }

    const mapped: SplitAttendeeInput[] = [];
    for (const row of attendees) {
      if (row.tier === 'CUSTOM') {
        const parsedRupees = Number(row.customRupees);
        if (!row.customRupees.trim() || !Number.isFinite(parsedRupees) || parsedRupees <= 0) {
          const name = playerMap.get(row.playerId)?.name ?? 'Custom attendee';
          return {
            kind: 'error',
            message: `${name}: enter a custom fixed amount greater than ₹0 to preview shares.`,
          };
        }
        mapped.push({
          playerId: row.playerId,
          tier: 'CUSTOM',
          customPaise: rupeesToPaise(parsedRupees),
        });
      } else {
        mapped.push({
          playerId: row.playerId,
          tier: row.tier,
          customPaise: null,
        });
      }
    }

    try {
      const result = calculateWeightedSplit({
        totalPaise,
        studentWeightBp,
        attendees: mapped,
      });
      return { kind: 'ready', result };
    } catch (error) {
      if (error instanceof SplitError) {
        return { kind: 'error', message: error.message };
      }
      return { kind: 'error', message: 'Could not compute split preview.' };
    }
  }, [attendees, playerMap, studentWeightBp, totalPaise]);

  const unrecoveredPaise = evaluation.kind === 'ready' ? evaluation.result.unrecoveredPaise : 0;
  const confirmUnrecoveredGap = unrecoveredPaise > 0 && confirmedGapPaise === unrecoveredPaise;

  const orderedShares = useMemo(() => {
    if (evaluation.kind !== 'ready') {
      return [];
    }
    return evaluation.result.shares
      .map((share) => {
        const player = playerMap.get(share.playerId);
        const isOrganizer = player?.isOrganizer ?? false;
        const credit = computeCreditApplication({
          availableCreditPaise: player?.creditBalancePaise ?? 0,
          sharePaise: share.sharePaise,
          isOrganizer,
        });
        return {
          ...share,
          playerName: player?.name ?? 'Player',
          isOrganizer,
          creditAppliedPaise: credit.creditAppliedPaise,
          netDuePaise: credit.netDuePaise,
        };
      })
      .sort((a, b) => {
        if (a.isOrganizer !== b.isOrganizer) {
          return a.isOrganizer ? -1 : 1;
        }
        return a.playerName.localeCompare(b.playerName);
      });
  }, [evaluation, playerMap]);

  const canClickPublish =
    evaluation.kind === 'ready' &&
    !isPublishing &&
    (unrecoveredPaise === 0 || confirmUnrecoveredGap);

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="size-4 text-primary" />
          <h2 className="text-base font-semibold text-foreground">Live Split Preview</h2>
        </div>

        {evaluation.kind === 'ready' ? (
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-mono text-xs font-medium ${
              unrecoveredPaise === 0
                ? 'bg-primary/10 text-primary'
                : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
            }`}
          >
            <CheckCircle2 className="size-3.5" />
            Shares sum = {formatInr(evaluation.result.allocatedTotalPaise)}
          </span>
        ) : null}
      </div>

      {evaluation.kind === 'empty' ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
          {evaluation.message}
        </div>
      ) : null}

      {evaluation.kind === 'error' ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{evaluation.message}</span>
        </div>
      ) : null}

      {evaluation.kind === 'ready' ? (
        <>
          <div className="divide-y divide-border rounded-xl border border-border bg-background">
            {orderedShares.map((share) => (
              <div
                key={share.playerId}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-sm font-medium text-foreground">
                      {share.playerName}
                    </span>
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {formatTierLabel(share.tier, studentWeightBp)}
                    </span>
                    {share.isOrganizer ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                        <ShieldCheck className="size-3" />
                        Self · Settled
                      </span>
                    ) : share.creditAppliedPaise > 0 ? (
                      <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-emerald-800">
                        Credit -{formatInr(share.creditAppliedPaise)} →{' '}
                        {share.netDuePaise === 0
                          ? 'Settled'
                          : `Net ${formatInr(share.netDuePaise)}`}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    {formatInr(share.sharePaise)}
                  </span>
                  {share.creditAppliedPaise > 0 && (
                    <p className="font-mono text-[11px] font-medium text-emerald-700">
                      Net {formatInr(share.netDuePaise)}
                    </p>
                  )}
                </div>
              </div>
            ))}
          </div>

          {unrecoveredPaise > 0 ? (
            <div className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-amber-900 dark:text-amber-200">
              <div className="flex items-start gap-2 text-xs">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <div>
                  <p className="font-semibold">Unrecovered {formatInr(unrecoveredPaise)}</p>
                  <p className="mt-0.5 opacity-90">
                    {evaluation.result.warnings[0]?.message ??
                      `Fixed custom shares leave ${formatInr(unrecoveredPaise)} unrecovered out of ${formatInr(totalPaise)}.`}
                  </p>
                </div>
              </div>

              <label
                htmlFor={confirmGapId}
                className="flex cursor-pointer items-center gap-2 text-xs font-medium"
              >
                <input
                  id={confirmGapId}
                  type="checkbox"
                  checked={confirmUnrecoveredGap}
                  disabled={isPublishing}
                  onChange={(event) =>
                    setConfirmedGapPaise(event.target.checked ? unrecoveredPaise : null)
                  }
                  className="size-4 rounded border-amber-600 accent-amber-600"
                />
                <span>Publish anyway with {formatInr(unrecoveredPaise)} unrecovered gap</span>
              </label>
            </div>
          ) : null}

          {publishError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{publishError}</span>
            </div>
          ) : null}

          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground">
              Saves pending draft edits, verifies shares on the server, and generates a shareable
              link.
            </p>
            <Button
              type="button"
              size="lg"
              disabled={!canClickPublish}
              onClick={() =>
                onPublish({
                  allowUnrecoveredGap: unrecoveredPaise > 0 && confirmUnrecoveredGap,
                })
              }
            >
              {isPublishing ? (
                <>
                  <Loader2 className="size-4 animate-spin" />
                  Publishing…
                </>
              ) : (
                <>
                  <Send className="size-4" />
                  Verify &amp; Publish
                </>
              )}
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
