import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  CUSTOM_WEIGHT_BP,
  calculateWeightedSplit,
  FULL_WEIGHT_BP,
  MAX_STUDENT_WEIGHT_BP,
  MIN_STUDENT_WEIGHT_BP,
  type SplitAttendeeInput,
  SplitError,
  type SplitTier,
} from '@/domain/split';

function shareMap(
  shares: ReadonlyArray<{ playerId: string; sharePaise: number }>,
): Record<string, number> {
  const result: Record<string, number> = {};
  for (const share of shares) {
    result[share.playerId] = share.sharePaise;
  }
  return result;
}

describe('calculateWeightedSplit (deterministic unit tests)', () => {
  it('matches the PRD canonical example: 8 FULL + 4 STUDENT on ₹2,180 @ 50% = ₹218 / ₹109', () => {
    const attendees: SplitAttendeeInput[] = [
      ...Array.from({ length: 8 }, (_, i) => ({
        playerId: `full-${String(i + 1).padStart(2, '0')}`,
        tier: 'FULL' as const,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        playerId: `student-${String(i + 1).padStart(2, '0')}`,
        tier: 'STUDENT' as const,
      })),
    ];

    const result = calculateWeightedSplit({
      totalPaise: 218_000,
      studentWeightBp: 5_000,
      attendees,
    });

    expect(result.totalPaise).toBe(218_000);
    expect(result.customTotalPaise).toBe(0);
    expect(result.weightedPoolPaise).toBe(218_000);
    expect(result.allocatedTotalPaise).toBe(218_000);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.studentWeightBp).toBe(5_000);
    expect(result.remainderRecipientTier).toBe('FULL');
    expect(result.warnings).toEqual([]);

    const fullShares = result.shares.filter((s) => s.tier === 'FULL');
    const studentShares = result.shares.filter((s) => s.tier === 'STUDENT');

    expect(fullShares).toHaveLength(8);
    expect(studentShares).toHaveLength(4);
    expect(fullShares.every((s) => s.sharePaise === 21_800 && s.weightBp === FULL_WEIGHT_BP)).toBe(
      true,
    );
    expect(studentShares.every((s) => s.sharePaise === 10_900 && s.weightBp === 5_000)).toBe(true);
  });

  it('distributes odd paise remainders to FULL attendees with deterministic playerId tie-breaking', () => {
    const attendees: SplitAttendeeInput[] = [
      { playerId: 'p-charlie', tier: 'FULL' },
      { playerId: 'p-alpha', tier: 'FULL' },
      { playerId: 'p-bravo', tier: 'FULL' },
    ];

    const result = calculateWeightedSplit({
      totalPaise: 100,
      studentWeightBp: 5_000,
      attendees,
    });

    expect(result.allocatedTotalPaise).toBe(100);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.remainderRecipientTier).toBe('FULL');
    expect(shareMap(result.shares)).toEqual({
      'p-alpha': 34,
      'p-bravo': 33,
      'p-charlie': 33,
    });
  });

  it('routes leftover paise exclusively to FULL attendees even when STUDENT attendees exist', () => {
    // 1 FULL (10000) + 3 STUDENT (5000 each) => totalWeight = 25000
    // pool = 101 paise:
    //   FULL exact = 40.4 => floor 40
    //   each STUDENT exact = 20.2 => floor 20 (x3 = 60)
    //   leftover = 101 - 100 = 1 paisa => goes to FULL (41)
    const result = calculateWeightedSplit({
      totalPaise: 101,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 's-1', tier: 'STUDENT' },
        { playerId: 's-2', tier: 'STUDENT' },
        { playerId: 's-3', tier: 'STUDENT' },
        { playerId: 'f-1', tier: 'FULL' },
      ],
    });

    expect(result.remainderRecipientTier).toBe('FULL');
    expect(result.allocatedTotalPaise).toBe(101);
    expect(shareMap(result.shares)).toEqual({
      'f-1': 41,
      's-1': 20,
      's-2': 20,
      's-3': 20,
    });
  });

  it('round-robins leftover paise across FULL attendees when leftover exceeds FULL count', () => {
    // 1 FULL (10000) + 5 STUDENT (5000 each) => totalWeight = 35000
    // pool = 10 paise:
    //   FULL floor = floor(100000 / 35000) = 2
    //   each STUDENT floor = floor(50000 / 35000) = 1 (x5 = 5)
    //   leftover = 10 - 7 = 3 paise (> 1 FULL recipient) => all 3 go to FULL => 5
    const result = calculateWeightedSplit({
      totalPaise: 10,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 'f-1', tier: 'FULL' },
        { playerId: 's-1', tier: 'STUDENT' },
        { playerId: 's-2', tier: 'STUDENT' },
        { playerId: 's-3', tier: 'STUDENT' },
        { playerId: 's-4', tier: 'STUDENT' },
        { playerId: 's-5', tier: 'STUDENT' },
      ],
    });

    expect(result.allocatedTotalPaise).toBe(10);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.remainderRecipientTier).toBe('FULL');
    expect(shareMap(result.shares)).toEqual({
      'f-1': 5,
      's-1': 1,
      's-2': 1,
      's-3': 1,
      's-4': 1,
      's-5': 1,
    });
  });

  it('falls back to STUDENT-tier largest-remainder distribution when 0 FULL attendees exist', () => {
    const result = calculateWeightedSplit({
      totalPaise: 100,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 's-charlie', tier: 'STUDENT' },
        { playerId: 's-alpha', tier: 'STUDENT' },
        { playerId: 's-bravo', tier: 'STUDENT' },
      ],
    });

    expect(result.allocatedTotalPaise).toBe(100);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.remainderRecipientTier).toBe('STUDENT');
    expect(shareMap(result.shares)).toEqual({
      's-alpha': 34,
      's-bravo': 33,
      's-charlie': 33,
    });
  });

  it('combines CUSTOM fixed shares with weighted FULL and STUDENT shares', () => {
    const result = calculateWeightedSplit({
      totalPaise: 100_000,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 'c-1', tier: 'CUSTOM', customPaise: 25_000 },
        { playerId: 'f-1', tier: 'FULL' },
        { playerId: 's-1', tier: 'STUDENT' },
      ],
    });

    // Pool = 75,000 split 10000:5000 => FULL = 50,000, STUDENT = 25,000
    expect(result.customTotalPaise).toBe(25_000);
    expect(result.weightedPoolPaise).toBe(75_000);
    expect(result.allocatedTotalPaise).toBe(100_000);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.remainderRecipientTier).toBe('FULL');
    expect(shareMap(result.shares)).toEqual({
      'c-1': 25_000,
      'f-1': 50_000,
      's-1': 25_000,
    });

    const customShare = result.shares.find((s) => s.playerId === 'c-1');
    expect(customShare?.weightBp).toBe(CUSTOM_WEIGHT_BP);
    expect(customShare?.customPaise).toBe(25_000);
  });

  it('handles CUSTOM equaling totalPaise when weighted attendees are also present', () => {
    const result = calculateWeightedSplit({
      totalPaise: 50_000,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 'c-1', tier: 'CUSTOM', customPaise: 50_000 },
        { playerId: 'f-1', tier: 'FULL' },
      ],
    });

    expect(result.weightedPoolPaise).toBe(0);
    expect(result.allocatedTotalPaise).toBe(50_000);
    expect(result.unrecoveredPaise).toBe(0);
    expect(shareMap(result.shares)).toEqual({
      'c-1': 50_000,
      'f-1': 0,
    });
  });

  it('handles all-CUSTOM exact match with zero unrecovered gap and no warnings', () => {
    const result = calculateWeightedSplit({
      totalPaise: 60_000,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 'c-1', tier: 'CUSTOM', customPaise: 40_000 },
        { playerId: 'c-2', tier: 'CUSTOM', customPaise: 20_000 },
      ],
    });

    expect(result.customTotalPaise).toBe(60_000);
    expect(result.weightedPoolPaise).toBe(0);
    expect(result.allocatedTotalPaise).toBe(60_000);
    expect(result.unrecoveredPaise).toBe(0);
    expect(result.remainderRecipientTier).toBeNull();
    expect(result.warnings).toEqual([]);
  });

  it('reports UNRECOVERED_GAP warning when all attendees are CUSTOM and sum < totalPaise', () => {
    const result = calculateWeightedSplit({
      totalPaise: 100_000,
      studentWeightBp: 5_000,
      attendees: [
        { playerId: 'c-1', tier: 'CUSTOM', customPaise: 30_000 },
        { playerId: 'c-2', tier: 'CUSTOM', customPaise: 20_000 },
      ],
    });

    expect(result.customTotalPaise).toBe(50_000);
    expect(result.allocatedTotalPaise).toBe(50_000);
    expect(result.unrecoveredPaise).toBe(50_000);
    expect(result.remainderRecipientTier).toBeNull();
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe('UNRECOVERED_GAP');
    expect(result.warnings[0]?.unrecoveredPaise).toBe(50_000);
  });

  it('rejects CUSTOM_EXCEEDS_TOTAL when fixed custom shares exceed session total', () => {
    expect(() =>
      calculateWeightedSplit({
        totalPaise: 50_000,
        studentWeightBp: 5_000,
        attendees: [
          { playerId: 'c-1', tier: 'CUSTOM', customPaise: 30_000 },
          { playerId: 'c-2', tier: 'CUSTOM', customPaise: 25_000 },
        ],
      }),
    ).toThrow(SplitError);

    try {
      calculateWeightedSplit({
        totalPaise: 50_000,
        studentWeightBp: 5_000,
        attendees: [
          { playerId: 'c-1', tier: 'CUSTOM', customPaise: 30_000 },
          { playerId: 'c-2', tier: 'CUSTOM', customPaise: 25_000 },
        ],
      });
    } catch (err) {
      expect(err).toBeInstanceOf(SplitError);
      const splitErr = err as SplitError;
      expect(splitErr.code).toBe('CUSTOM_EXCEEDS_TOTAL');
      expect(splitErr.details).toEqual({
        customTotalPaise: 55_000,
        totalPaise: 50_000,
        overflowPaise: 5_000,
      });
    }
  });

  it('rejects invalid inputs with specific SplitError codes', () => {
    const expectCode = (fn: () => unknown, expectedCode: SplitError['code']) => {
      try {
        fn();
        expect.unreachable(`Expected SplitError with code ${expectedCode}`);
      } catch (err) {
        expect(err).toBeInstanceOf(SplitError);
        expect((err as SplitError).code).toBe(expectedCode);
      }
    };

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 0,
          studentWeightBp: 5_000,
          attendees: [{ playerId: 'p-1', tier: 'FULL' }],
        }),
      'NON_POSITIVE_TOTAL',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: -100,
          studentWeightBp: 5_000,
          attendees: [{ playerId: 'p-1', tier: 'FULL' }],
        }),
      'NON_POSITIVE_TOTAL',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 100.5,
          studentWeightBp: 5_000,
          attendees: [{ playerId: 'p-1', tier: 'FULL' }],
        }),
      'NON_POSITIVE_TOTAL',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: MIN_STUDENT_WEIGHT_BP - 1,
          attendees: [{ playerId: 'p-1', tier: 'FULL' }],
        }),
      'INVALID_STUDENT_WEIGHT',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: MAX_STUDENT_WEIGHT_BP + 1,
          attendees: [{ playerId: 'p-1', tier: 'FULL' }],
        }),
      'INVALID_STUDENT_WEIGHT',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: 5_000,
          attendees: [],
        }),
      'EMPTY_ATTENDEES',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: 5_000,
          attendees: [
            { playerId: 'dup', tier: 'FULL' },
            { playerId: 'dup', tier: 'STUDENT' },
          ],
        }),
      'DUPLICATE_PLAYER',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: 5_000,
          attendees: [{ playerId: 'c-1', tier: 'CUSTOM', customPaise: 0 }],
        }),
      'INVALID_CUSTOM_AMOUNT',
    );

    expectCode(
      () =>
        calculateWeightedSplit({
          totalPaise: 10_000,
          studentWeightBp: 5_000,
          attendees: [{ playerId: 'f-1', tier: 'FULL', customPaise: 5_000 }],
        }),
      'INVALID_CUSTOM_AMOUNT',
    );
  });
});

