import { describe, expect, it } from 'vitest';
import {
  ApprovePaymentInputSchema,
  ApprovePaymentResultDtoSchema,
  MAX_PAYMENT_AMOUNT_PAISE,
  MAX_PAYMENT_NOTE_LENGTH,
  MAX_REJECTION_REASON_LENGTH,
  RecordDirectPaymentInputSchema,
  RecordPaymentResultDtoSchema,
  RejectPaymentInputSchema,
  VerificationQueueDtoSchema,
} from '@/contracts/payments';

const UUID_1 = '11111111-1111-4111-8111-111111111111';
const UUID_2 = '22222222-2222-4222-8222-222222222222';
const UUID_3 = '33333333-3333-4333-8333-333333333333';
const UUID_4 = '44444444-4444-4444-8444-444444444444';
const UUID_5 = '55555555-5555-4555-8555-555555555555';

describe('ApprovePaymentInputSchema', () => {
  it('accepts an empty object and valid amountPaise boundaries (1 and 1_000_000)', () => {
    expect(ApprovePaymentInputSchema.parse({})).toEqual({});
    expect(ApprovePaymentInputSchema.parse({ amountPaise: 1 }).amountPaise).toBe(1);
    expect(
      ApprovePaymentInputSchema.parse({ amountPaise: MAX_PAYMENT_AMOUNT_PAISE }).amountPaise,
    ).toBe(MAX_PAYMENT_AMOUNT_PAISE);
  });

  it('rejects 0, negative, decimal, and > 1_000_000 amounts', () => {
    expect(ApprovePaymentInputSchema.safeParse({ amountPaise: 0 }).success).toBe(false);
    expect(ApprovePaymentInputSchema.safeParse({ amountPaise: -100 }).success).toBe(false);
    expect(ApprovePaymentInputSchema.safeParse({ amountPaise: 12.5 }).success).toBe(false);
    expect(
      ApprovePaymentInputSchema.safeParse({ amountPaise: MAX_PAYMENT_AMOUNT_PAISE + 1 }).success,
    ).toBe(false);
  });
});

describe('RejectPaymentInputSchema', () => {
  it('trims blank reasons to null and accepts up to 140 chars', () => {
    expect(RejectPaymentInputSchema.parse({})).toEqual({ reason: null });
    expect(RejectPaymentInputSchema.parse({ reason: '   ' })).toEqual({ reason: null });
    const exact140 = 'a'.repeat(MAX_REJECTION_REASON_LENGTH);
    expect(RejectPaymentInputSchema.parse({ reason: `  ${exact140}  ` }).reason).toBe(exact140);
  });

  it('rejects reasons longer than 140 chars', () => {
    expect(
      RejectPaymentInputSchema.safeParse({ reason: 'a'.repeat(MAX_REJECTION_REASON_LENGTH + 1) })
        .success,
    ).toBe(false);
  });
});

describe('RecordDirectPaymentInputSchema', () => {
  it('applies CASH default mode, trims blank notes, and validates ISO datetime + UUIDs', () => {
    const parsed = RecordDirectPaymentInputSchema.parse({
      amountPaise: 21_800,
      note: '   ',
      idempotencyKey: UUID_1,
    });

    expect(parsed).toEqual({
      amountPaise: 21_800,
      mode: 'CASH',
      receivedAt: undefined,
      sessionShareId: null,
      note: null,
      idempotencyKey: UUID_1,
    });

    const withAll = RecordDirectPaymentInputSchema.parse({
      amountPaise: 21_800,
      mode: 'UPI',
      receivedAt: '2026-12-06T09:40:00.000Z',
      sessionShareId: UUID_2,
      note: 'Handed cash at turf',
      idempotencyKey: UUID_1,
    });
    expect(withAll.mode).toBe('UPI');
    expect(withAll.sessionShareId).toBe(UUID_2);
  });

  it('rejects invalid UUIDs, invalid receivedAt, out-of-range amounts, or overly long notes', () => {
    expect(
      RecordDirectPaymentInputSchema.safeParse({
        amountPaise: 0,
        idempotencyKey: UUID_1,
      }).success,
    ).toBe(false);

    expect(
      RecordDirectPaymentInputSchema.safeParse({
        amountPaise: 10_000,
        receivedAt: 'not-a-date',
        idempotencyKey: UUID_1,
      }).success,
    ).toBe(false);

    expect(
      RecordDirectPaymentInputSchema.safeParse({
        amountPaise: 10_000,
        sessionShareId: 'bad-uuid',
        idempotencyKey: UUID_1,
      }).success,
    ).toBe(false);

    expect(
      RecordDirectPaymentInputSchema.safeParse({
        amountPaise: 10_000,
        note: 'x'.repeat(MAX_PAYMENT_NOTE_LENGTH + 1),
        idempotencyKey: UUID_1,
      }).success,
    ).toBe(false);
  });
});

describe('Payment response DTO schemas', () => {
  it('validates VerificationQueueDto, ApprovePaymentResultDto, and RecordPaymentResultDto', () => {
    const queue = VerificationQueueDtoSchema.parse({
      groupId: UUID_1,
      groupName: 'Indiranagar FC',
      pendingCount: 1,
      totalClaimedPaise: 21_800,
      items: [
        {
          paymentId: UUID_2,
          sessionId: UUID_3,
          sessionTitle: 'Sunday Turf',
          sessionDate: '2026-12-06',
          shareId: UUID_4,
          payerPlayerId: UUID_5,
          playerName: 'Aarav',
          mode: 'UPI',
          claimedAmountPaise: 21_800,
          expectedNetDuePaise: 21_800,
          sharePaise: 21_800,
          paidPaise: 0,
          creditAppliedPaise: 0,
          note: 'Paid via GPay',
          claimedAt: '2026-12-06T09:20:00.000Z',
        },
      ],
    });
    expect(queue.items).toHaveLength(1);

    const approved = ApprovePaymentResultDtoSchema.parse({
      paymentId: UUID_2,
      groupId: UUID_1,
      sessionId: UUID_3,
      payerPlayerId: UUID_5,
      amountPaise: 21_800,
      mode: 'UPI',
      verificationStatus: 'APPROVED',
      approvedAt: '2026-12-06T09:35:00.000Z',
      shareId: UUID_4,
      shareStatus: 'SETTLED',
      sessionStatus: 'PUBLISHED',
      allocatedSharePaise: 21_800,
      surplusPaise: 0,
      allocations: [
        {
          id: UUID_1,
          sessionShareId: UUID_4,
          beneficiaryPlayerId: UUID_5,
          allocatedPaise: 21_800,
          kind: 'SHARE',
        },
      ],
      alreadyProcessed: false,
    });
    expect(approved.verificationStatus).toBe('APPROVED');

    const recorded = RecordPaymentResultDtoSchema.parse({
      paymentId: UUID_2,
      groupId: UUID_1,
      payerPlayerId: UUID_5,
      amountPaise: 21_800,
      mode: 'CASH',
      source: 'ORGANIZER',
      verificationStatus: 'APPROVED',
      receivedAt: '2026-12-06T09:40:00.000Z',
      allocatedSharePaise: 21_800,
      surplusPaise: 0,
      affectedSessionId: UUID_3,
      affectedSessionStatus: 'SETTLED',
      allocations: [
        {
          id: UUID_1,
          sessionShareId: UUID_4,
          beneficiaryPlayerId: UUID_5,
          allocatedPaise: 21_800,
          kind: 'SHARE',
        },
      ],
      created: true,
    });
    expect(recorded.created).toBe(true);
  });
});
