'use client';

import { Check, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { PlayerForm } from '@/components/organizer/player-form';
import { Button } from '@/components/ui/button';
import type { PlayerDto, PlayerTierDto } from '@/contracts/players';
import { formatInr, paiseToRupees } from '@/domain/money';

export type DraftAttendeeRow = {
  playerId: string;
  tier: PlayerTierDto;
  customRupees: string;
};

type AttendeePickerProps = {
  groupId: string;
  players: readonly PlayerDto[];
  attendees: readonly DraftAttendeeRow[];
  studentWeightBp: number;
  disabled?: boolean;
  onChange: (next: DraftAttendeeRow[]) => void;
};

function formatDefaultTierHint(player: PlayerDto): string {
  if (player.defaultTier === 'STUDENT') {
    return 'Default: Student';
  }
  if (player.defaultTier === 'CUSTOM' && player.defaultCustomPaise) {
    return `Default: Fixed ${formatInr(player.defaultCustomPaise)}`;
  }
  return 'Default: Full';
}

/**
 * Roster attendee picker with inline quick-add player, per-session split tier overrides
 * (`FULL` / `STUDENT` / `CUSTOM`), and `Self · Settled` badge for the organizer.
 */
export function AttendeePicker({
  groupId,
  players,
  attendees,
  studentWeightBp,
  disabled = false,
  onChange,
}: AttendeePickerProps) {
  const [showQuickAdd, setShowQuickAdd] = useState(false);

  const selectedMap = new Map(attendees.map((row) => [row.playerId, row]));
  const studentPercent = Math.round(studentWeightBp / 100);

  function togglePlayer(player: PlayerDto) {
    if (disabled) {
      return;
    }
    if (selectedMap.has(player.id)) {
      onChange(attendees.filter((row) => row.playerId !== player.id));
    } else {
      onChange([
        ...attendees,
        {
          playerId: player.id,
          tier: player.defaultTier,
          customRupees: player.defaultCustomPaise
            ? String(paiseToRupees(player.defaultCustomPaise))
            : '',
        },
      ]);
    }
  }

  function updateAttendee(playerId: string, patch: Partial<Omit<DraftAttendeeRow, 'playerId'>>) {
    onChange(attendees.map((row) => (row.playerId === playerId ? { ...row, ...patch } : row)));
  }

  function handlePlayerCreated(created: PlayerDto) {
    setShowQuickAdd(false);
    if (!selectedMap.has(created.id)) {
      onChange([
        ...attendees,
        {
          playerId: created.id,
          tier: created.defaultTier,
          customRupees: created.defaultCustomPaise
            ? String(paiseToRupees(created.defaultCustomPaise))
            : '',
        },
      ]);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Attendees ({attendees.length})
          </h2>
          <p className="text-xs text-muted-foreground">
            Tap players who joined this session and override split tiers if needed.
          </p>
        </div>

        {!disabled && !showQuickAdd ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setShowQuickAdd(true)}>
            <UserPlus className="size-3.5" />
            Quick-Add Player
          </Button>
        ) : null}
      </div>

      {showQuickAdd ? (
        <PlayerForm
          groupId={groupId}
          onSaved={handlePlayerCreated}
          onCancel={() => setShowQuickAdd(false)}
        />
      ) : null}

      {players.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
          <Users className="mb-2 size-6 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No players in this group</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Add players to your roster to include them in this session.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {players.map((player) => {
            const selected = selectedMap.get(player.id);
            const isSelected = Boolean(selected);

            return (
              <div
                key={player.id}
                className={`rounded-xl border p-3.5 transition-colors ${
                  isSelected
                    ? 'border-primary/40 bg-primary/5'
                    : 'border-border bg-background hover:bg-muted/30'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => togglePlayer(player)}
                    className="flex min-w-0 flex-1 items-center gap-3 text-left disabled:cursor-not-allowed"
                  >
                    <span
                      className={`flex size-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        isSelected
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-input bg-background'
                      }`}
                    >
                      {isSelected ? <Check className="size-3.5" /> : null}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-medium text-foreground">
                          {player.name}
                        </span>
                        {player.isOrganizer ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                            <ShieldCheck className="size-3" />
                            Self · Settled
                          </span>
                        ) : null}
                      </div>
                      {!isSelected ? (
                        <p className="text-xs text-muted-foreground">
                          {formatDefaultTierHint(player)}
                        </p>
                      ) : null}
                    </div>
                  </button>
                </div>

                {selected ? (
                  <div className="mt-3 flex flex-wrap items-center gap-2 pl-8">
                    {(
                      [
                        { value: 'FULL', label: 'Full' },
                        { value: 'STUDENT', label: `Student (${studentPercent}%)` },
                        { value: 'CUSTOM', label: 'Custom ₹' },
                      ] as const
                    ).map((option) => {
                      const active = selected.tier === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            updateAttendee(player.id, {
                              tier: option.value,
                              customRupees: option.value === 'CUSTOM' ? selected.customRupees : '',
                            })
                          }
                          className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                            active
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                          }`}
                        >
                          {option.label}
                        </button>
                      );
                    })}

                    {selected.tier === 'CUSTOM' ? (
                      <input
                        type="number"
                        inputMode="decimal"
                        min="1"
                        step="1"
                        placeholder="₹ amount"
                        aria-label={`Custom amount in rupees for ${player.name}`}
                        value={selected.customRupees}
                        disabled={disabled}
                        onChange={(event) =>
                          updateAttendee(player.id, { customRupees: event.target.value })
                        }
                        className="h-7 w-28 rounded-md border border-input bg-background px-2 font-mono text-xs text-foreground placeholder:font-sans placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
                      />
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
