import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type AllocatableShareInput, allocatePayment } from '@/domain/allocation';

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
