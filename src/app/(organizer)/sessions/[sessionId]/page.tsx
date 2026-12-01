'use client';

import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, RefreshCw, Save } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { AttendeePicker, type DraftAttendeeRow } from '@/components/organizer/attendee-picker';
import {
  computeDraftExpenseTotalPaise,
  type DraftExpenseRow,
  ExpenseBuilder,
} from '@/components/organizer/expense-builder';
import { PublishedSessionBanner } from '@/components/organizer/published-session-banner';
import { SplitPreviewCard } from '@/components/organizer/split-preview-card';
import { Button } from '@/components/ui/button';
import { STUDENT_WEIGHT_BP_MAX, STUDENT_WEIGHT_BP_MIN } from '@/contracts/groups';
import {
  type AttendeeInput,
  type ExpenseItemInput,
  type SessionDetailDto,
  type UpdateSessionInput,
  UpdateSessionInputSchema,
} from '@/contracts/sessions';
import { formatInr, paiseToRupees, rupeesToPaise } from '@/domain/money';
import { isApiClientError } from '@/lib/api-client';
import { usePlayersQuery } from '@/lib/queries/players';
import {
  usePreviewSplitMutation,
  usePublishSessionMutation,
  useSessionDetailQuery,
  useUpdateSessionMutation,
} from '@/lib/queries/sessions';

function SessionBuilderSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true">
      <div className="h-6 w-36 animate-pulse rounded bg-muted" />
      <div className="space-y-3 rounded-2xl border border-border bg-card p-5">
        <div className="h-6 w-52 animate-pulse rounded bg-muted" />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="h-9 animate-pulse rounded-lg bg-muted" />
          <div className="h-9 animate-pulse rounded-lg bg-muted" />
          <div className="h-9 animate-pulse rounded-lg bg-muted" />
        </div>
      </div>
      <div className="h-44 animate-pulse rounded-2xl border border-border bg-card" />
      <div className="h-52 animate-pulse rounded-2xl border border-border bg-card" />
    </div>
  );
}

function toDraftExpenses(session: SessionDetailDto): DraftExpenseRow[] {
  return session.expenseItems.map((item) => ({
    localId: item.id,
    category: item.category,
    label: item.label,
    unitCostRupees: String(paiseToRupees(item.unitCostPaise)),
    quantity: String(item.quantity),
  }));
}

function toDraftAttendees(session: SessionDetailDto): DraftAttendeeRow[] {
  return session.shares.map((share) => ({
    playerId: share.playerId,
    tier: share.tier,
    customRupees: share.customPaise ? String(paiseToRupees(share.customPaise)) : '',
  }));
}

