import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  type AllocatableShareInput,
  allocatePayment,
  computeCreditApplication,
  orderSharesForHybridFifo,
  planPaymentReversal,
  ReversalError,
} from '@/domain/allocation';

const PAYER_ID = '11111111-1111-4111-8111-111111111111';
const SHARE_A_ID = '22222222-2222-4222-8222-222222222222';
const SHARE_B_ID = '33333333-3333-4333-8333-333333333333';

describe('allocatePayment', () => {
  it('settles a single target share cleanly when payment equals netDuePaise', () => {
    const result = allocatePayment({
      amountPaise: 21_800,
      payerPlayerId: PAYER_ID,
      targetShares: [
        {
          shareId: SHARE_A_ID,
          playerId: PAYER_ID,
          sharePaise: 21_800,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer: false,
        },
      ],
    });

    expect(result.allocatedSharePaise).toBe(21_800);
    expect(result.surplusPaise).toBe(0);
    expect(result.allocations).toEqual([
      {
        kind: 'SHARE',
        sessionShareId: SHARE_A_ID,
        beneficiaryPlayerId: PAYER_ID,
        allocatedPaise: 21_800,
        newPaidPaise: 21_800,
        nextStatus: 'SETTLED',
      },
    ]);
  });

  it('marks a share PARTIAL when payment is less than netDuePaise', () => {
    const result = allocatePayment({
      amountPaise: 10_000,
      payerPlayerId: PAYER_ID,
      targetShares: [
        {
          shareId: SHARE_A_ID,
          playerId: PAYER_ID,
          sharePaise: 21_800,
          creditAppliedPaise: 1_800,
          paidPaise: 5_000,
          isOrganizer: false,
        },
      ],
    });

    expect(result.allocatedSharePaise).toBe(10_000);
    expect(result.surplusPaise).toBe(0);
    expect(result.updatedShares[0]).toMatchObject({
      allocatedPaise: 10_000,
      newPaidPaise: 15_000,
      nextStatus: 'PARTIAL',
    });
  });

  it('emits a CREDIT surplus allocation for any overpayment beyond netDuePaise', () => {
    const result = allocatePayment({
      amountPaise: 30_000,
      payerPlayerId: PAYER_ID,
      targetShares: [
        {
          shareId: SHARE_A_ID,
          playerId: PAYER_ID,
          sharePaise: 21_800,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer: false,
        },
      ],
    });

    expect(result.allocatedSharePaise).toBe(21_800);
    expect(result.surplusPaise).toBe(8_200);
    expect(result.allocations).toEqual([
      {
        kind: 'SHARE',
        sessionShareId: SHARE_A_ID,
        beneficiaryPlayerId: PAYER_ID,
        allocatedPaise: 21_800,
        newPaidPaise: 21_800,
        nextStatus: 'SETTLED',
      },
      {
        kind: 'CREDIT',
        sessionShareId: null,
        beneficiaryPlayerId: PAYER_ID,
        allocatedPaise: 8_200,
      },
    ]);
  });

  it('skips organizer self-shares and already-settled shares and routes full amount to CREDIT when none are open', () => {
    const result = allocatePayment({
      amountPaise: 15_000,
      payerPlayerId: PAYER_ID,
      targetShares: [
        {
          shareId: SHARE_A_ID,
          playerId: PAYER_ID,
          sharePaise: 20_000,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer: true,
        },
        {
          shareId: SHARE_B_ID,
          playerId: PAYER_ID,
          sharePaise: 20_000,
          creditAppliedPaise: 5_000,
          paidPaise: 15_000,
          isOrganizer: false,
        },
      ],
    });

    expect(result.allocatedSharePaise).toBe(0);
    expect(result.surplusPaise).toBe(15_000);
    expect(result.updatedShares).toEqual([]);
    expect(result.allocations).toEqual([
      {
        kind: 'CREDIT',
        sessionShareId: null,
        beneficiaryPlayerId: PAYER_ID,
        allocatedPaise: 15_000,
      },
    ]);
  });

  it('rejects non-positive, non-integer amountPaise or blank payerPlayerId', () => {
    expect(() =>
      allocatePayment({ amountPaise: 0, payerPlayerId: PAYER_ID, targetShares: [] }),
    ).toThrow(RangeError);
    expect(() =>
      allocatePayment({ amountPaise: -500, payerPlayerId: PAYER_ID, targetShares: [] }),
    ).toThrow(RangeError);
    expect(() =>
      allocatePayment({ amountPaise: 10.5, payerPlayerId: PAYER_ID, targetShares: [] }),
    ).toThrow(RangeError);
    expect(() =>
      allocatePayment({ amountPaise: 500, payerPlayerId: '   ', targetShares: [] }),
    ).toThrow(RangeError);
  });

  it('proves exact paise conservation and allocation invariants across 5,000 random cases', () => {
    const shareArb: fc.Arbitrary<AllocatableShareInput> = fc.record({
      shareId: fc.uuid(),
      playerId: fc.constant(PAYER_ID),
      sharePaise: fc.integer({ min: 0, max: 200_000 }),
      creditAppliedPaise: fc.integer({ min: 0, max: 50_000 }),
      paidPaise: fc.integer({ min: 0, max: 200_000 }),
      isOrganizer: fc.boolean(),
    });

    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 1_000_000 }),
        fc.array(shareArb, { minLength: 0, maxLength: 8 }),
        (amountPaise, targetShares) => {
          const result = allocatePayment({
            amountPaise,
            payerPlayerId: PAYER_ID,
            targetShares,
          });

          const totalAllocated = result.allocations.reduce(
            (sum, entry) => sum + entry.allocatedPaise,
            0,
          );
          expect(totalAllocated).toBe(amountPaise);
          expect(result.allocatedSharePaise + result.surplusPaise).toBe(amountPaise);

          for (const entry of result.allocations) {
            expect(entry.allocatedPaise).toBeGreaterThan(0);
            if (entry.kind === 'SHARE') {
              expect(entry.sessionShareId).not.toBeNull();
            } else {
              expect(entry.sessionShareId).toBeNull();
            }
          }
        },
      ),
      { numRuns: 5_000 },
    );
  });
});