describe('calculateWeightedSplit (10,000-run fast-check property tests)', () => {
  const validSplitArbitrary = fc
    .record({
      totalPaise: fc.integer({ min: 1, max: 10_000_000 }),
      studentWeightBp: fc.integer({
        min: MIN_STUDENT_WEIGHT_BP,
        max: MAX_STUDENT_WEIGHT_BP,
      }),
      rawAttendees: fc.array(
        fc.record({
          tier: fc.constantFrom<SplitTier>('FULL', 'STUDENT', 'CUSTOM'),
          customWeight: fc.integer({ min: 1, max: 1_000 }),
          orderKey: fc.integer({ min: 0, max: 1_000_000 }),
        }),
        { minLength: 1, maxLength: 30 },
      ),
      customBudgetRatioPct: fc.integer({ min: 0, max: 100 }),
    })
    .map(({ totalPaise, studentWeightBp, rawAttendees, customBudgetRatioPct }) => {
      const customIndices: number[] = [];
      for (let i = 0; i < rawAttendees.length; i += 1) {
        if (rawAttendees[i]?.tier === 'CUSTOM') {
          customIndices.push(i);
        }
      }

      // Ensure CUSTOM attendees always have >= 1 paisa each and Σ customPaise <= totalPaise.
      const maxCustomBudget = Math.floor((totalPaise * customBudgetRatioPct) / 100);
      const canFundAllCustom = customIndices.length > 0 && maxCustomBudget >= customIndices.length;

      const customAmounts = new Map<number, number>();
      if (canFundAllCustom) {
        const distributable = maxCustomBudget - customIndices.length;
        const weightSum = customIndices.reduce(
          (sum, idx) => sum + (rawAttendees[idx]?.customWeight ?? 1),
          0,
        );
        let used = 0;
        for (const idx of customIndices) {
          const w = rawAttendees[idx]?.customWeight ?? 1;
          const extra = Math.floor((distributable * w) / weightSum);
          const amount = 1 + extra;
          customAmounts.set(idx, amount);
          used += amount;
        }
        // Guard against any accidental overflow.
        if (used > totalPaise) {
          customAmounts.clear();
        }
      }

      const attendees: SplitAttendeeInput[] = rawAttendees.map((item, idx) => {
        const playerId = `player-${String(idx).padStart(2, '0')}`;
        const customPaise = customAmounts.get(idx);
        if (item.tier === 'CUSTOM' && customPaise !== undefined) {
          return { playerId, tier: 'CUSTOM', customPaise };
        }
        return {
          playerId,
          tier: item.tier === 'CUSTOM' ? 'FULL' : item.tier,
          customPaise: null,
        };
      });

      const permuted = [...attendees].sort((a, b) => {
        const idxA = Number(a.playerId.slice('player-'.length));
        const idxB = Number(b.playerId.slice('player-'.length));
        return (rawAttendees[idxA]?.orderKey ?? 0) - (rawAttendees[idxB]?.orderKey ?? 0);
      });

      return { totalPaise, studentWeightBp, attendees, permuted };
    });

  it('proves exact paise conservation, non-negativity, and input-order invariance across 10,000 cases', () => {
    fc.assert(
      fc.property(validSplitArbitrary, ({ totalPaise, studentWeightBp, attendees, permuted }) => {
        const result = calculateWeightedSplit({
          totalPaise,
          studentWeightBp,
          attendees,
        });

        const sumShares = result.shares.reduce((sum, s) => sum + s.sharePaise, 0);

        // 1. Exact paise conservation.
        expect(sumShares).toBe(result.allocatedTotalPaise);
        expect(result.allocatedTotalPaise + result.unrecoveredPaise).toBe(totalPaise);

        // 2. Non-negativity and integer safety for every share.
        for (const share of result.shares) {
          expect(Number.isSafeInteger(share.sharePaise)).toBe(true);
          expect(share.sharePaise).toBeGreaterThanOrEqual(0);
        }

        // 3. Weighted vs all-CUSTOM invariants.
        const hasFull = attendees.some((a) => a.tier === 'FULL');
        const hasStudent = attendees.some((a) => a.tier === 'STUDENT');
        if (hasFull || hasStudent) {
          expect(result.unrecoveredPaise).toBe(0);
          expect(result.warnings).toEqual([]);
          expect(result.remainderRecipientTier).toBe(hasFull ? 'FULL' : 'STUDENT');
        } else {
          expect(result.remainderRecipientTier).toBeNull();
          expect(result.unrecoveredPaise).toBe(totalPaise - result.customTotalPaise);
          expect(result.warnings.length).toBe(result.unrecoveredPaise > 0 ? 1 : 0);
        }

        // 4. Input-order invariance (permuted attendee order yields identical shares per playerId).
        const permutedResult = calculateWeightedSplit({
          totalPaise,
          studentWeightBp,
          attendees: permuted,
        });
        expect(permutedResult.allocatedTotalPaise).toBe(result.allocatedTotalPaise);
        expect(permutedResult.unrecoveredPaise).toBe(result.unrecoveredPaise);
        expect(shareMap(permutedResult.shares)).toEqual(shareMap(result.shares));
      }),
      { numRuns: 10_000 },
    );
  });
});
