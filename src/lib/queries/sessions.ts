'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  type CreateSessionInputSchema,
  type SessionDetailDto,
  SessionDetailDtoSchema,
  type SessionSummaryDto,
  SessionSummaryDtoSchema,
  type UpdateSessionInputSchema,
} from '@/contracts/sessions';
import {
  type PreviewSplitInputSchema,
  type PublishSessionInputSchema,
  type SplitPreviewDto,
  SplitPreviewDtoSchema,
} from '@/contracts/split';
import { type ApiClientError, apiFetch } from '@/lib/api-client';
import { playerQueryKeys } from '@/lib/queries/players';

export type CreateSessionMutationInput = z.input<typeof CreateSessionInputSchema>;
export type UpdateSessionMutationInput = z.input<typeof UpdateSessionInputSchema>;
export type PreviewSplitMutationInput = z.input<typeof PreviewSplitInputSchema>;
export type PublishSessionMutationInput = z.input<typeof PublishSessionInputSchema>;

const SessionSummaryListSchema = z.array(SessionSummaryDtoSchema);

/** Centralized TanStack Query keys for group session lists and session details. */
export const sessionQueryKeys = {
  all: ['sessions'] as const,
  byGroup: (groupId: string) => [...sessionQueryKeys.all, 'group', groupId] as const,
  detail: (sessionId: string) => [...sessionQueryKeys.all, 'detail', sessionId] as const,
};

/**
 * Fetches all turf sessions for an organizer-owned group (`GET /api/v1/groups/:groupId/sessions`).
 */
export function useGroupSessionsQuery(groupId: string) {
  return useQuery<SessionSummaryDto[], ApiClientError>({
    queryKey: sessionQueryKeys.byGroup(groupId),
    queryFn: () =>
      apiFetch(`/api/v1/groups/${groupId}/sessions`, {
        method: 'GET',
        schema: SessionSummaryListSchema,
      }),
    enabled: Boolean(groupId),
  });
}

/**
 * Creates a new draft turf session (`POST /api/v1/groups/:groupId/sessions`),
 * seeds the session detail cache, and invalidates the group's session list cache.
 */
export function useCreateSessionMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation<SessionDetailDto, ApiClientError, CreateSessionMutationInput>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/groups/${groupId}/sessions`, {
        method: 'POST',
        json: input,
        schema: SessionDetailDtoSchema,
      }),
    onSuccess: async (created) => {
      queryClient.setQueryData(sessionQueryKeys.detail(created.id), created);
      await queryClient.invalidateQueries({ queryKey: sessionQueryKeys.byGroup(groupId) });
    },
  });
}

/**
 * Fetches a full turf session with itemized expenses and attendee shares
 * (`GET /api/v1/sessions/:sessionId`).
 */
export function useSessionDetailQuery(sessionId: string) {
  return useQuery<SessionDetailDto, ApiClientError>({
    queryKey: sessionQueryKeys.detail(sessionId),
    queryFn: () =>
      apiFetch(`/api/v1/sessions/${sessionId}`, {
        method: 'GET',
        schema: SessionDetailDtoSchema,
      }),
    enabled: Boolean(sessionId),
  });
}

/**
 * Updates a draft turf session's metadata, itemized expenses, and attendees
 * (`PATCH /api/v1/sessions/:sessionId`), updating the detail cache and invalidating
 * both the session detail and parent group session list queries.
 */
export function useUpdateSessionMutation(sessionId: string) {
  const queryClient = useQueryClient();

  return useMutation<SessionDetailDto, ApiClientError, UpdateSessionMutationInput>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/sessions/${sessionId}`, {
        method: 'PATCH',
        json: input,
        schema: SessionDetailDtoSchema,
      }),
    onSuccess: async (updated) => {
      queryClient.setQueryData(sessionQueryKeys.detail(sessionId), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.detail(sessionId) }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.byGroup(updated.groupId) }),
      ]);
    },
  });
}

/**
 * Runs a server-side read-only weighted split preview (`POST /api/v1/sessions/:sessionId/preview-split`)
 * and validates the response against `SplitPreviewDtoSchema`.
 */
export function usePreviewSplitMutation(sessionId: string) {
  return useMutation<SplitPreviewDto, ApiClientError, PreviewSplitMutationInput | undefined>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/sessions/${sessionId}/preview-split`, {
        method: 'POST',
        json: input ?? {},
        schema: SplitPreviewDtoSchema,
      }),
  });
}

/**
 * Publishes a draft turf session (`POST /api/v1/sessions/:sessionId/publish`), updating
 * `sessionQueryKeys.detail(sessionId)` and invalidating both detail and parent group
 * session list caches.
 */
export function usePublishSessionMutation(sessionId: string) {
  const queryClient = useQueryClient();

  return useMutation<SessionDetailDto, ApiClientError, PublishSessionMutationInput | undefined>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/sessions/${sessionId}/publish`, {
        method: 'POST',
        json: input ?? {},
        schema: SessionDetailDtoSchema,
      }),
    onSuccess: async (published) => {
      queryClient.setQueryData(sessionQueryKeys.detail(sessionId), published);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.detail(sessionId) }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.byGroup(published.groupId) }),
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.all }),
      ]);
    },
  });
}
