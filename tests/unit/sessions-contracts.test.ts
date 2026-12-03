import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  AttendeeInputSchema,
  CreateSessionInputSchema,
  ExpenseItemInputSchema,
  SessionShareDtoSchema,
  UpdateSessionInputSchema,
} from '@/contracts/sessions';
import {
  CUSTOM_WEIGHT_BP,
  calculateExpenseLineTotalPaise,
  calculateSessionTotalPaise,
  FULL_WEIGHT_BP,
  resolveAttendeeWeightBp,
} from '@/server/services/sessions.service';

const PLAYER_A_ID = '11111111-1111-4111-8111-111111111111';
const PLAYER_B_ID = '22222222-2222-4222-8222-222222222222';

describe('Expense line-item & session total calculations', () => {
  it('computes exact integer-paise line totals for single and multi-quantity items', () => {
    expect(calculateExpenseLineTotalPaise({ unitCostPaise: 240_000, quantity: 1 })).toBe(240_000);
    expect(calculateExpenseLineTotalPaise({ unitCostPaise: 2_000, quantity: 4 })).toBe(8_000);
  });

  it('sums itemized expenses into exact integer paise and returns 0 for empty drafts', () => {
    expect(calculateSessionTotalPaise([])).toBe(0);
    expect(
      calculateSessionTotalPaise([
        { unitCostPaise: 240_000, quantity: 1 }, // ₹2,400 turf
        { unitCostPaise: 2_000, quantity: 4 }, // ₹80 water
        { unitCostPaise: 15_000, quantity: 2 }, // ₹300 balls
      ]),
    ).toBe(278_000);
  });

  it('throws on non-integer paise or non-positive quantities', () => {
    expect(() => calculateExpenseLineTotalPaise({ unitCostPaise: 100.5, quantity: 1 })).toThrow(
      RangeError,
    );
    expect(() => calculateExpenseLineTotalPaise({ unitCostPaise: 1000, quantity: 0 })).toThrow(
      RangeError,
    );
  });

  it('resolves attendee basis-point weights for FULL, STUDENT, and CUSTOM tiers', () => {
    expect(resolveAttendeeWeightBp('FULL', 5000)).toBe(FULL_WEIGHT_BP);
    expect(resolveAttendeeWeightBp('STUDENT', 4500)).toBe(4500);
    expect(resolveAttendeeWeightBp('CUSTOM', 5000)).toBe(CUSTOM_WEIGHT_BP);
  });
});

describe('ExpenseItemInputSchema', () => {
  it('defaults quantity to 1 and trims labels', () => {
    const parsed = ExpenseItemInputSchema.parse({
      category: 'TURF',
      label: '  2hr Turf Booking  ',
      unitCostPaise: 240_000,
    });

    expect(parsed).toEqual({
      category: 'TURF',
      label: '2hr Turf Booking',
      unitCostPaise: 240_000,
      quantity: 1,
    });
  });

  it('rejects non-positive unit cost, fractional paise, or out-of-range quantities', () => {
    expect(
      ExpenseItemInputSchema.safeParse({
        category: 'WATER',
        label: 'Water',
        unitCostPaise: 0,
        quantity: 2,
      }).success,
    ).toBe(false);

    expect(
      ExpenseItemInputSchema.safeParse({
        category: 'WATER',
        label: 'Water',
        unitCostPaise: 20.5,
        quantity: 2,
      }).success,
    ).toBe(false);

    expect(
      ExpenseItemInputSchema.safeParse({
        category: 'WATER',
        label: 'Water',
        unitCostPaise: 2000,
        quantity: 1000,
      }).success,
    ).toBe(false);
  });
});

