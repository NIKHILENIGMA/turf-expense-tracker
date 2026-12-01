'use client';

import { AlertCircle, Loader2, Plus } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  CreateGroupInputSchema,
  DEFAULT_STUDENT_WEIGHT_BP,
  type GroupSummaryDto,
  STUDENT_WEIGHT_BP_MAX,
  STUDENT_WEIGHT_BP_MIN,
} from '@/contracts/groups';
import { isApiClientError } from '@/lib/api-client';
import { useCreateGroupMutation } from '@/lib/queries/groups';

const STUDENT_WEIGHT_PRESETS_BP = [3000, 4000, 5000, 6000, 7000] as const;

type CreateGroupFormProps = {
  onCreated?: (group: GroupSummaryDto) => void;
  onCancel?: () => void;
};

type CreateGroupFieldErrors = {
  name?: string;
  defaultStudentWeightBp?: string;
};

/**
 * Inline-validated form for creating a new organizer turf group (`POST /api/v1/groups`).
 * Supports selecting the default student share weight in basis points (30%–70%).
 */
export function CreateGroupForm({ onCreated, onCancel }: CreateGroupFormProps) {
  const createGroup = useCreateGroupMutation();
  const nameId = useId();
  const weightId = useId();

  const [name, setName] = useState('');
  const [studentWeightBp, setStudentWeightBp] = useState<number>(DEFAULT_STUDENT_WEIGHT_BP);
  const [fieldErrors, setFieldErrors] = useState<CreateGroupFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const studentWeightPercent = Math.round(studentWeightBp / 100);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const parsed = CreateGroupInputSchema.safeParse({
      name,
      defaultStudentWeightBp: studentWeightBp,
    });

    if (!parsed.success) {
      const nextErrors: CreateGroupFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === 'name' || key === 'defaultStudentWeightBp') {
          if (!nextErrors[key]) {
            nextErrors[key] = issue.message;
          }
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    try {
      const created = await createGroup.mutateAsync(parsed.data);
      setName('');
      setStudentWeightBp(DEFAULT_STUDENT_WEIGHT_BP);
      onCreated?.(created);
    } catch (error) {
      if (isApiClientError(error)) {
        const serverErrors: CreateGroupFieldErrors = {
          name: error.getFieldError('name'),
          defaultStudentWeightBp: error.getFieldError('defaultStudentWeightBp'),
        };
        if (serverErrors.name || serverErrors.defaultStudentWeightBp) {
          setFieldErrors(serverErrors);
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('Could not create group. Please try again.');
      }
    }
  }

  const isSubmitting = createGroup.isPending;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm"
    >
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-foreground">Create a turf group</h2>
        <p className="text-xs text-muted-foreground">
          You will be added automatically as the group organizer.
        </p>
      </div>

      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{formError}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor={nameId} className="block text-sm font-medium text-foreground">
          Group name
        </label>
        <input
          id={nameId}
          name="name"
          type="text"
          placeholder="e.g. Sunday Turf Squad"
          value={name}
          disabled={isSubmitting}
          aria-invalid={Boolean(fieldErrors.name)}
          onChange={(event) => {
            setName(event.target.value);
            if (fieldErrors.name) {
              setFieldErrors((prev) => ({ ...prev, name: undefined }));
            }
          }}
          className="flex h-10 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive"
        />
        {fieldErrors.name ? <p className="text-xs text-destructive">{fieldErrors.name}</p> : null}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor={weightId} className="text-sm font-medium text-foreground">
            Default student share
          </label>
          <span className="rounded-md bg-muted px-2 py-0.5 font-mono text-xs font-medium text-foreground">
            {studentWeightPercent}% of full
          </span>
        </div>

        <input
          id={weightId}
          name="defaultStudentWeightBp"
          type="range"
          min={STUDENT_WEIGHT_BP_MIN}
          max={STUDENT_WEIGHT_BP_MAX}
          step={500}
          value={studentWeightBp}
          disabled={isSubmitting}
          onChange={(event) => {
            setStudentWeightBp(Number(event.target.value));
            if (fieldErrors.defaultStudentWeightBp) {
              setFieldErrors((prev) => ({ ...prev, defaultStudentWeightBp: undefined }));
            }
          }}
          className="h-2 w-full cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-50"
        />

        <div className="flex flex-wrap gap-1.5">
          {STUDENT_WEIGHT_PRESETS_BP.map((presetBp) => {
            const isSelected = studentWeightBp === presetBp;
            return (
              <button
                key={presetBp}
                type="button"
                disabled={isSubmitting}
                onClick={() => setStudentWeightBp(presetBp)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {presetBp / 100}%
              </button>
            );
          })}
        </div>

        <p className="text-xs text-muted-foreground">
          You can still override this per session or set custom fixed amounts for any player.
        </p>

        {fieldErrors.defaultStudentWeightBp ? (
          <p className="text-xs text-destructive">{fieldErrors.defaultStudentWeightBp}</p>
        ) : null}
      </div>

      <div className="flex items-center justify-end gap-2 pt-1">
        {onCancel ? (
          <Button type="button" variant="outline" disabled={isSubmitting} onClick={onCancel}>
            Cancel
          </Button>
        ) : null}
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Creating…
            </>
          ) : (
            <>
              <Plus className="size-4" />
              Create Group
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
