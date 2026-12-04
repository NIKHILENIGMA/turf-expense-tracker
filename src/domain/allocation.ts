/**
 * Pure integer-paise payment allocator for `FEAT-04` (and extensible to cross-session FIFO in `FEAT-05`).
 * Framework-free: no Next.js, React, Drizzle, or `server-only` imports.
 */

import { assertPaise, type Paise } from './money';
import { computeNetDuePaise, deriveShareStatus, type ShareStatus } from './share-status';

export type AllocatableShareInput = {
  shareId: string;
  playerId: string;
  sharePaise: Paise;
  creditAppliedPaise: Paise;
  paidPaise: Paise;
  isOrganizer: boolean;
  /** Whether another active pending claim remains on this share after this payment is applied. */
  hasOtherPendingClaim?: boolean;
};

export type ShareAllocationEntry = {
  kind: 'SHARE';
  sessionShareId: string;
  beneficiaryPlayerId: string;
  allocatedPaise: Paise;
  newPaidPaise: Paise;
  nextStatus: ShareStatus;
};

export type CreditAllocationEntry = {
  kind: 'CREDIT';
  sessionShareId: null;
  beneficiaryPlayerId: string;
  allocatedPaise: Paise;
};

export type AllocationEntry = ShareAllocationEntry | CreditAllocationEntry;

export type AllocatePaymentInput = {
  amountPaise: Paise;
  payerPlayerId: string;
  targetShares: readonly AllocatableShareInput[];
};

export type AllocatePaymentResult = {
  amountPaise: Paise;
  allocatedSharePaise: Paise;
  surplusPaise: Paise;
  allocations: AllocationEntry[];
  updatedShares: ShareAllocationEntry[];
};

/**
 * Allocates a positive integer-paise payment sequentially across `targetShares` (skipping
 * organizer self-shares and already-settled shares) and records any leftover amount as a
 * `CREDIT` surplus entry so `Σ(allocations.allocatedPaise) === amountPaise` always holds.
 */
export function allocatePayment(input: AllocatePaymentInput): AllocatePaymentResult {
  const amountPaise = assertPaise(input.amountPaise, 'amountPaise');
  if (amountPaise <= 0) {
    throw new RangeError(`amountPaise must be > 0, received: ${amountPaise}`);
  }

  const payerPlayerId = input.payerPlayerId.trim();
  if (payerPlayerId.length === 0) {
    throw new RangeError('payerPlayerId must be a non-empty string');
  }

  let remainingPaise = amountPaise;
  let allocatedSharePaise = 0;
  const allocations: AllocationEntry[] = [];
  const updatedShares: ShareAllocationEntry[] = [];

  for (const share of input.targetShares) {
    if (remainingPaise <= 0) {
      break;
    }

    const sharePaise = assertPaise(share.sharePaise, 'sharePaise');
    const creditAppliedPaise = assertPaise(share.creditAppliedPaise, 'creditAppliedPaise');
    const paidPaise = assertPaise(share.paidPaise, 'paidPaise');

    if (sharePaise < 0 || creditAppliedPaise < 0 || paidPaise < 0) {
      throw new RangeError('Share monetary fields must be non-negative integers in paise');
    }

    if (share.isOrganizer) {
      continue;
    }

    const netDuePaise = computeNetDuePaise({
      sharePaise,
      creditAppliedPaise,
      paidPaise,
      isOrganizer: false,
    });

    if (netDuePaise <= 0) {
      continue;
    }

    const allocatedPaise = Math.min(remainingPaise, netDuePaise);
    const newPaidPaise = paidPaise + allocatedPaise;
    const nextStatus = deriveShareStatus({
      sharePaise,
      creditAppliedPaise,
      paidPaise: newPaidPaise,
      isOrganizer: false,
      hasPendingClaim: share.hasOtherPendingClaim ?? false,
    });

    const entry: ShareAllocationEntry = {
      kind: 'SHARE',
      sessionShareId: share.shareId,
      beneficiaryPlayerId: share.playerId,
      allocatedPaise,
      newPaidPaise,
      nextStatus,
    };

    allocations.push(entry);
    updatedShares.push(entry);
    allocatedSharePaise += allocatedPaise;
    remainingPaise -= allocatedPaise;
  }

  const surplusPaise = remainingPaise;
  if (surplusPaise > 0) {
    allocations.push({
      kind: 'CREDIT',
      sessionShareId: null,
      beneficiaryPlayerId: payerPlayerId,
      allocatedPaise: surplusPaise,
    });
  }

  return {
    amountPaise,
    allocatedSharePaise,
    surplusPaise,
    allocations,
    updatedShares,
  };
}

