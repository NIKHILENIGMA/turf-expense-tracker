'use client';

import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Receipt,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import type { PublicExpenseItemDto, PublicSessionDto } from '@/contracts/public-session';
import { formatInr } from '@/domain/money';

export type PublicSessionHeaderProps = {
  session: PublicSessionDto;
};

const CATEGORY_LABELS: Record<PublicExpenseItemDto['category'], string> = {
  TURF: 'Turf',
  WATER: 'Water',
  BALL: 'Ball',
  OTHER: 'Other',
};

function formatSessionDateIn(isoDate: string): string {
  const parts = isoDate.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];

  if (!year || !month || !day) {
    return isoDate;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcDate);
}

function formatStartTime12h(timeValue: string): string {
  const [rawHour, rawMinute] = timeValue.split(':');
  const hour = Number(rawHour);
  const minute = Number(rawMinute);

  if (!Number.isFinite(hour) || !Number.isFinite(minute)) {
    return timeValue;
  }

  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, '0')} ${period}`;
}

function formatDuration(durationMin: number): string {
  const hours = Math.floor(durationMin / 60);
  const minutes = durationMin % 60;
  if (hours === 0) {
    return `${minutes}m`;
  }
  if (minutes === 0) {
    return `${hours}h`;
  }
  return `${hours}h ${minutes}m`;
}

/**
 * Displays the public session hero metadata, dual-segment recovery progress bar
 * (confirmed green + pending claims amber), and expandable itemized expense breakdown.
 */
export function PublicSessionHeader({ session }: PublicSessionHeaderProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);

  const { recovery } = session;
  const isFullyRecovered = session.status === 'SETTLED' || recovery.remainingPaise === 0;
  const studentPercent = Math.round(session.studentWeightBp / 100);

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {session.groupName}
            </p>
            <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
              {session.title}
            </h1>
          </div>

          <span
            className={
              session.status === 'SETTLED'
                ? 'inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800'
                : 'inline-flex items-center rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-800'
            }
          >
            {session.status === 'SETTLED' && <CheckCircle2 className="size-3.5" />}
            <span>{session.status === 'SETTLED' ? 'Settled' : 'Open for Payments'}</span>
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="size-3.5" />
            <span>{formatSessionDateIn(session.sessionDate)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5" />
            <span>
              {formatStartTime12h(session.startTime)} · {formatDuration(session.durationMin)}
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Users className="size-3.5" />
            <span>
              {recovery.totalAttendeeCount}{' '}
              {recovery.totalAttendeeCount === 1 ? 'player' : 'players'} · Student {studentPercent}%
            </span>
          </span>
        </div>

        <div className="mt-5 space-y-2.5 rounded-xl border border-border bg-muted/30 p-3.5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-xs font-medium text-muted-foreground">Total Session Cost</p>
              <p className="text-2xl font-bold tracking-tight text-foreground">
                {formatInr(session.totalPaise)}
              </p>
            </div>
            <div className="text-right">
              {isFullyRecovered ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">
                  <CheckCircle2 className="size-3.5" />
                  <span>100% Recovered</span>
                </span>
              ) : (
                <p className="text-xs font-medium text-muted-foreground">
                  <span className="font-semibold text-emerald-700">
                    {recovery.confirmedPercent}% confirmed
                  </span>
                  {recovery.pendingPercent > 0 && (
                    <span className="text-amber-700"> · +{recovery.pendingPercent}% pending</span>
                  )}
                </p>
              )}
            </div>
          </div>

          <div
            className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={`Recovery progress: ${recovery.confirmedPercent}% confirmed, ${recovery.pendingPercent}% pending verification`}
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

          <div className="grid grid-cols-3 gap-2 pt-0.5 text-xs">
            <div>
              <p className="text-muted-foreground">Confirmed</p>
              <p className="font-semibold text-emerald-700">{formatInr(recovery.confirmedPaise)}</p>
            </div>
            <div className="text-center">
              <p className="text-muted-foreground">Pending</p>
              <p className="font-semibold text-amber-700">{formatInr(recovery.pendingPaise)}</p>
            </div>
            <div className="text-right">
              <p className="text-muted-foreground">Remaining</p>
              <p className="font-semibold text-foreground">{formatInr(recovery.remainingPaise)}</p>
            </div>
          </div>

          <p className="text-[11px] text-muted-foreground">
            {recovery.settledCount} settled · {recovery.pendingCount} awaiting verification ·{' '}
            {recovery.unpaidCount} unpaid
          </p>
        </div>

        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowBreakdown((prev) => !prev)}
            aria-expanded={showBreakdown}
            className="flex w-full items-center justify-between rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm font-medium text-foreground transition-colors hover:bg-muted/60"
          >
            <span className="inline-flex items-center gap-2">
              <Receipt className="size-4 text-muted-foreground" />
              <span>
                Expense Breakdown ({session.items.length}{' '}
                {session.items.length === 1 ? 'item' : 'items'})
              </span>
            </span>
            {showBreakdown ? (
              <ChevronUp className="size-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="size-4 text-muted-foreground" />
            )}
          </button>

          {showBreakdown && (
            <div className="mt-2 rounded-xl border border-border bg-background p-3.5">
              {session.items.length === 0 ? (
                <p className="text-center text-xs text-muted-foreground">No itemized expenses</p>
              ) : (
                <div className="space-y-2.5">
                  <ul className="divide-y divide-border">
                    {session.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex items-start justify-between gap-3 py-2 first:pt-0 last:pb-0"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              {CATEGORY_LABELS[item.category]}
                            </span>
                            <span className="truncate text-sm font-medium text-foreground">
                              {item.label}
                            </span>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            {formatInr(item.unitCostPaise)} × {item.quantity}
                          </p>
                        </div>
                        <span className="shrink-0 text-sm font-semibold text-foreground">
                          {formatInr(item.lineTotalPaise)}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div className="flex items-center justify-between border-t border-border pt-2.5 text-sm font-semibold">
                    <span>Total</span>
                    <span>{formatInr(session.totalPaise)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
