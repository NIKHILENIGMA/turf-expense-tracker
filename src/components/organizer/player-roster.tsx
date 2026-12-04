'use client';

import {
  AlertCircle,
  Archive,
  Loader2,
  Pencil,
  Phone,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PlayerForm } from '@/components/organizer/player-form';
import { Button } from '@/components/ui/button';
import type { PlayerDto } from '@/contracts/players';
import { formatInr } from '@/domain/money';
import { isApiClientError } from '@/lib/api-client';
import { useArchivePlayerMutation, usePlayersQuery } from '@/lib/queries/players';

type PlayerRosterProps = {
  groupId: string;
};

function formatTierLabel(player: PlayerDto): string {
  if (player.defaultTier === 'STUDENT') {
    return 'Student';
  }
  if (player.defaultTier === 'CUSTOM' && player.defaultCustomPaise) {
    return `Fixed ${formatInr(player.defaultCustomPaise)}`;
  }
  return 'Full';
}

function RosterSkeleton() {
  return (
    <div className="space-y-2.5" aria-busy="true">
      {['player-sk-1', 'player-sk-2', 'player-sk-3'].map((key) => (
        <div
          key={key}
          className="flex items-center justify-between rounded-xl border border-border bg-card p-3.5"
        >
          <div className="space-y-2">
            <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-7 w-16 animate-pulse rounded-md bg-muted" />
        </div>
      ))}
    </div>
  );
}

/**
 * Group player roster manager with shimmer loading skeletons, empty state,
 * inline quick-add/edit forms, and non-organizer soft-archive action.
 */
export function PlayerRoster({ groupId }: PlayerRosterProps) {
  const playersQuery = usePlayersQuery(groupId);
  const archivePlayer = useArchivePlayerMutation(groupId);

  const [showAddForm, setShowAddForm] = useState(false);
  const [editingPlayerId, setEditingPlayerId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const players = playersQuery.data ?? [];

  async function handleArchive(player: PlayerDto) {
    setActionError(null);
    setArchivingId(player.id);
    try {
      await archivePlayer.mutateAsync(player.id);
      if (editingPlayerId === player.id) {
        setEditingPlayerId(null);
      }
    } catch (error) {
      setActionError(
        isApiClientError(error) ? error.message : 'Could not archive player. Please try again.',
      );
    } finally {
      setArchivingId(null);
    }
  }

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Player Roster {!playersQuery.isLoading ? `(${players.length})` : ''}
          </h2>
          <p className="text-xs text-muted-foreground">
            Reusable squad members with default split tiers.
          </p>
        </div>

        {!showAddForm ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setEditingPlayerId(null);
              setShowAddForm(true);
            }}
          >
            <UserPlus className="size-3.5" />
            Add Player
          </Button>
        ) : null}
      </div>

      {actionError ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
        >
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      {showAddForm ? (
        <PlayerForm
          groupId={groupId}
          onSaved={() => setShowAddForm(false)}
          onCancel={() => setShowAddForm(false)}
        />
      ) : null}

      {playersQuery.isLoading ? (
        <RosterSkeleton />
      ) : playersQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Could not load roster</p>
              <p className="text-xs opacity-90">{playersQuery.error.message}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => playersQuery.refetch()}
            disabled={playersQuery.isFetching}
          >
            <RefreshCw className={`size-3.5 ${playersQuery.isFetching ? 'animate-spin' : ''}`} />
            Retry
          </Button>
        </div>
      ) : players.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border bg-card px-5 py-10 text-center">
          <Users className="mb-2 size-7 text-muted-foreground" />
          <p className="text-sm font-medium text-foreground">No players in this group yet</p>
          <p className="mt-1 text-xs text-muted-foreground">
            Add your regulars so you can tap-select attendees when building sessions.
          </p>
          {!showAddForm ? (
            <Button type="button" size="sm" className="mt-4" onClick={() => setShowAddForm(true)}>
              <UserPlus className="size-3.5" />
              Add your first player
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="space-y-2.5">
          {players.map((player) => {
            const isEditing = editingPlayerId === player.id;
            const isArchiving = archivingId === player.id;

            if (isEditing) {
              return (
                <PlayerForm
                  key={player.id}
                  groupId={groupId}
                  player={player}
                  onSaved={() => setEditingPlayerId(null)}
                  onCancel={() => setEditingPlayerId(null)}
                />
              );
            }

            return (
              <div
                key={player.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Link
                      href={`/players/${player.id}`}
                      className="truncate text-sm font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                    >
                      {player.name}
                    </Link>
                    {player.isOrganizer ? (
                      <span className="inline-flex items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary">
                        <ShieldCheck className="size-3" />
                        Organizer
                      </span>
                    ) : null}
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                      {formatTierLabel(player)}
                    </span>
                    {player.creditBalancePaise > 0 ? (
                      <span className="rounded-md bg-secondary px-1.5 py-0.5 font-mono text-[11px] font-medium text-secondary-foreground">
                        Credit {formatInr(player.creditBalancePaise)}
                      </span>
                    ) : null}
                  </div>

                  {player.phone ? (
                    <div className="flex items-center gap-1 font-mono text-xs text-muted-foreground">
                      <Phone className="size-3" />
                      <span>+91 {player.phone}</span>
                    </div>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Link
                    href={`/players/${player.id}`}
                    aria-label={`View ledger for ${player.name}`}
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2 text-xs font-medium text-foreground shadow-xs transition-colors hover:bg-muted"
                  >
                    <ReceiptText className="size-3.5 text-muted-foreground" />
                    <span>Ledger</span>
                  </Link>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${player.name}`}
                    onClick={() => {
                      setShowAddForm(false);
                      setEditingPlayerId(player.id);
                    }}
                  >
                    <Pencil className="size-3.5" />
                  </Button>

                  {!player.isOrganizer ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={isArchiving}
                      aria-label={`Archive ${player.name}`}
                      onClick={() => handleArchive(player)}
                    >
                      {isArchiving ? (
                        <Loader2 className="size-3.5 animate-spin" />
                      ) : (
                        <Archive className="size-3.5 text-muted-foreground" />
                      )}
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
