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
