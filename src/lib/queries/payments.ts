'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { type PlayerLedgerDto, PlayerLedgerDtoSchema } from '@/contracts/ledger';
import {
  type ApprovePaymentResultDto,
  ApprovePaymentResultDtoSchema,
  type RecordDirectPaymentInputSchema,
  type RecordPaymentResultDto,
  RecordPaymentResultDtoSchema,
  type RejectPaymentResultDto,
  RejectPaymentResultDtoSchema,
  type ReversePaymentInputSchema,
  type ReversePaymentResultDto,
  ReversePaymentResultDtoSchema,
  type VerificationQueueDto,
  VerificationQueueDtoSchema,
} from '@/contracts/payments';
import { type ApiClientError, apiFetch } from '@/lib/api-client';
import { playerQueryKeys } from '@/lib/queries/players';
import { sessionQueryKeys } from '@/lib/queries/sessions';

/** Background polling interval for organizer verification queue while visible. */
export const QUEUE_POLL_INTERVAL_MS = 30_000;

export type ApprovePaymentMutationInput = {
  paymentId: string;
  amountPaise?: number;
};

export type RejectPaymentMutationInput = {
  paymentId: string;
  reason?: string | null;
};

export type RecordDirectPaymentPayload = z.input<typeof RecordDirectPaymentInputSchema>;

export type RecordPaymentMutationInput = {
  playerId: string;
  input: RecordDirectPaymentPayload;
};

export type ReversePaymentMutationInput = {
  paymentId: string;
  input: z.input<typeof ReversePaymentInputSchema>;
};

/** Centralized TanStack Query keys for organizer verification queues, payments, and player ledgers. */
export const paymentQueryKeys = {
  all: ['payments'] as const,
  queue: (groupId: string) => [...paymentQueryKeys.all, 'queue', groupId] as const,
  playerLedger: (playerId: string) => [...paymentQueryKeys.all, 'player-ledger', playerId] as const,
};

/**
 * Fetches an organizer-owned player's full financial ledger
 * (`GET /api/v1/players/:playerId/ledger`).
 */
export function usePlayerLedgerQuery(playerId: string) {
  return useQuery<PlayerLedgerDto, ApiClientError>({
    queryKey: paymentQueryKeys.playerLedger(playerId),
    queryFn: () =>
      apiFetch(`/api/v1/players/${encodeURIComponent(playerId)}/ledger`, {
        method: 'GET',
        schema: PlayerLedgerDtoSchema,
      }),
    enabled: Boolean(playerId),
  });
}

/**
 * Fetches and polls pending payment claims for an organizer-owned group
 * (`GET /api/v1/groups/:groupId/queue`) every 30 seconds while visible.
 */
export function useGroupQueueQuery(groupId: string) {
  return useQuery<VerificationQueueDto, ApiClientError>({
    queryKey: paymentQueryKeys.queue(groupId),
    queryFn: () =>
      apiFetch(`/api/v1/groups/${encodeURIComponent(groupId)}/queue`, {
        method: 'GET',
        schema: VerificationQueueDtoSchema,
      }),
    enabled: Boolean(groupId),
    refetchInterval: QUEUE_POLL_INTERVAL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  });
}

/**
 * Approves a pending payment claim with an optional edited `amountPaise`
 * (`POST /api/v1/payments/:paymentId/approve`) and invalidates payment + session caches.
 */
export function useApprovePaymentMutation() {
  const queryClient = useQueryClient();

  return useMutation<ApprovePaymentResultDto, ApiClientError, ApprovePaymentMutationInput>({
    mutationFn: ({ paymentId, amountPaise }) =>
      apiFetch(`/api/v1/payments/${encodeURIComponent(paymentId)}/approve`, {
        method: 'POST',
        json: amountPaise !== undefined ? { amountPaise } : {},
        schema: ApprovePaymentResultDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: paymentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.all }),
      ]);
    },
  });
}

/**
 * Rejects a pending payment claim with an optional reason
 * (`POST /api/v1/payments/:paymentId/reject`) and invalidates payment + session caches.
 */
export function useRejectPaymentMutation() {
  const queryClient = useQueryClient();

  return useMutation<RejectPaymentResultDto, ApiClientError, RejectPaymentMutationInput>({
    mutationFn: ({ paymentId, reason }) =>
      apiFetch(`/api/v1/payments/${encodeURIComponent(paymentId)}/reject`, {
        method: 'POST',
        json: { reason: reason ?? null },
        schema: RejectPaymentResultDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: paymentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.all }),
      ]);
    },
  });
}

/**
 * Records a direct organizer-verified cash or UPI payment for a player
 * (`POST /api/v1/players/:playerId/payments`) and invalidates payment, session, and player caches.
 */
export function useRecordPaymentMutation() {
  const queryClient = useQueryClient();

  return useMutation<RecordPaymentResultDto, ApiClientError, RecordPaymentMutationInput>({
    mutationFn: ({ playerId, input }) =>
      apiFetch(`/api/v1/players/${encodeURIComponent(playerId)}/payments`, {
        method: 'POST',
        json: input,
        schema: RecordPaymentResultDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: paymentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.all }),
      ]);
    },
  });
}

/**
 * Reverses an approved non-reversal payment via compensating entries
 * (`POST /api/v1/payments/:paymentId/reverse`) and invalidates payment, session, and player caches.
 */
export function useReversePaymentMutation() {
  const queryClient = useQueryClient();

  return useMutation<ReversePaymentResultDto, ApiClientError, ReversePaymentMutationInput>({
    mutationFn: ({ paymentId, input }) =>
      apiFetch(`/api/v1/payments/${encodeURIComponent(paymentId)}/reverse`, {
        method: 'POST',
        json: input,
        schema: ReversePaymentResultDtoSchema,
      }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: paymentQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: sessionQueryKeys.all }),
        queryClient.invalidateQueries({ queryKey: playerQueryKeys.all }),
      ]);
    },
  });
}
