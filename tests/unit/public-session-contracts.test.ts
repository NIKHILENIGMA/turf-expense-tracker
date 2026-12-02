import { describe, expect, it } from 'vitest';
import {
  CreatePublicClaimInputSchema,
  MAX_CLAIM_AMOUNT_PAISE,
  MAX_CLAIM_NOTE_LENGTH,
  PublicSessionDtoSchema,
  PublicSlugParamSchema,
} from '@/contracts/public-session';

const VALID_SHARE_ID = '22222222-2222-4222-8222-222222222222';
const VALID_IDEMPOTENCY_KEY = '33333333-3333-4333-8333-333333333333';

describe('PublicSlugParamSchema', () => {
  it('accepts valid URL-safe slugs', () => {
    expect(PublicSlugParamSchema.parse('aB3k9Lm2Qp')).toBe('aB3k9Lm2Qp');
    expect(PublicSlugParamSchema.parse('  turf_slug-01  ')).toBe('turf_slug-01');
  });

  it('rejects slugs that are too short, too long, or contain invalid characters', () => {
    expect(PublicSlugParamSchema.safeParse('abc').success).toBe(false);
    expect(PublicSlugParamSchema.safeParse('a'.repeat(33)).success).toBe(false);
    expect(PublicSlugParamSchema.safeParse('bad/slug!').success).toBe(false);
  });
});

describe('CreatePublicClaimInputSchema', () => {
  it('accepts boundary amounts (1 paise and ₹10,000) and normalizes blank notes to null', () => {
    const minClaim = CreatePublicClaimInputSchema.parse({
      shareId: VALID_SHARE_ID,
      amountPaise: 1,
      note: '   ',
      idempotencyKey: VALID_IDEMPOTENCY_KEY,
    });
    expect(minClaim.mode).toBe('UPI');
    expect(minClaim.note).toBeNull();

    const maxClaim = CreatePublicClaimInputSchema.parse({
      shareId: VALID_SHARE_ID,
      amountPaise: MAX_CLAIM_AMOUNT_PAISE,
      mode: 'CASH',
      note: 'a'.repeat(MAX_CLAIM_NOTE_LENGTH),
      idempotencyKey: VALID_IDEMPOTENCY_KEY,
    });
    expect(maxClaim.amountPaise).toBe(1_000_000);
    expect(maxClaim.mode).toBe('CASH');
    expect(maxClaim.note?.length).toBe(140);
  });

  it('rejects non-positive, fractional, or > ₹10,000 amounts', () => {
    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: VALID_SHARE_ID,
        amountPaise: 0,
        idempotencyKey: VALID_IDEMPOTENCY_KEY,
      }).success,
    ).toBe(false);

    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: VALID_SHARE_ID,
        amountPaise: 218.5,
        idempotencyKey: VALID_IDEMPOTENCY_KEY,
      }).success,
    ).toBe(false);

    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: VALID_SHARE_ID,
        amountPaise: MAX_CLAIM_AMOUNT_PAISE + 1,
        idempotencyKey: VALID_IDEMPOTENCY_KEY,
      }).success,
    ).toBe(false);
  });

  it('rejects notes over 140 chars and invalid UUIDs', () => {
    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: VALID_SHARE_ID,
        amountPaise: 21800,
        note: 'x'.repeat(MAX_CLAIM_NOTE_LENGTH + 1),
        idempotencyKey: VALID_IDEMPOTENCY_KEY,
      }).success,
    ).toBe(false);

    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: 'not-a-uuid',
        amountPaise: 21800,
        idempotencyKey: VALID_IDEMPOTENCY_KEY,
      }).success,
    ).toBe(false);

    expect(
      CreatePublicClaimInputSchema.safeParse({
        shareId: VALID_SHARE_ID,
        amountPaise: 21800,
        idempotencyKey: 'not-a-uuid',
      }).success,
    ).toBe(false);
  });
});

describe('PublicSessionDtoSchema', () => {
  it('strips unexpected PII fields and validates a complete public session payload', () => {
    const parsed = PublicSessionDtoSchema.parse({
      slug: 'aB3k9Lm2Qp',
      title: 'Sunday Morning Turf',
      groupName: 'Indiranagar FC',
      sessionDate: '2026-12-06',
      startTime: '07:00:00',
      durationMin: 120,
      studentWeightBp: 5000,
      status: 'PUBLISHED',
      totalPaise: 218000,
      publishedAt: '2026-12-06T09:15:00.000Z',
      settledAt: null,
      payee: {
        upiVpa: 'nikhil@okaxis',
        payeeName: 'Nikhil Sharma',
        email: 'secret@example.com',
      },
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          category: 'TURF',
          label: '2 hr booking',
          unitCostPaise: 218000,
          quantity: 1,
          lineTotalPaise: 218000,
        },
      ],
      shares: [
        {
          id: VALID_SHARE_ID,
          playerName: 'Aarav',
          phone: '9876543210',
          isOrganizer: false,
          isGuest: false,
          tier: 'FULL',
          sharePaise: 21800,
          creditAppliedPaise: 0,
          paidPaise: 0,
          netDuePaise: 21800,
          status: 'UNPAID',
          pendingClaim: null,
        },
      ],
      recovery: {
        totalPaise: 218000,
        confirmedPaise: 21800,
        pendingPaise: 0,
        remainingPaise: 196200,
        confirmedPercent: 10,
        pendingPercent: 0,
        settledCount: 1,
        pendingCount: 0,
        unpaidCount: 1,
        totalAttendeeCount: 2,
      },
    });

    expect('email' in parsed.payee).toBe(false);
    expect('phone' in (parsed.shares[0] ?? {})).toBe(false);
  });
});
