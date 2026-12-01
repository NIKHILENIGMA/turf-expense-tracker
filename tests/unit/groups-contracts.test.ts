import { describe, expect, it } from 'vitest';
import { CreateGroupInputSchema, DEFAULT_STUDENT_WEIGHT_BP } from '@/contracts/groups';
import { UpdateMeInputSchema } from '@/contracts/me';

describe('UpdateMeInputSchema', () => {
  it('accepts valid UPI VPA and normalizes whitespace and casing', () => {
    const parsed = UpdateMeInputSchema.parse({
      name: '  Nikhil  ',
      upiVpa: '  Nikhil.Turf-01@OKAXIS  ',
      upiPayeeName: '  Nikhil S  ',
    });

    expect(parsed).toEqual({
      name: 'Nikhil',
      upiVpa: 'nikhil.turf-01@okaxis',
      upiPayeeName: 'Nikhil S',
    });
  });

  it('rejects malformed UPI VPAs', () => {
    const invalidVpas = ['not-a-vpa', 'a@okaxis', 'user@123', '@okaxis', 'user name@ybl'];
    for (const upiVpa of invalidVpas) {
      const result = UpdateMeInputSchema.safeParse({
        name: 'Nikhil',
        upiVpa,
        upiPayeeName: 'Nikhil S',
      });
      expect(result.success, `expected ${upiVpa} to fail`).toBe(false);
    }
  });

  it('rejects blank display name or payee name', () => {
    expect(
      UpdateMeInputSchema.safeParse({
        name: '   ',
        upiVpa: 'nikhil@okaxis',
        upiPayeeName: 'Nikhil S',
      }).success,
    ).toBe(false);

    expect(
      UpdateMeInputSchema.safeParse({
        name: 'Nikhil',
        upiVpa: 'nikhil@okaxis',
        upiPayeeName: '',
      }).success,
    ).toBe(false);
  });
});

describe('CreateGroupInputSchema', () => {
  it('defaults student weight to 5000 basis points (50%)', () => {
    const parsed = CreateGroupInputSchema.parse({ name: '  Sunday Turf Squad  ' });
    expect(parsed).toEqual({
      name: 'Sunday Turf Squad',
      defaultStudentWeightBp: DEFAULT_STUDENT_WEIGHT_BP,
    });
  });

  it('accepts boundary student weights 3000 and 7000', () => {
    expect(
      CreateGroupInputSchema.parse({ name: 'Group A', defaultStudentWeightBp: 3000 })
        .defaultStudentWeightBp,
    ).toBe(3000);
    expect(
      CreateGroupInputSchema.parse({ name: 'Group B', defaultStudentWeightBp: 7000 })
        .defaultStudentWeightBp,
    ).toBe(7000);
  });

  it('rejects out-of-range or non-integer student weights', () => {
    expect(
      CreateGroupInputSchema.safeParse({ name: 'Group A', defaultStudentWeightBp: 2999 }).success,
    ).toBe(false);
    expect(
      CreateGroupInputSchema.safeParse({ name: 'Group A', defaultStudentWeightBp: 7001 }).success,
    ).toBe(false);
    expect(
      CreateGroupInputSchema.safeParse({ name: 'Group A', defaultStudentWeightBp: 4500.5 }).success,
    ).toBe(false);
  });
});
