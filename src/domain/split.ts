/**
 * Pure integer-paise weighted split engine (FEAT-02).
 *
 * Framework-free domain module shared between backend services and browser live preview.
 * Uses exact BigInt intermediate numerators and integer remainders so there is zero
 * floating-point drift and exact paise conservation (`Σ sharePaise + unrecoveredPaise === totalPaise`).
 */

import { assertPaise, formatInr, type Paise } from './money';

export const FULL_WEIGHT_BP = 10_000;
export const CUSTOM_WEIGHT_BP = 0;
export const MIN_STUDENT_WEIGHT_BP = 3_000;
export const MAX_STUDENT_WEIGHT_BP = 7_000;

export type SplitTier = 'FULL' | 'STUDENT' | 'CUSTOM';

export type SplitAttendeeInput = {
  playerId: string;
  tier: SplitTier;
  customPaise?: Paise | null;
};

export type SplitCalculationInput = {
  totalPaise: Paise;
  studentWeightBp: number;
  attendees: readonly SplitAttendeeInput[];
};

export type ComputedShare = {
  playerId: string;
  tier: SplitTier;
  weightBp: number;
  customPaise: Paise | null;
  sharePaise: Paise;
};

export type SplitWarning = {
  code: 'UNRECOVERED_GAP';
  message: string;
  unrecoveredPaise: Paise;
};

export type SplitCalculationResult = {
  totalPaise: Paise;
  customTotalPaise: Paise;
  weightedPoolPaise: Paise;
  allocatedTotalPaise: Paise;
  unrecoveredPaise: Paise;
  studentWeightBp: number;
  remainderRecipientTier: 'FULL' | 'STUDENT' | null;
  warnings: SplitWarning[];
  shares: ComputedShare[];
};

export type SplitErrorCode =
  | 'NON_POSITIVE_TOTAL'
  | 'INVALID_STUDENT_WEIGHT'
  | 'EMPTY_ATTENDEES'
  | 'DUPLICATE_PLAYER'
  | 'INVALID_CUSTOM_AMOUNT'
  | 'CUSTOM_EXCEEDS_TOTAL';

/** Typed domain error thrown when weighted split inputs violate business invariants. */
export class SplitError extends Error {
  readonly code: SplitErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: SplitErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'SplitError';
    this.code = code;
    this.details = details;
  }
}

type WorkingShare = {
  playerId: string;
  tier: SplitTier;
  weightBp: number;
  customPaise: Paise | null;
  sharePaise: Paise;
  remainder: bigint;
};

/**
 * Computes exact integer-paise shares for a turf session.
 *
 * - `CUSTOM` attendees receive their fixed `customPaise` (`weightBp = 0`).
 * - Remaining pool (`T - F`) is split proportionally across `FULL` (`10,000` bp) and
 *   `STUDENT` (`studentWeightBp` bp) attendees using exact integer division.
 * - Leftover paise after flooring are distributed `+1` paisa at a time to `FULL`-tier
 *   attendees ordered by largest exact remainder, tie-broken lexicographically by `playerId`.
 *   If no `FULL`-tier attendees exist, leftover paise fall back to `STUDENT`-tier attendees
 *   using the same deterministic ordering.
 * - If all attendees are `CUSTOM` and `F < T`, returns `unrecoveredPaise = T - F` with an
 *   `UNRECOVERED_GAP` warning.
 */
