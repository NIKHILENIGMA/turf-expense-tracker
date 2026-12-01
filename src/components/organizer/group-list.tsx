'use client';

import { AlertCircle, ChevronRight, Plus, RefreshCw, Users } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { CreateGroupForm } from '@/components/organizer/create-group-form';
import { Button } from '@/components/ui/button';
import { useGroupsQuery } from '@/lib/queries/groups';

function GroupsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" aria-busy="true">
      {['skeleton-1', 'skeleton-2', 'skeleton-3'].map((key) => (
        <div key={key} className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-sm">
          <div className="h-5 w-40 animate-pulse rounded bg-muted" />
          <div className="flex gap-2">
            <div className="h-5 w-20 animate-pulse rounded-md bg-muted" />
            <div className="h-5 w-24 animate-pulse rounded-md bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Organizer groups dashboard displaying shimmer skeletons while loading,
 * error banner with Retry, empty state with "Create your first group" CTA,
 * and an expandable inline group creation form.
 */
export function GroupList() {
  const groupsQuery = useGroupsQuery();
  const [showCreateForm, setShowCreateForm] = useState(false);

  const groups = groupsQuery.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">Your Groups</h1>
          <p className="text-sm text-muted-foreground">
            Pick a squad to manage players and split turf sessions.
          </p>
        </div>

        {!showCreateForm ? (
          <Button type="button" onClick={() => setShowCreateForm(true)}>
            <Plus className="size-4" />
            New Group
          </Button>
        ) : null}
      </div>

      {showCreateForm ? (
        <CreateGroupForm
          onCreated={() => setShowCreateForm(false)}
          onCancel={() => setShowCreateForm(false)}
        />
      ) : null}

      {groupsQuery.isLoading ? (
        <GroupsSkeleton />
      ) : groupsQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium">Could not load your groups</p>
              <p className="text-xs opacity-90">{groupsQuery.error.message}</p>
            </div>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => groupsQuery.refetch()}
            disabled={groupsQuery.isFetching}
          >
            <RefreshCw className={`size-3.5 ${groupsQuery.isFetching ? 'animate-spin' : ''}`} />
            Retry
          </Button>
        </div>
      ) : groups.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
          <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-muted text-muted-foreground">
            <Users className="size-6" />
          </div>
          <h2 className="text-base font-semibold text-foreground">No turf groups yet</h2>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            Create a group for your regular squad to save their roster and split turf bills in
            seconds.
          </p>
          {!showCreateForm ? (
            <Button type="button" className="mt-5" onClick={() => setShowCreateForm(true)}>
              <Plus className="size-4" />
              Create your first group
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {groups.map((group) => (
            <Link
              key={group.id}
              href={`/groups/${group.id}`}
              className="group flex items-center justify-between gap-3 rounded-2xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-foreground/25 hover:bg-accent/40"
            >
              <div className="min-w-0 space-y-2">
                <h2 className="truncate text-base font-semibold text-foreground">{group.name}</h2>
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 font-medium text-foreground">
                    <Users className="size-3" />
                    {group.playerCount} {group.playerCount === 1 ? 'player' : 'players'}
                  </span>
                  <span className="rounded-md bg-muted px-2 py-0.5">
                    Student: {Math.round(group.defaultStudentWeightBp / 100)}%
                  </span>
                </div>
              </div>

              <ChevronRight className="size-5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