describe('AttendeeInputSchema', () => {
  it('enforces customPaise only for CUSTOM tier', () => {
    expect(
      AttendeeInputSchema.parse({
        playerId: PLAYER_A_ID,
        tier: 'CUSTOM',
        customPaise: 15_000,
      }),
    ).toEqual({
      playerId: PLAYER_A_ID,
      tier: 'CUSTOM',
      customPaise: 15_000,
    });

    expect(
      AttendeeInputSchema.safeParse({
        playerId: PLAYER_A_ID,
        tier: 'CUSTOM',
      }).success,
    ).toBe(false);

    expect(
      AttendeeInputSchema.safeParse({
        playerId: PLAYER_A_ID,
        tier: 'FULL',
        customPaise: 15_000,
      }).success,
    ).toBe(false);
  });
});

describe('CreateSessionInputSchema & UpdateSessionInputSchema', () => {
  it('allows creating an incremental draft session with empty items and attendees', () => {
    const parsed = CreateSessionInputSchema.parse({
      title: '  Sunday Morning Turf  ',
      sessionDate: '2026-12-06',
      startTime: '07:00',
    });

    expect(parsed).toEqual({
      title: 'Sunday Morning Turf',
      sessionDate: '2026-12-06',
      startTime: '07:00',
      durationMin: 120,
      expenseItems: [],
      attendees: [],
    });
  });

  it('rejects duplicate playerIds in attendees', () => {
    const result = CreateSessionInputSchema.safeParse({
      title: 'Sunday Turf',
      sessionDate: '2026-12-06',
      startTime: '07:00',
      attendees: [
        { playerId: PLAYER_A_ID, tier: 'FULL' },
        { playerId: PLAYER_A_ID, tier: 'STUDENT' },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects invalid date, start time, duration, or student weight bounds', () => {
    expect(
      CreateSessionInputSchema.safeParse({
        title: 'Bad Date',
        sessionDate: '06-12-2026',
        startTime: '07:00',
      }).success,
    ).toBe(false);

    expect(
      CreateSessionInputSchema.safeParse({
        title: 'Bad Time',
        sessionDate: '2026-12-06',
        startTime: '25:00',
      }).success,
    ).toBe(false);

    expect(
      CreateSessionInputSchema.safeParse({
        title: 'Too Short',
        sessionDate: '2026-12-06',
        startTime: '07:00',
        durationMin: 15,
      }).success,
    ).toBe(false);

    expect(
      CreateSessionInputSchema.safeParse({
        title: 'Bad Weight',
        sessionDate: '2026-12-06',
        startTime: '07:00',
        studentWeightBp: 2500,
      }).success,
    ).toBe(false);
  });

  it('accepts partial updates with replacement arrays in UpdateSessionInputSchema', () => {
    const parsed = UpdateSessionInputSchema.parse({
      studentWeightBp: 4000,
      attendees: [
        { playerId: PLAYER_A_ID, tier: 'FULL' },
        { playerId: PLAYER_B_ID, tier: 'STUDENT' },
      ],
    });

    expect(parsed.studentWeightBp).toBe(4000);
    expect(parsed.attendees).toHaveLength(2);
  });
});

describe('SessionShareDtoSchema pendingClaim enrichment', () => {
  it('accepts both null and populated pendingClaim metadata on organizer session shares', () => {
    const baseShare = {
      id: '33333333-3333-4333-8333-333333333333',
      playerId: PLAYER_A_ID,
      playerName: 'Aarav',
      isOrganizer: false,
      tier: 'FULL' as const,
      weightBp: 10_000,
      customPaise: null,
      sharePaise: 21_800,
      creditAppliedPaise: 0,
      paidPaise: 0,
    };

    const unpaid = SessionShareDtoSchema.parse({
      ...baseShare,
      status: 'UNPAID',
      pendingClaim: null,
    });
    expect(unpaid.pendingClaim).toBeNull();

    const pending = SessionShareDtoSchema.parse({
      ...baseShare,
      status: 'PENDING_VERIFICATION',
      pendingClaim: {
        id: '44444444-4444-4444-8444-444444444444',
        amountPaise: 21_800,
        mode: 'UPI',
        note: 'Paid via GPay',
        claimedAt: '2026-12-06T09:20:00.000Z',
      },
    });
    expect(pending.pendingClaim?.amountPaise).toBe(21_800);
    expect(pending.pendingClaim?.mode).toBe('UPI');
  });
});