export function calculateWeightedSplit(input: SplitCalculationInput): SplitCalculationResult {
  const { totalPaise, studentWeightBp, attendees } = input;

  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw new SplitError(
      'NON_POSITIVE_TOTAL',
      'Session total must be greater than ₹0 before calculating shares',
    );
  }

  if (
    !Number.isSafeInteger(studentWeightBp) ||
    studentWeightBp < MIN_STUDENT_WEIGHT_BP ||
    studentWeightBp > MAX_STUDENT_WEIGHT_BP
  ) {
    throw new SplitError(
      'INVALID_STUDENT_WEIGHT',
      `Student weight must be an integer between ${MIN_STUDENT_WEIGHT_BP} and ${MAX_STUDENT_WEIGHT_BP} basis points`,
    );
  }

  if (attendees.length === 0) {
    throw new SplitError(
      'EMPTY_ATTENDEES',
      'At least one attendee is required to calculate session shares',
    );
  }

  const seenPlayerIds = new Set<string>();
  let customTotalPaise = 0;
  let totalWeightBp = 0;

  const working: WorkingShare[] = [];

  for (const attendee of attendees) {
    if (seenPlayerIds.has(attendee.playerId)) {
      throw new SplitError(
        'DUPLICATE_PLAYER',
        `Duplicate player in attendee list: ${attendee.playerId}`,
        { playerId: attendee.playerId },
      );
    }
    seenPlayerIds.add(attendee.playerId);

    const customValue = attendee.customPaise ?? null;

    if (attendee.tier === 'CUSTOM') {
      if (customValue === null || !Number.isSafeInteger(customValue) || customValue <= 0) {
        throw new SplitError(
          'INVALID_CUSTOM_AMOUNT',
          'Custom-tier attendees must have a fixed amount greater than ₹0',
          { playerId: attendee.playerId },
        );
      }
      customTotalPaise = assertPaise(customTotalPaise + customValue, 'customTotalPaise');
      working.push({
        playerId: attendee.playerId,
        tier: 'CUSTOM',
        weightBp: CUSTOM_WEIGHT_BP,
        customPaise: customValue,
        sharePaise: customValue,
        remainder: BigInt(0),
      });
      continue;
    }

    if (customValue !== null) {
      throw new SplitError(
        'INVALID_CUSTOM_AMOUNT',
        'Custom amount is only allowed when attendee tier is CUSTOM',
        { playerId: attendee.playerId },
      );
    }

    const weightBp = attendee.tier === 'FULL' ? FULL_WEIGHT_BP : studentWeightBp;
    totalWeightBp += weightBp;
    working.push({
      playerId: attendee.playerId,
      tier: attendee.tier,
      weightBp,
      customPaise: null,
      sharePaise: 0,
      remainder: BigInt(0),
    });
  }

  if (customTotalPaise > totalPaise) {
    throw new SplitError(
      'CUSTOM_EXCEEDS_TOTAL',
      `Fixed custom shares (${formatInr(customTotalPaise)}) exceed session total (${formatInr(totalPaise)})`,
      {
        customTotalPaise,
        totalPaise,
        overflowPaise: customTotalPaise - totalPaise,
      },
    );
  }

  const weightedPoolPaise = totalPaise - customTotalPaise;

  // All attendees are CUSTOM (no weighted pool recipients).
  if (totalWeightBp === 0) {
    const unrecoveredPaise = weightedPoolPaise;
    const warnings: SplitWarning[] =
      unrecoveredPaise > 0
        ? [
            {
              code: 'UNRECOVERED_GAP',
              message: `Fixed custom shares leave ${formatInr(unrecoveredPaise)} unrecovered out of ${formatInr(totalPaise)}`,
              unrecoveredPaise,
            },
          ]
        : [];

    return {
      totalPaise,
      customTotalPaise,
      weightedPoolPaise,
      allocatedTotalPaise: customTotalPaise,
      unrecoveredPaise,
      studentWeightBp,
      remainderRecipientTier: null,
      warnings,
      shares: working.map(({ playerId, tier, weightBp, customPaise, sharePaise }) => ({
        playerId,
        tier,
        weightBp,
        customPaise,
        sharePaise,
      })),
    };
  }

  const bigPool = BigInt(weightedPoolPaise);
  const bigTotalWeight = BigInt(totalWeightBp);
  let weightedAllocated = 0;

  for (const row of working) {
    if (row.tier === 'CUSTOM') {
      continue;
    }
    const numerator = bigPool * BigInt(row.weightBp);
    const baseShare = Number(numerator / bigTotalWeight);
    row.sharePaise = assertPaise(baseShare, 'sharePaise');
    row.remainder = numerator % bigTotalWeight;
    weightedAllocated += baseShare;
  }

  const leftoverPaise = weightedPoolPaise - weightedAllocated;
  const fullRecipients = working.filter((row) => row.tier === 'FULL');
  const studentRecipients = working.filter((row) => row.tier === 'STUDENT');
  const remainderRecipientTier: 'FULL' | 'STUDENT' = fullRecipients.length > 0 ? 'FULL' : 'STUDENT';
  const recipients = fullRecipients.length > 0 ? fullRecipients : studentRecipients;

  if (leftoverPaise > 0 && recipients.length > 0) {
    const ordered = [...recipients].sort((a, b) => {
      if (b.remainder !== a.remainder) {
        return b.remainder > a.remainder ? 1 : -1;
      }
      if (a.playerId < b.playerId) return -1;
      if (a.playerId > b.playerId) return 1;
      return 0;
    });

    for (let i = 0; i < leftoverPaise; i += 1) {
      const target = ordered[i % ordered.length];
      if (target) {
        target.sharePaise = assertPaise(target.sharePaise + 1, 'sharePaise');
      }
    }
  }

  const shares: ComputedShare[] = working.map(
    ({ playerId, tier, weightBp, customPaise, sharePaise }) => ({
      playerId,
      tier,
      weightBp,
      customPaise,
      sharePaise,
    }),
  );

  const allocatedTotalPaise = shares.reduce((sum, item) => sum + item.sharePaise, 0);

  return {
    totalPaise,
    customTotalPaise,
    weightedPoolPaise,
    allocatedTotalPaise,
    unrecoveredPaise: totalPaise - allocatedTotalPaise,
    studentWeightBp,
    remainderRecipientTier,
    warnings: [],
    shares,
  };
}
