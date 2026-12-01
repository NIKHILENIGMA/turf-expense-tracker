'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  type CreatePlayerInputSchema,
  type PlayerDto,
  PlayerDtoSchema,
  type UpdatePlayerInputSchema,
} from '@/contracts/players';
import { type ApiClientError, apiFetch } from '@/lib/api-client';
import { groupQueryKeys } from '@/lib/queries/groups';

export type CreatePlayerMutationInput = z.input<typeof CreatePlayerInputSchema>;

export type UpdatePlayerMutationVariables = {
  playerId: string;
  input: z.input<typeof UpdatePlayerInputSchema>;
};

const PlayerListSchema = z.array(PlayerDtoSchema);

const ArchivedPlayerDtoSchema = z.object({
  id: z.uuid(),
  archivedAt: z.iso.datetime(),
});

export type ArchivedPlayerDto = z.infer<typeof ArchivedPlayerDtoSchema>;

/** Centralized TanStack Query keys for group player rosters. */
export const playerQueryKeys = {
  all: ['players'] as const,
  byGroup: (groupId: string) => [...playerQueryKeys.all, 'group', groupId] as const,
};

/**
 * Fetches all active players for a specific group (`GET /api/v1/groups/:groupId/players`).
 */
export function usePlayersQuery(groupId: string) {
  return useQuery<PlayerDto[], ApiClientError>({
    queryKey: playerQueryKeys.byGroup(groupId),
    queryFn: () =>
      apiFetch(`/api/v1/groups/${groupId}/players`, {
        method: 'GET',
        schema: PlayerListSchema,
      }),
    enabled: Boolean(groupId),
  });
}

/**
 * Adds a player to a group roster (`POST /api/v1/groups/:groupId/players`)
 * and invalidates both the group's player list and group summaries (`playerCount`).
 */
export function useCreatePlayerMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation<PlayerDto, ApiClientError, CreatePlayerMutationInput>({
    mutationFn: (input) =>
      apiFetch(`/api/v1/groups/${groupId}/players`, {
        method: 'POST',
        json: input,
        schema: PlayerDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.byGroup(groupId) }),
        queryClient.invalidateQueries({ queryKey: groupQueryKeys.all }),
      ]);
    },
  });
}

/**
 * Partially updates an active player's roster details (`PATCH /api/v1/players/:playerId`)
 * and invalidates the group's player list cache.
 */
export function useUpdatePlayerMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation<PlayerDto, ApiClientError, UpdatePlayerMutationVariables>({
    mutationFn: ({ playerId, input }) =>
      apiFetch(`/api/v1/players/${playerId}`, {
        method: 'PATCH',
        json: input,
        schema: PlayerDtoSchema,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: playerQueryKeys.byGroup(groupId) });
    },
  });
}

/**
 * Soft-archives a non-organizer player (`DELETE /api/v1/players/:playerId`)
 * and invalidates both the group's player list and group summaries (`playerCount`).
 */
export function useArchivePlayerMutation(groupId: string) {
  const queryClient = useQueryClient();

  return useMutation<ArchivedPlayerDto, ApiClientError, string>({
    mutationFn: (playerId) =>
      apiFetch(`/api/v1/players/${playerId}`, {
        method: 'DELETE',
        schema: ArchivedPlayerDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.byGroup(groupId) }),
        queryClient.invalidateQueries({ queryKey: groupQueryKeys.all }),
      ]);
    },
  });
}
