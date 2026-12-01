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
