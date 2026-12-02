/**
 * Pure session-share status and net-due derivation helpers.
 * Implements `docs/ARCHITECTURE.md` §3.2 Invariant 4 without framework or DB imports.
 */

import { assertPaise, type Paise } from './money';

export type ShareStatus = 'UNPAID' | 'PARTIAL' | 'PENDING_VERIFICATION' | 'SETTLED';

export type DeriveShareStatusInput = {
  sharePaise: Paise;
  creditAppliedPaise: Paise;
  paidPaise: Paise;
  isOrganizer: boolean;
  hasPendingClaim?: boolean;
};

/**
 * Derives the canonical status of a `session_shares` row:
 * - Organizer self-share is always `SETTLED`.
 * - If `paidPaise + creditAppliedPaise >= sharePaise`, status is `SETTLED`.
 * - Else if there is a pending player claim, status is `PENDING_VERIFICATION`.
 * - Else if `paidPaise + creditAppliedPaise > 0`, status is `PARTIAL`.
 * - Otherwise `UNPAID`.
 */
export function deriveShareStatus(input: DeriveShareStatusInput): ShareStatus {
  const share = assertPaise(input.sharePaise, 'sharePaise');
  const credit = assertPaise(input.creditAppliedPaise, 'creditAppliedPaise');
  const paid = assertPaise(input.paidPaise, 'paidPaise');

  if (input.isOrganizer) {
    return 'SETTLED';
  }

  const covered = paid + credit;
  if (covered >= share) {
    return 'SETTLED';
  }

  if (input.hasPendingClaim) {
    return 'PENDING_VERIFICATION';
  }

  if (covered > 0) {
    return 'PARTIAL';
  }

  return 'UNPAID';
}

/**
 * Computes the remaining net amount due (in integer paise) for a session share.
 * Always returns `0` for the organizer's self-share or fully covered shares.
 */
export function computeNetDuePaise(input: {
  sharePaise: Paise;
  creditAppliedPaise: Paise;
  paidPaise: Paise;
  isOrganizer?: boolean;
}): Paise {
  const share = assertPaise(input.sharePaise, 'sharePaise');
  const credit = assertPaise(input.creditAppliedPaise, 'creditAppliedPaise');
  const paid = assertPaise(input.paidPaise, 'paidPaise');

  if (input.isOrganizer) {
    return 0;
  }

  return Math.max(0, share - credit - paid);
}

export type RecoveryShareInput = {
  sharePaise: Paise;
  creditAppliedPaise: Paise;
  paidPaise: Paise;
  isOrganizer: boolean;
  pendingClaimPaise?: Paise;
};

export type RecoverySummary = {
  totalPaise: Paise;
  confirmedPaise: Paise;
  pendingPaise: Paise;
  remainingPaise: Paise;
  confirmedPercent: number;
  pendingPercent: number;
  settledCount: number;
  pendingCount: number;
  unpaidCount: number;
  totalAttendeeCount: number;
};

/**
 * Computes dual-segment session recovery metrics in integer paise:
 * - `confirmedPaise`: organizer self-share + approved payments + applied credits (capped per share).
 * - `pendingPaise`: unapproved player claims, capped per share at that share's remaining `netDuePaise`.
 * - `confirmedPercent + pendingPercent <= 100` is guaranteed for all inputs.
 */
export function calculateRecoverySummary(
  shares: readonly RecoveryShareInput[],
  totalPaise: Paise,
): RecoverySummary {
  const total = assertPaise(totalPaise, 'totalPaise');
  if (total < 0) {
    throw new RangeError(`totalPaise must be >= 0, received: ${total}`);
  }

  let rawConfirmed = 0;
  let rawPending = 0;
  let settledCount = 0;
  let pendingCount = 0;
  let unpaidCount = 0;

  for (const share of shares) {
    const shareAmount = assertPaise(share.sharePaise, 'sharePaise');
    const credit = assertPaise(share.creditAppliedPaise, 'creditAppliedPaise');
    const paid = assertPaise(share.paidPaise, 'paidPaise');
    const pendingClaim = assertPaise(share.pendingClaimPaise ?? 0, 'pendingClaimPaise');

    if (pendingClaim < 0) {
      throw new RangeError(`pendingClaimPaise must be >= 0, received: ${pendingClaim}`);
    }

    const confirmedForShare = share.isOrganizer
      ? shareAmount
      : Math.min(shareAmount, paid + credit);
    rawConfirmed += confirmedForShare;

    const netDue = computeNetDuePaise(share);
    if (netDue > 0 && pendingClaim > 0) {
      rawPending += Math.min(netDue, pendingClaim);
    }

    const status = deriveShareStatus({
      sharePaise: shareAmount,
      creditAppliedPaise: credit,
      paidPaise: paid,
      isOrganizer: share.isOrganizer,
      hasPendingClaim: pendingClaim > 0,
    });

    if (status === 'SETTLED') {
      settledCount += 1;
    } else if (status === 'PENDING_VERIFICATION') {
      pendingCount += 1;
    } else {
      unpaidCount += 1;
    }
  }

  const confirmedPaise = Math.min(total, rawConfirmed);
  const remainingPaise = Math.max(0, total - confirmedPaise);
  const pendingPaise = Math.min(remainingPaise, rawPending);

  const confirmedPercent =
    total === 0 ? 0 : Math.min(100, Math.round((confirmedPaise * 100) / total));
  const pendingPercent =
    total === 0 ? 0 : Math.min(100 - confirmedPercent, Math.round((pendingPaise * 100) / total));

  return {
    totalPaise: total,
    confirmedPaise,
    pendingPaise,
    remainingPaise,
    confirmedPercent,
    pendingPercent,
    settledCount,
    pendingCount,
    unpaidCount,
    totalAttendeeCount: shares.length,
  };
}
