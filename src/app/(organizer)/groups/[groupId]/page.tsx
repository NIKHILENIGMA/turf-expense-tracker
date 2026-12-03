'use client';

import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Loader2,
  Plus,
  RefreshCw,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { type FormEvent, useId, useState } from 'react';
import { PlayerRoster } from '@/components/organizer/player-roster';
import { Button } from '@/components/ui/button';
import { CreateSessionInputSchema, type SessionStatusDto } from '@/contracts/sessions';
import { formatInr } from '@/domain/money';
import { isApiClientError } from '@/lib/api-client';
import { useGroupsQuery } from '@/lib/queries/groups';
import { useGroupQueueQuery } from '@/lib/queries/payments';
import { useCreateSessionMutation, useGroupSessionsQuery } from '@/lib/queries/sessions';

function getTodayIstDate(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

function formatStatusLabel(status: SessionStatusDto): string {
  switch (status) {
    case 'DRAFT':
      return 'Draft';
    case 'PUBLISHED':
      return 'Published';
    case 'SETTLED':
      return 'Settled';
  }
}

function SessionsSkeleton() {
  return (
    <div className="space-y-2.5" aria-busy="true">
      {['session-sk-1', 'session-sk-2'].map((key) => (
        <div
          key={key}
          className="flex items-center justify-between rounded-xl border border-border bg-card p-4"
        >
          <div className="space-y-2">
            <div className="h-4 w-44 animate-pulse rounded bg-muted" />
            <div className="h-3 w-32 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-5 w-16 animate-pulse rounded bg-muted" />
        </div>
      ))}
    </div>
  );
}

export default function GroupDetailPage() {
  const params = useParams<{ groupId: string }>();
  const router = useRouter();
  const groupId = params.groupId ?? '';

  const groupsQuery = useGroupsQuery();
  const sessionsQuery = useGroupSessionsQuery(groupId);
  const queueQuery = useGroupQueueQuery(groupId);
  const createSession = useCreateSessionMutation(groupId);

  const titleId = useId();
  const dateId = useId();
  const timeId = useId();
  const durationId = useId();

  const [showNewSession, setShowNewSession] = useState(false);
  const [title, setTitle] = useState('Sunday Turf Session');
  const [sessionDate, setSessionDate] = useState(getTodayIstDate);
  const [startTime, setStartTime] = useState('07:00');
  const [durationMin, setDurationMin] = useState('120');
  const [formError, setFormError] = useState<string | null>(null);

  const activeGroup = groupsQuery.data?.find((item) => item.id === groupId);
  const sessions = sessionsQuery.data ?? [];

  async function handleCreateSession(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const payload = {
      title,
      sessionDate,
      startTime,
      durationMin: Number(durationMin),
    };

    const parsed = CreateSessionInputSchema.safeParse(payload);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Please check the session details');
      return;
    }

    try {
      const created = await createSession.mutateAsync(payload);
      setShowNewSession(false);
      router.push(`/sessions/${created.id}`);
    } catch (error) {
      setFormError(
        isApiClientError(error) ? error.message : 'Could not create session. Please try again.',
      );
    }
  }

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Link
          href="/groups"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Groups
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              {activeGroup?.name ?? 'Group Overview'}
            </h1>
            {activeGroup ? (
              <p className="text-xs text-muted-foreground">
                Default student share: {Math.round(activeGroup.defaultStudentWeightBp / 100)}%
              </p>
            ) : null}
          </div>

          {!showNewSession ? (
            <Button type="button" onClick={() => setShowNewSession(true)}>
              <Plus className="size-4" />
              New Session
            </Button>
          ) : null}
        </div>
      </div>

      <Link
        href={`/groups/${groupId}/queue`}
        className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs transition-colors hover:border-foreground/25 hover:bg-accent/40"
      >
        <div className="flex items-center gap-3">
          <div
            className={
              (queueQuery.data?.pendingCount ?? 0) > 0
                ? 'flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-100 text-amber-800'
                : 'flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground'
            }
          >
            <ClipboardCheck className="size-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-foreground">Verification Queue</p>
            <p className="text-xs text-muted-foreground">
              {(queueQuery.data?.pendingCount ?? 0) > 0
                ? `${queueQuery.data?.pendingCount} pending ${queueQuery.data?.pendingCount === 1 ? 'claim' : 'claims'} (${formatInr(queueQuery.data?.totalClaimedPaise ?? 0)}) awaiting approval`
                : 'Review and approve player payment claims'}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={
              (queueQuery.data?.pendingCount ?? 0) > 0
                ? 'rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900'
                : 'rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground'
            }
          >
            {queueQuery.isLoading ? '…' : `${queueQuery.data?.pendingCount ?? 0} pending`}
          </span>
          <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
        </div>
      </Link>

      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-foreground">Recent Sessions</h2>
            <p className="text-xs text-muted-foreground">
              Build itemized turf bills and track player attendance.
            </p>
          </div>
        </div>

        {showNewSession ? (
          <form
            onSubmit={handleCreateSession}
            noValidate
            className="space-y-4 rounded-xl border border-border bg-card p-4 shadow-sm"
          >
            <h3 className="text-sm font-semibold text-foreground">Start a draft session</h3>

            {formError ? (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                <span>{formError}</span>
              </div>
            ) : null}

            <div className="space-y-1">
              <label htmlFor={titleId} className="block text-xs font-medium text-foreground">
                Session title
              </label>
              <input
                id={titleId}
                type="text"
                value={title}
                disabled={createSession.isPending}
                onChange={(event) => setTitle(event.target.value)}
                placeholder="e.g. Sunday Morning Turf"
                className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor={dateId} className="block text-xs font-medium text-foreground">
                  Date
                </label>
                <input
                  id={dateId}
                  type="date"
                  value={sessionDate}
                  disabled={createSession.isPending}
                  onChange={(event) => setSessionDate(event.target.value)}
                  className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={timeId} className="block text-xs font-medium text-foreground">
                  Start time
                </label>
                <input
                  id={timeId}
                  type="time"
                  value={startTime}
                  disabled={createSession.isPending}
                  onChange={(event) => setStartTime(event.target.value)}
                  className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </div>

              <div className="space-y-1">
                <label htmlFor={durationId} className="block text-xs font-medium text-foreground">
                  Duration (min)
                </label>
                <input
                  id={durationId}
                  type="number"
                  min={30}
                  max={480}
                  step={30}
                  value={durationMin}
                  disabled={createSession.isPending}
                  onChange={(event) => setDurationMin(event.target.value)}
                  className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={createSession.isPending}
                onClick={() => setShowNewSession(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={createSession.isPending}>
                {createSession.isPending ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Creating…
                  </>
                ) : (
                  'Create Draft & Add Expenses'
                )}
              </Button>
            </div>
          </form>
        ) : null}

        {sessionsQuery.isLoading ? (
          <SessionsSkeleton />
        ) : sessionsQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <div>
                <p className="font-medium">Could not load sessions</p>
                <p className="text-xs opacity-90">{sessionsQuery.error.message}</p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => sessionsQuery.refetch()}
              disabled={sessionsQuery.isFetching}
            >
              <RefreshCw className={`size-3.5 ${sessionsQuery.isFetching ? 'animate-spin' : ''}`} />
              Retry
            </Button>
          </div>
        ) : sessions.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-5 py-10 text-center">
            <Calendar className="mb-2 size-7 text-muted-foreground" />
            <p className="text-sm font-medium text-foreground">No turf sessions yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Start a draft session to log turf slot, water, and ball costs.
            </p>
            {!showNewSession ? (
              <Button
                type="button"
                size="sm"
                className="mt-4"
                onClick={() => setShowNewSession(true)}
              >
                <Plus className="size-3.5" />
                New Session
              </Button>
            ) : null}
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((session) => (
              <Link
                key={session.id}
                href={`/sessions/${session.id}`}
                className="group flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3.5 shadow-xs transition-colors hover:border-foreground/25 hover:bg-accent/40"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-semibold text-foreground">
                      {session.title}
                    </span>
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {formatStatusLabel(session.status)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="size-3" />
                      {session.sessionDate}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="size-3" />
                      {session.startTime.slice(0, 5)} · {session.durationMin}m
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3" />
                      {session.attendeeCount}{' '}
                      {session.attendeeCount === 1 ? 'attendee' : 'attendees'}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-foreground">
                    {formatInr(session.totalPaise)}
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      <PlayerRoster groupId={groupId} />
    </div>
  );
}