describe('orderSharesForHybridFifo', () => {
  const shares = [
    { shareId: 'share-c', sessionDate: '2026-12-13', createdAtIso: '2026-12-13T07:00:00.000Z' },
    { shareId: 'share-a', sessionDate: '2026-11-29', createdAtIso: '2026-11-29T07:00:00.000Z' },
    { shareId: 'share-b', sessionDate: '2026-12-06', createdAtIso: '2026-12-06T07:00:00.000Z' },
  ];

  it('orders chronologically (pure FIFO) when no priorityShareId is provided', () => {
    expect(orderSharesForHybridFifo(shares).map((s) => s.shareId)).toEqual([
      'share-a',
      'share-b',
      'share-c',
    ]);
  });

  it('promotes priorityShareId to index 0 while preserving FIFO order for remaining shares', () => {
    expect(orderSharesForHybridFifo(shares, 'share-b').map((s) => s.shareId)).toEqual([
      'share-b',
      'share-a',
      'share-c',
    ]);
  });
});

describe('computeCreditApplication', () => {
  it('applies min(availableCredit, share) for regular players and 0 for organizer self-shares', () => {
    expect(
      computeCreditApplication({
        availableCreditPaise: 10_000,
        sharePaise: 25_000,
        isOrganizer: false,
      }),
    ).toEqual({
      creditAppliedPaise: 10_000,
      netDuePaise: 15_000,
      remainingCreditPaise: 0,
    });

    expect(
      computeCreditApplication({
        availableCreditPaise: 30_000,
        sharePaise: 25_000,
        isOrganizer: false,
      }),
    ).toEqual({
      creditAppliedPaise: 25_000,
      netDuePaise: 0,
      remainingCreditPaise: 5_000,
    });

    expect(
      computeCreditApplication({
        availableCreditPaise: 10_000,
        sharePaise: 25_000,
        isOrganizer: true,
      }),
    ).toEqual({
      creditAppliedPaise: 0,
      netDuePaise: 0,
      remainingCreditPaise: 10_000,
    });
  });
});

