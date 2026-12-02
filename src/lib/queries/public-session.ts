'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  type CreatePublicClaimInputSchema,
  type PublicClaimResultDto,
  PublicClaimResultDtoSchema,
  type PublicSessionDto,
  PublicSessionDtoSchema,
} from '@/contracts/public-session';
import { type ApiClientError, apiFetch } from '@/lib/api-client';

export type SubmitPublicClaimMutationInput = z.input<typeof CreatePublicClaimInputSchema>;

/** Background polling interval for `/s/[slug]` while the browser tab is visible. */
export const PUBLIC_SESSION_POLL_INTERVAL_MS = 15_000;

const REMEMBERED_SHARE_KEY_PREFIX = 'turf-tracker:public-share:';

/** Centralized TanStack Query keys for public `/s/[slug]` sessions. */
export const publicSessionQueryKeys = {
  all: ['public-sessions'] as const,
  detail: (slug: string) => [...publicSessionQueryKeys.all, 'detail', slug] as const,
};

/**
 * Fetches and polls a public published/settled session (`GET /api/v1/public/sessions/:slug`)
 * hydrated from SSR `initialData`. Polls every 15 seconds while the tab is visible and
 * refetches on window focus.
 */
export function usePublicSessionQuery(slug: string, initialData?: PublicSessionDto) {
  return useQuery<PublicSessionDto, ApiClientError>({
    queryKey: publicSessionQueryKeys.detail(slug),
    queryFn: () =>
      apiFetch(`/api/v1/public/sessions/${encodeURIComponent(slug)}`, {
        method: 'GET',
        schema: PublicSessionDtoSchema,
      }),
    initialData,
    enabled: Boolean(slug),
    refetchInterval: PUBLIC_SESSION_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

/**
 * Submits or updates an anonymous `"I've Paid"` payment claim
 * (`POST /api/v1/public/sessions/:slug/claims`), validates the response against
 * `PublicClaimResultDtoSchema`, and invalidates the public session query cache.
 */
export function useSubmitPublicClaimMutation(slug: string) {
  const queryClient = useQueryClient();

  return useMutation<PublicClaimResultDto, ApiClientError, SubmitPublicClaimMutationInput>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/public/sessions/${encodeURIComponent(slug)}/claims`, {
        method: 'POST',
        json: input,
        schema: PublicClaimResultDtoSchema,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: publicSessionQueryKeys.detail(slug),
      });
    },
  });
}

function getRememberedShareStorageKey(slug: string): string {
  return `${REMEMBERED_SHARE_KEY_PREFIX}${slug}`;
}

/**
 * Reads the player's remembered `shareId` for a specific `/s/[slug]` from `localStorage`.
 * Returns `null` during SSR or if storage access is unavailable/blocked.
 */
export function getRememberedShareId(slug: string): string | null {
  if (typeof window === 'undefined' || !slug) {
    return null;
  }

  try {
    const value = window.localStorage.getItem(getRememberedShareStorageKey(slug));
    return value && value.trim().length > 0 ? value.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Persists or clears the player's remembered `shareId` for a specific `/s/[slug]`
 * in `localStorage`. Safely no-ops during SSR or if storage writes fail.
 */
export function setRememberedShareId(slug: string, shareId: string | null): void {
  if (typeof window === 'undefined' || !slug) {
    return;
  }

  try {
    const key = getRememberedShareStorageKey(slug);
    if (shareId && shareId.trim().length > 0) {
      window.localStorage.setItem(key, shareId.trim());
    } else {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota or private-browsing errors.
  }
}