export type FifoSortableShare = {
  shareId: string;
  sessionDate: string;
  createdAtIso: string;
};

/**
 * Orders open shares for hybrid FIFO allocation:
 * - Always sorts chronologically by `(sessionDate ASC, createdAtIso ASC, shareId ASC)`.
 * - If `priorityShareId` is provided and present in `openShares`, promotes that share
 *   to index `0` while keeping all remaining shares in strict FIFO order.
 */
export function orderSharesForHybridFifo<T extends FifoSortableShare>(
  openShares: readonly T[],
  priorityShareId?: string | null,
): T[] {
  const sorted = [...openShares].sort((a, b) => {
    const dateCmp = a.sessionDate.localeCompare(b.sessionDate);
    if (dateCmp !== 0) return dateCmp;
    const createdCmp = a.createdAtIso.localeCompare(b.createdAtIso);
    if (createdCmp !== 0) return createdCmp;
    return a.shareId.localeCompare(b.shareId);
  });

  if (!priorityShareId) {
    return sorted;
  }

  const priorityIndex = sorted.findIndex((share) => share.shareId === priorityShareId);
  if (priorityIndex <= 0) {
    return sorted;
  }

  const [priority] = sorted.splice(priorityIndex, 1);
  if (priority) {
    sorted.unshift(priority);
  }
  return sorted;
}

export type CreditApplicationInput = {
  availableCreditPaise: Paise;
  sharePaise: Paise;
  isOrganizer: boolean;
};

export type CreditApplicationResult = {
  creditAppliedPaise: Paise;
  netDuePaise: Paise;
  remainingCreditPaise: Paise;
};

/**
 * Computes how much of a player's credit wallet balance should be automatically applied
 * to a newly published session share (`0` for organizer self-shares).
 */
export function computeCreditApplication(input: CreditApplicationInput): CreditApplicationResult {
  const availableCredit = assertPaise(input.availableCreditPaise, 'availableCreditPaise');
  const share = assertPaise(input.sharePaise, 'sharePaise');

  if (availableCredit < 0) {
    throw new RangeError(`availableCreditPaise must be >= 0, received: ${availableCredit}`);
  }
  if (share < 0) {
    throw new RangeError(`sharePaise must be >= 0, received: ${share}`);
  }

  if (input.isOrganizer || share === 0 || availableCredit === 0) {
    return {
      creditAppliedPaise: 0,
      netDuePaise: input.isOrganizer ? 0 : share,
      remainingCreditPaise: availableCredit,
    };
  }

  const creditAppliedPaise = Math.min(availableCredit, share);
  return {
    creditAppliedPaise,
    netDuePaise: share - creditAppliedPaise,
    remainingCreditPaise: availableCredit - creditAppliedPaise,
  };
}

export type ReversalErrorCode = 'CREDIT_ALREADY_SPENT';

export class ReversalError extends Error {
  readonly code: ReversalErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: ReversalErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ReversalError';
    this.code = code;
    this.details = details;
  }
}

export type ReversalAllocationInput = {
  kind: 'SHARE' | 'CREDIT';
  sessionShareId: string | null;
  allocatedPaise: Paise;
};

export type ReversibleShareInput = {
  shareId: string;
  sessionId: string;
  sessionStatus: 'DRAFT' | 'PUBLISHED' | 'SETTLED';
  sharePaise: Paise;
  creditAppliedPaise: Paise;
  paidPaise: Paise;
  isOrganizer: boolean;
  hasPendingClaim?: boolean;
};

