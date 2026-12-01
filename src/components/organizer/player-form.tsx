'use client';

import { AlertCircle, Loader2, Save, UserPlus } from 'lucide-react';
import { type FormEvent, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  CreatePlayerInputSchema,
  type PlayerDto,
  type PlayerTierDto,
  UpdatePlayerInputSchema,
} from '@/contracts/players';
import { paiseToRupees, rupeesToPaise } from '@/domain/money';
import { isApiClientError } from '@/lib/api-client';
import { useCreatePlayerMutation, useUpdatePlayerMutation } from '@/lib/queries/players';

const TIER_OPTIONS: readonly { value: PlayerTierDto; label: string; hint: string }[] = [
  { value: 'FULL', label: 'Full', hint: '100% share' },
  { value: 'STUDENT', label: 'Student', hint: 'Discounted' },
  { value: 'CUSTOM', label: 'Custom', hint: 'Fixed ₹' },
];

type PlayerFormProps = {
  groupId: string;
  player?: PlayerDto;
  onSaved?: (player: PlayerDto) => void;
  onCancel?: () => void;
};

type PlayerFieldErrors = {
  name?: string;
  phone?: string;
  defaultTier?: string;
  defaultCustomPaise?: string;
};

/**
 * Quick-add and inline edit form for a group player (`POST /api/v1/groups/:groupId/players`
 * or `PATCH /api/v1/players/:playerId`). Supports optional 10-digit Indian phone and
 * default split tier (`FULL` / `STUDENT` / `CUSTOM`).
 */
