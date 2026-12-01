'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  type CreateGroupInputSchema,
  type GroupSummaryDto,
  GroupSummaryDtoSchema,
} from '@/contracts/groups';
import {
  type OrganizerProfileDto,
  OrganizerProfileDtoSchema,
  type UpdateMeInput,
} from '@/contracts/me';
import { type ApiClientError, apiFetch } from '@/lib/api-client';

export type CreateGroupMutationInput = z.input<typeof CreateGroupInputSchema>;

const GroupSummaryListSchema = z.array(GroupSummaryDtoSchema);

/** Centralized TanStack Query keys for organizer groups. */
export const groupQueryKeys = {
  all: ['groups'] as const,
  list: () => [...groupQueryKeys.all, 'list'] as const,
};

/**
 * Updates the authenticated organizer's display name, UPI VPA, and UPI payee name
 * (`PATCH /api/v1/me`).
 */
export function useUpdateMeMutation() {
  return useMutation<OrganizerProfileDto, ApiClientError, UpdateMeInput>({
    mutationFn: (input) =>
      apiFetch('/api/v1/me', {
        method: 'PATCH',
        json: input,
        schema: OrganizerProfileDtoSchema,
      }),
  });
}

/**
 * Fetches all active turf groups owned by the authenticated organizer (`GET /api/v1/groups`).
 */
export function useGroupsQuery() {
  return useQuery<GroupSummaryDto[], ApiClientError>({
    queryKey: groupQueryKeys.list(),
    queryFn: () =>
      apiFetch('/api/v1/groups', {
        method: 'GET',
        schema: GroupSummaryListSchema,
      }),
  });
}

/**
 * Creates a new turf group (`POST /api/v1/groups`) and invalidates the groups list cache.
 */
export function useCreateGroupMutation() {
  const queryClient = useQueryClient();

  return useMutation<GroupSummaryDto, ApiClientError, CreateGroupMutationInput>({
    mutationFn: (input) =>
      apiFetch('/api/v1/groups', {
        method: 'POST',
        json: input,
        schema: GroupSummaryDtoSchema,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupQueryKeys.all });
    },
  });
}