export type ReversalShareUpdate = {
  shareId: string;
  sessionId: string;
  revertedPaise: Paise;
  newPaidPaise: Paise;
  nextStatus: ShareStatus;
};

export type PlanPaymentReversalInput = {
  paymentAmountPaise: Paise;
  currentCreditBalancePaise: Paise;
  allocations: readonly ReversalAllocationInput[];
  affectedShares: readonly ReversibleShareInput[];
};

export type PlanPaymentReversalResult = {
  revertedSharePaise: Paise;
  reversedSurplusPaise: Paise;
  creditDeltaPaise: Paise;
  newCreditBalancePaise: Paise;
  shareUpdates: ReversalShareUpdate[];
  reopenedSessionIds: string[];
};

/**
 * Plans the exact share rollbacks, credit wallet deduction, and session reopenings
 * required to reverse an `APPROVED` payment without ever driving `creditBalancePaise < 0`.
 */
export function planPaymentReversal(input: PlanPaymentReversalInput): PlanPaymentReversalResult {
  const paymentAmount = assertPaise(input.paymentAmountPaise, 'paymentAmountPaise');
  const currentCredit = assertPaise(input.currentCreditBalancePaise, 'currentCreditBalancePaise');

  if (paymentAmount <= 0) {
    throw new RangeError(`paymentAmountPaise must be > 0, received: ${paymentAmount}`);
  }
  if (currentCredit < 0) {
    throw new RangeError(`currentCreditBalancePaise must be >= 0, received: ${currentCredit}`);
  }

  let reversedSurplusPaise = 0;
  let revertedSharePaise = 0;
  const allocatedByShareId = new Map<string, Paise>();

  for (const alloc of input.allocations) {
    const allocated = assertPaise(alloc.allocatedPaise, 'allocatedPaise');
    if (allocated <= 0) {
      throw new RangeError(`allocatedPaise must be > 0, received: ${allocated}`);
    }

    if (alloc.kind === 'CREDIT') {
      reversedSurplusPaise += allocated;
    } else if (alloc.sessionShareId) {
      revertedSharePaise += allocated;
      allocatedByShareId.set(
        alloc.sessionShareId,
        (allocatedByShareId.get(alloc.sessionShareId) ?? 0) + allocated,
      );
    }
  }

  if (reversedSurplusPaise > 0 && currentCredit < reversedSurplusPaise) {
    const shortfallPaise = reversedSurplusPaise - currentCredit;
    throw new ReversalError(
      'CREDIT_ALREADY_SPENT',
      'Cannot reverse payment because part of its surplus credit has already been applied to a newer session',
      {
        surplusPaise: reversedSurplusPaise,
        currentCreditBalancePaise: currentCredit,
        shortfallPaise,
      },
    );
  }

  const shareMap = new Map(input.affectedShares.map((s) => [s.shareId, s]));
  const shareUpdates: ReversalShareUpdate[] = [];
  const reopenedSet = new Set<string>();

  for (const [shareId, revertedPaise] of allocatedByShareId.entries()) {
    const share = shareMap.get(shareId);
    if (!share) {
      continue;
    }

    const newPaidPaise = Math.max(0, share.paidPaise - revertedPaise);
    const nextStatus = deriveShareStatus({
      sharePaise: share.sharePaise,
      creditAppliedPaise: share.creditAppliedPaise,
      paidPaise: newPaidPaise,
      isOrganizer: share.isOrganizer,
      hasPendingClaim: share.hasPendingClaim ?? false,
    });

    shareUpdates.push({
      shareId: share.shareId,
      sessionId: share.sessionId,
      revertedPaise,
      newPaidPaise,
      nextStatus,
    });

    if (share.sessionStatus === 'SETTLED' && nextStatus !== 'SETTLED') {
      reopenedSet.add(share.sessionId);
    }
  }

  return {
    revertedSharePaise,
    reversedSurplusPaise,
    creditDeltaPaise: reversedSurplusPaise > 0 ? -reversedSurplusPaise : 0,
    newCreditBalancePaise: currentCredit - reversedSurplusPaise,
    shareUpdates,
    reopenedSessionIds: [...reopenedSet],
  };
}