describe('planPaymentReversal', () => {
  it('restores share paidPaise, deducts surplus credit, and reopens settled sessions', () => {
    const plan = planPaymentReversal({
      paymentAmountPaise: 50_000,
      currentCreditBalancePaise: 10_000,
      allocations: [
        { kind: 'SHARE', sessionShareId: SHARE_A_ID, allocatedPaise: 20_000 },
        { kind: 'SHARE', sessionShareId: SHARE_B_ID, allocatedPaise: 20_000 },
        { kind: 'CREDIT', sessionShareId: null, allocatedPaise: 10_000 },
      ],
      affectedShares: [
        {
          shareId: SHARE_A_ID,
          sessionId: 'sess-a',
          sessionStatus: 'SETTLED',
          sharePaise: 20_000,
          creditAppliedPaise: 0,
          paidPaise: 20_000,
          isOrganizer: false,
        },
        {
          shareId: SHARE_B_ID,
          sessionId: 'sess-b',
          sessionStatus: 'PUBLISHED',
          sharePaise: 20_000,
          creditAppliedPaise: 0,
          paidPaise: 20_000,
          isOrganizer: false,
        },
      ],
    });

    expect(plan.revertedSharePaise).toBe(40_000);
    expect(plan.reversedSurplusPaise).toBe(10_000);
    expect(plan.creditDeltaPaise).toBe(-10_000);
    expect(plan.newCreditBalancePaise).toBe(0);
    expect(plan.reopenedSessionIds).toEqual(['sess-a']);
    expect(plan.shareUpdates).toEqual([
      {
        shareId: SHARE_A_ID,
        sessionId: 'sess-a',
        revertedPaise: 20_000,
        newPaidPaise: 0,
        nextStatus: 'UNPAID',
      },
      {
        shareId: SHARE_B_ID,
        sessionId: 'sess-b',
        revertedPaise: 20_000,
        newPaidPaise: 0,
        nextStatus: 'UNPAID',
      },
    ]);
  });

  it('throws ReversalError CREDIT_ALREADY_SPENT when surplus credit was already applied to a newer session', () => {
    expect(() =>
      planPaymentReversal({
        paymentAmountPaise: 30_000,
        currentCreditBalancePaise: 4_000,
        allocations: [
          { kind: 'SHARE', sessionShareId: SHARE_A_ID, allocatedPaise: 20_000 },
          { kind: 'CREDIT', sessionShareId: null, allocatedPaise: 10_000 },
        ],
        affectedShares: [],
      }),
    ).toThrow(ReversalError);
  });

  it('proves allocate -> reverse restores exact initial paidPaise and credit balance across 2,000 random cases', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 500_000 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.array(
          fc.record({
            shareId: fc.uuid(),
            playerId: fc.constant(PAYER_ID),
            sharePaise: fc.integer({ min: 100, max: 100_000 }),
            creditAppliedPaise: fc.integer({ min: 0, max: 20_000 }),
            paidPaise: fc.integer({ min: 0, max: 50_000 }),
            isOrganizer: fc.constant(false),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        (paymentAmount, startingCredit, initialShares) => {
          const allocated = allocatePayment({
            amountPaise: paymentAmount,
            payerPlayerId: PAYER_ID,
            targetShares: initialShares,
          });

          const postCreditBalance = startingCredit + allocated.surplusPaise;
          const postPaidByShareId = new Map(initialShares.map((s) => [s.shareId, s.paidPaise]));
          for (const upd of allocated.updatedShares) {
            postPaidByShareId.set(upd.sessionShareId, upd.newPaidPaise);
          }

          const reversed = planPaymentReversal({
            paymentAmountPaise: paymentAmount,
            currentCreditBalancePaise: postCreditBalance,
            allocations: allocated.allocations,
            affectedShares: initialShares.map((s) => ({
              shareId: s.shareId,
              sessionId: `sess-${s.shareId}`,
              sessionStatus: 'PUBLISHED' as const,
              sharePaise: s.sharePaise,
              creditAppliedPaise: s.creditAppliedPaise,
              paidPaise: postPaidByShareId.get(s.shareId) ?? s.paidPaise,
              isOrganizer: false,
            })),
          });

          expect(reversed.newCreditBalancePaise).toBe(startingCredit);
          for (const upd of reversed.shareUpdates) {
            const orig = initialShares.find((s) => s.shareId === upd.shareId);
            expect(upd.newPaidPaise).toBe(orig?.paidPaise);
          }
        },
      ),
      { numRuns: 2_000 },
    );
  });
});
