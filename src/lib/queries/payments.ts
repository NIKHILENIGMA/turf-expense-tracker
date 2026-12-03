'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import {
  type ApprovePaymentResultDto,
  ApprovePaymentResultDtoSchema,
  type RecordDirectPaymentInputSchema,
  type RecordPaymentResultDto,
  RecordPaymentResultDtoSchema,
  type RejectPaymentResultDto,
  RejectPaymentResultDtoSchema,
  type VerificationQueueDto,
  VerificationQueueDtoSchema,
} from '@/contracts/payments';
import { type ApiClientError, apiFetch } from '@/lib/api-client';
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

/** Centralized TanStack Query keys for organizer verification queues and payments. */
export const paymentQueryKeys = {
  all: ['payments'] as const,
  queue: (groupId: string) => [...paymentQueryKeys.all, 'queue', groupId] as const,
};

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
 * (`POST /api/v1/players/:playerId/payments`) and invalidates payment + session caches.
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
      ]);
    },
  });
}