export function PlayerForm({ groupId, player, onSaved, onCancel }: PlayerFormProps) {
  const isEditing = Boolean(player);
  const createPlayer = useCreatePlayerMutation(groupId);
  const updatePlayer = useUpdatePlayerMutation(groupId);

  const nameId = useId();
  const phoneId = useId();
  const customRupeesId = useId();

  const [name, setName] = useState(player?.name ?? '');
  const [phone, setPhone] = useState(player?.phone ?? '');
  const [defaultTier, setDefaultTier] = useState<PlayerTierDto>(player?.defaultTier ?? 'FULL');
  const [customRupees, setCustomRupees] = useState(
    player?.defaultCustomPaise ? String(paiseToRupees(player.defaultCustomPaise)) : '',
  );
  const [fieldErrors, setFieldErrors] = useState<PlayerFieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const isSubmitting = createPlayer.isPending || updatePlayer.isPending;

  function clearFieldError(field: keyof PlayerFieldErrors) {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFieldErrors({});
    setFormError(null);

    let defaultCustomPaise: number | null = null;
    if (defaultTier === 'CUSTOM') {
      const numeric = Number(customRupees);
      if (!customRupees.trim() || !Number.isFinite(numeric) || numeric <= 0) {
        setFieldErrors({
          defaultCustomPaise: 'Enter a fixed amount greater than ₹0',
        });
        return;
      }
      defaultCustomPaise = rupeesToPaise(numeric);
    }

    const rawPayload = {
      name,
      phone: phone.trim() ? phone : null,
      defaultTier,
      defaultCustomPaise,
    };

    const schema = isEditing ? UpdatePlayerInputSchema : CreatePlayerInputSchema;
    const parsed = schema.safeParse(rawPayload);

    if (!parsed.success) {
      const nextErrors: PlayerFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (
          key === 'name' ||
          key === 'phone' ||
          key === 'defaultTier' ||
          key === 'defaultCustomPaise'
        ) {
          if (!nextErrors[key]) {
            nextErrors[key] = issue.message;
          }
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    try {
      const saved = player
        ? await updatePlayer.mutateAsync({ playerId: player.id, input: rawPayload })
        : await createPlayer.mutateAsync(rawPayload);

      if (!isEditing) {
        setName('');
        setPhone('');
        setDefaultTier('FULL');
        setCustomRupees('');
      }
      onSaved?.(saved);
    } catch (error) {
      if (isApiClientError(error)) {
        const serverErrors: PlayerFieldErrors = {
          name: error.getFieldError('name'),
          phone: error.getFieldError('phone'),
          defaultTier: error.getFieldError('defaultTier'),
          defaultCustomPaise: error.getFieldError('defaultCustomPaise'),
        };
        if (
          serverErrors.name ||
          serverErrors.phone ||
          serverErrors.defaultTier ||
          serverErrors.defaultCustomPaise
        ) {
          setFieldErrors(serverErrors);
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('Could not save player. Please try again.');
      }
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="space-y-4 rounded-xl border border-border bg-muted/30 p-4"
    >
      {formError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{formError}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={nameId} className="block text-xs font-medium text-foreground">
            Player name
          </label>
          <input
            id={nameId}
            name="name"
            type="text"
            placeholder="e.g. Aman"
            value={name}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.name)}
            onChange={(event) => {
              setName(event.target.value);
              clearFieldError('name');
            }}
            className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive"
          />
          {fieldErrors.name ? <p className="text-xs text-destructive">{fieldErrors.name}</p> : null}
        </div>

        <div className="space-y-1">
          <label htmlFor={phoneId} className="block text-xs font-medium text-foreground">
            Phone <span className="font-normal text-muted-foreground">(optional)</span>
          </label>
          <input
            id={phoneId}
            name="phone"
            type="tel"
            inputMode="tel"
            placeholder="e.g. 9876543210"
            value={phone}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.phone)}
            onChange={(event) => {
              setPhone(event.target.value);
              clearFieldError('phone');
            }}
            className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive"
          />
          {fieldErrors.phone ? (
            <p className="text-xs text-destructive">{fieldErrors.phone}</p>
          ) : null}
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-foreground">Default split tier</span>
        <div className="grid grid-cols-3 gap-2">
          {TIER_OPTIONS.map((option) => {
            const selected = defaultTier === option.value;
            return (
              <button
                key={option.value}
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setDefaultTier(option.value);
                  clearFieldError('defaultTier');
                  clearFieldError('defaultCustomPaise');
                }}
                className={`rounded-lg border px-2.5 py-2 text-left transition-colors ${
                  selected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-muted'
                }`}
              >
                <div className="text-xs font-semibold">{option.label}</div>
                <div
                  className={`text-[11px] ${
                    selected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                  }`}
                >
                  {option.hint}
                </div>
              </button>
            );
          })}
        </div>
        {fieldErrors.defaultTier ? (
          <p className="text-xs text-destructive">{fieldErrors.defaultTier}</p>
        ) : null}
      </div>

      {defaultTier === 'CUSTOM' ? (
        <div className="space-y-1">
          <label htmlFor={customRupeesId} className="block text-xs font-medium text-foreground">
            Default fixed amount (₹)
          </label>
          <input
            id={customRupeesId}
            name="defaultCustomRupees"
            type="number"
            inputMode="decimal"
            min="1"
            step="1"
            placeholder="e.g. 150"
            value={customRupees}
            disabled={isSubmitting}
            aria-invalid={Boolean(fieldErrors.defaultCustomPaise)}
            onChange={(event) => {
              setCustomRupees(event.target.value);
              clearFieldError('defaultCustomPaise');
            }}
            className="flex h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 font-mono text-sm text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 aria-invalid:border-destructive"
          />
          {fieldErrors.defaultCustomPaise ? (
            <p className="text-xs text-destructive">{fieldErrors.defaultCustomPaise}</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        {onCancel ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={onCancel}
          >
            Cancel
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting ? (
            <>
              <Loader2 className="size-3.5 animate-spin" />
              Saving…
            </>
          ) : isEditing ? (
            <>
              <Save className="size-3.5" />
              Save Changes
            </>
          ) : (
            <>
              <UserPlus className="size-3.5" />
              Add Player
            </>
          )}
        </Button>
      </div>
    </form>
  );
}