export default function SessionBuilderPage() {
  const params = useParams<{ sessionId: string }>();
  const sessionId = params.sessionId ?? '';

  const sessionQuery = useSessionDetailQuery(sessionId);
  const session = sessionQuery.data;
  const playersQuery = usePlayersQuery(session?.groupId ?? '');
  const updateSession = useUpdateSessionMutation(sessionId);
  const previewSplit = usePreviewSplitMutation(sessionId);
  const publishSession = usePublishSessionMutation(sessionId);

  const titleId = useId();
  const dateId = useId();
  const timeId = useId();
  const durationId = useId();
  const weightId = useId();

  const [hydratedId, setHydratedId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [sessionDate, setSessionDate] = useState('');
  const [startTime, setStartTime] = useState('07:00');
  const [durationMin, setDurationMin] = useState('120');
  const [studentWeightBp, setStudentWeightBp] = useState(5000);
  const [expenseRows, setExpenseRows] = useState<DraftExpenseRow[]>([]);
  const [attendeeRows, setAttendeeRows] = useState<DraftAttendeeRow[]>([]);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (session && hydratedId !== session.id) {
      setTitle(session.title);
      setSessionDate(session.sessionDate);
      setStartTime(session.startTime.slice(0, 5));
      setDurationMin(String(session.durationMin));
      setStudentWeightBp(session.studentWeightBp);
      setExpenseRows(toDraftExpenses(session));
      setAttendeeRows(toDraftAttendees(session));
      setHydratedId(session.id);
    }
  }, [hydratedId, session]);

  if (sessionQuery.isLoading) {
    return <SessionBuilderSkeleton />;
  }

  if (sessionQuery.isError || !session) {
    return (
      <div className="space-y-4">
        <Link
          href="/groups"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Groups
        </Link>
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Could not load session</p>
              <p className="text-xs opacity-90">
                {sessionQuery.error?.message ?? 'Session not found'}
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => sessionQuery.refetch()}
            disabled={sessionQuery.isFetching}
          >
            <RefreshCw className={`size-3.5 ${sessionQuery.isFetching ? 'animate-spin' : ''}`} />
            Retry
          </Button>
        </div>
      </div>
    );
  }

  const isDraft = session.status === 'DRAFT';
  const liveTotalPaise = computeDraftExpenseTotalPaise(expenseRows);
  const isPublishing = previewSplit.isPending || publishSession.isPending;
  const isBusy = updateSession.isPending || isPublishing;

  function buildValidatedDraftPayload():
    | { ok: true; payload: UpdateSessionInput }
    | { ok: false; error: string } {
    const parsedExpenses: ExpenseItemInput[] = [];
    for (let i = 0; i < expenseRows.length; i++) {
      const row = expenseRows[i];
      if (!row) continue;
      const costRupees = Number(row.unitCostRupees);
      const quantity = Number(row.quantity);

      if (!row.label.trim()) {
        return { ok: false, error: `Expense item #${i + 1}: description is required.` };
      }
      if (!Number.isFinite(costRupees) || costRupees <= 0) {
        return {
          ok: false,
          error: `Expense item #${i + 1}: enter a unit cost greater than ₹0.`,
        };
      }
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) {
        return {
          ok: false,
          error: `Expense item #${i + 1}: quantity must be a whole number between 1 and 999.`,
        };
      }

      parsedExpenses.push({
        category: row.category,
        label: row.label.trim(),
        unitCostPaise: rupeesToPaise(costRupees),
        quantity,
      });
    }

    const parsedAttendees: AttendeeInput[] = [];
    for (const row of attendeeRows) {
      let customPaise: number | null = null;
      if (row.tier === 'CUSTOM') {
        const customRupees = Number(row.customRupees);
        if (!row.customRupees.trim() || !Number.isFinite(customRupees) || customRupees <= 0) {
          const playerName =
            playersQuery.data?.find((p) => p.id === row.playerId)?.name ?? 'Selected player';
          return {
            ok: false,
            error: `${playerName}: enter a custom fixed amount greater than ₹0.`,
          };
        }
        customPaise = rupeesToPaise(customRupees);
      }

      parsedAttendees.push({
        playerId: row.playerId,
        tier: row.tier,
        customPaise,
      });
    }

    const payload = {
      title,
      sessionDate,
      startTime,
      durationMin: Number(durationMin),
      studentWeightBp,
      expenseItems: parsedExpenses,
      attendees: parsedAttendees,
    };

    const validated = UpdateSessionInputSchema.safeParse(payload);
    if (!validated.success) {
      return {
        ok: false,
        error: validated.error.issues[0]?.message ?? 'Please check the session details.',
      };
    }

    return { ok: true, payload: validated.data };
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaveError(null);
    setPublishError(null);
    setSavedNotice(false);

    const result = buildValidatedDraftPayload();
    if (!result.ok) {
      setSaveError(result.error);
      return;
    }

    try {
      const updated = await updateSession.mutateAsync(result.payload);
      setExpenseRows(toDraftExpenses(updated));
      setAttendeeRows(toDraftAttendees(updated));
      setSavedNotice(true);
    } catch (error) {
      setSaveError(
        isApiClientError(error) ? error.message : 'Could not save draft session. Please retry.',
      );
    }
  }

  async function handleVerifyAndPublish(options: { allowUnrecoveredGap: boolean }) {
    setSaveError(null);
    setPublishError(null);
    setSavedNotice(false);

    const result = buildValidatedDraftPayload();
    if (!result.ok) {
      setPublishError(result.error);
      return;
    }

    try {
      const updated = await updateSession.mutateAsync(result.payload);
      setExpenseRows(toDraftExpenses(updated));
      setAttendeeRows(toDraftAttendees(updated));

      await previewSplit.mutateAsync({});
      const published = await publishSession.mutateAsync({
        allowUnrecoveredGap: options.allowUnrecoveredGap,
      });
      setExpenseRows(toDraftExpenses(published));
      setAttendeeRows(toDraftAttendees(published));
    } catch (error) {
      setPublishError(
        isApiClientError(error) ? error.message : 'Could not publish session. Please retry.',
      );
    }
  }

  return (
    <form onSubmit={handleSave} noValidate className="space-y-6 pb-8">
      <div className="space-y-2">
        <Link
          href={`/groups/${session.groupId}`}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="size-3.5" />
          Back to Group
        </Link>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              Session Builder
            </h1>
            <span className="rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
              {session.status}
            </span>
          </div>

          <span className="font-mono text-base font-semibold text-foreground">
            {formatInr(liveTotalPaise)}
          </span>
        </div>
      </div>

      {!isDraft ? <PublishedSessionBanner session={session} /> : null}

      {saveError ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{saveError}</span>
        </div>
      ) : null}

      {savedNotice ? (
        <output className="flex items-center gap-2 rounded-xl border border-border bg-muted/50 px-4 py-3 text-sm text-foreground">
          <CheckCircle2 className="size-4 shrink-0 text-primary" />
          <span>Draft session saved ({formatInr(liveTotalPaise)}).</span>
        </output>
      ) : null}

      <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
        <h2 className="text-base font-semibold text-foreground">Session Details</h2>

        <div className="space-y-1.5">
          <label htmlFor={titleId} className="block text-xs font-medium text-foreground">
            Session title
          </label>
          <input
            id={titleId}
            type="text"
            value={title}
            disabled={!isDraft || isBusy}
            onChange={(event) => {
              setTitle(event.target.value);
              setSavedNotice(false);
            }}
            className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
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
              disabled={!isDraft || isBusy}
              onChange={(event) => {
                setSessionDate(event.target.value);
                setSavedNotice(false);
              }}
              className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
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
              disabled={!isDraft || isBusy}
              onChange={(event) => {
                setStartTime(event.target.value);
                setSavedNotice(false);
              }}
              className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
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
              disabled={!isDraft || isBusy}
              onChange={(event) => {
                setDurationMin(event.target.value);
                setSavedNotice(false);
              }}
              className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <label htmlFor={weightId} className="font-medium text-foreground">
              Student share weight
            </label>
            <span className="font-mono font-medium text-foreground">
              {Math.round(studentWeightBp / 100)}% of full
            </span>
          </div>
          <input
            id={weightId}
            type="range"
            min={STUDENT_WEIGHT_BP_MIN}
            max={STUDENT_WEIGHT_BP_MAX}
            step={500}
            value={studentWeightBp}
            disabled={!isDraft || isBusy}
            onChange={(event) => {
              setStudentWeightBp(Number(event.target.value));
              setSavedNotice(false);
            }}
            className="h-2 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
          />
        </div>
      </section>

      <ExpenseBuilder
        items={expenseRows}
        disabled={!isDraft || isBusy}
        onChange={(next) => {
          setExpenseRows(next);
          setSavedNotice(false);
          setPublishError(null);
        }}
      />

      <AttendeePicker
        groupId={session.groupId}
        players={playersQuery.data ?? []}
        attendees={attendeeRows}
        studentWeightBp={studentWeightBp}
        disabled={!isDraft || isBusy}
        onChange={(next) => {
          setAttendeeRows(next);
          setSavedNotice(false);
          setPublishError(null);
        }}
      />

      {isDraft ? (
        <SplitPreviewCard
          totalPaise={liveTotalPaise}
          studentWeightBp={studentWeightBp}
          attendees={attendeeRows}
          players={playersQuery.data ?? []}
          isPublishing={isBusy}
          publishError={publishError}
          onPublish={handleVerifyAndPublish}
        />
      ) : null}

      {isDraft ? (
        <div className="sticky bottom-3 z-20 flex items-center justify-between gap-3 rounded-2xl border border-border bg-background/95 p-4 shadow-md backdrop-blur supports-backdrop-filter:bg-background/85">
          <div>
            <div className="font-mono text-base font-semibold text-foreground">
              {formatInr(liveTotalPaise)}
            </div>
            <div className="text-xs text-muted-foreground">
              {expenseRows.length} {expenseRows.length === 1 ? 'item' : 'items'} ·{' '}
              {attendeeRows.length} {attendeeRows.length === 1 ? 'attendee' : 'attendees'}
            </div>
          </div>

          <Button type="submit" variant="outline" size="lg" disabled={isBusy}>
            {updateSession.isPending && !isPublishing ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Save className="size-4" />
                Save Draft
              </>
            )}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
