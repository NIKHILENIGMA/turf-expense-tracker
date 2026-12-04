import { describe, expect, it } from 'vitest';
import { PlayerLedgerCreditTxDtoSchema, PlayerLedgerDtoSchema } from '@/contracts/ledger';
import {
  MAX_REJECTION_REASON_LENGTH,
  ReversePaymentInputSchema,
  ReversePaymentResultDtoSchema,
} from '@/contracts/payments';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';

describe('ReversePaymentInputSchema & ReversePaymentResultDtoSchema', () => {
  it('trims blank reasons to null, accepts 140 chars, and validates UUID idempotencyKey', () => {
    expect(ReversePaymentInputSchema.parse({ idempotencyKey: UUID_1 })).toEqual({
      reason: null,
      idempotencyKey: UUID_1,
    });

    expect(ReversePaymentInputSchema.parse({ reason: '   ', idempotencyKey: UUID_1 })).toEqual({
      reason: null,
      idempotencyKey: UUID_1,
    });

    const maxReason = 'r'.repeat(MAX_REJECTION_REASON_LENGTH);
    expect(
      ReversePaymentInputSchema.parse({ reason: ` ${maxReason} `, idempotencyKey: UUID_1 }).reason,
    ).toBe(maxReason);

    expect(
      ReversePaymentInputSchema.safeParse({
        reason: 'r'.repeat(MAX_REJECTION_REASON_LENGTH + 1),
        idempotencyKey: UUID_1,
      }).success,
    ).toBe(false);

    expect(ReversePaymentInputSchema.safeParse({ idempotencyKey: 'bad-uuid' }).success).toBe(false);
  });

  it('validates ReversePaymentResultDtoSchema payloads', () => {
    const parsed = ReversePaymentResultDtoSchema.parse({
      reversalPaymentId: UUID_1,
      reversedPaymentId: UUID_2,
      groupId: UUID_3,
      payerPlayerId: UUID_4,
      amountPaise: 25_000,
      revertedSharePaise: 20_000,
      reversedSurplusPaise: 5_000,
      newCreditBalancePaise: 0,
      reopenedSessionIds: [UUID_5],
      alreadyReversed: false,
    });

    expect(parsed.reopenedSessionIds).toEqual([UUID_5]);
    expect(parsed.reversedSurplusPaise).toBe(5_000);
  });
});

describe('PlayerLedgerDtoSchema & PlayerLedgerCreditTxDtoSchema', () => {
  it('accepts positive SURPLUS and negative APPLIED/REVERSAL deltas and rejects 0 deltaPaise', () => {
    expect(
      PlayerLedgerCreditTxDtoSchema.parse({
        id: UUID_1,
        deltaPaise: 10_000,
        reason: 'SURPLUS',
        paymentId: UUID_2,
        sessionShareId: null,
        sessionTitle: null,
        createdAt: '2026-12-06T09:00:00.000Z',
      }).deltaPaise,
    ).toBe(10_000);

    expect(
      PlayerLedgerCreditTxDtoSchema.parse({
        id: UUID_1,
        deltaPaise: -10_000,
        reason: 'APPLIED',
        paymentId: null,
        sessionShareId: UUID_3,
        sessionTitle: 'Sunday Turf',
        createdAt: '2026-12-13T09:00:00.000Z',
      }).deltaPaise,
    ).toBe(-10_000);

    expect(
      PlayerLedgerCreditTxDtoSchema.safeParse({
        id: UUID_1,
        deltaPaise: 0,
        reason: 'RECALC',
        paymentId: null,
        sessionShareId: null,
        sessionTitle: null,
        createdAt: '2026-12-13T09:00:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('validates a full PlayerLedgerDto payload', () => {
    const parsed = PlayerLedgerDtoSchema.parse({
      player: {
        id: UUID_1,
        groupId: UUID_2,
        groupName: 'Indiranagar FC',
        name: 'Aarav',
        phone: '9876543210',
        defaultTier: 'FULL',
        isOrganizer: false,
      },
      summary: {
        totalSharesPaise: 40_000,
        totalCreditAppliedPaise: 10_000,
        totalPaidPaise: 20_000,
        totalOutstandingPaise: 10_000,
        creditBalancePaise: 0,
        openShareCount: 1,
      },
      shares: [
        {
          shareId: UUID_3,
          sessionId: UUID_4,
          sessionTitle: 'Sunday Turf',
          sessionDate: '2026-12-06',
          sessionStatus: 'PUBLISHED',
          tier: 'FULL',
          sharePaise: 20_000,
          creditAppliedPaise: 10_000,
          paidPaise: 0,
          netDuePaise: 10_000,
          status: 'PARTIAL',
        },
      ],
      payments: [
        {
          id: UUID_5,
          amountPaise: 30_000,
          mode: 'UPI',
          source: 'ORGANIZER',
          verificationStatus: 'APPROVED',
          receivedAt: '2026-12-01T10:00:00.000Z',
          approvedAt: '2026-12-01T10:00:00.000Z',
          rejectedReason: null,
          reversesPaymentId: null,
          note: 'Lump sum',
          canReverse: false,
          allocations: [
            {
              id: UUID_1,
              kind: 'SHARE',
              allocatedPaise: 20_000,
              sessionShareId: UUID_3,
              sessionId: UUID_4,
              sessionTitle: 'Old Turf',
              sessionDate: '2026-11-29',
            },
            {
              id: UUID_2,
              kind: 'CREDIT',
              allocatedPaise: 10_000,
              sessionShareId: null,
              sessionId: null,
              sessionTitle: null,
              sessionDate: null,
            },
          ],
        },
      ],
      creditTransactions: [
        {
          id: UUID_1,
          deltaPaise: -10_000,
          reason: 'APPLIED',
          paymentId: null,
          sessionShareId: UUID_3,
          sessionTitle: 'Sunday Turf',
          createdAt: '2026-12-06T09:15:00.000Z',
        },
      ],
    });

    expect(parsed.summary.totalOutstandingPaise).toBe(10_000);
    expect(parsed.payments[0]?.allocations).toHaveLength(2);
  });
});
