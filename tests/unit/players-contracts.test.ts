import { describe, expect, it } from 'vitest';
import {
  CreatePlayerInputSchema,
  normalizeIndianPhone,
  UpdatePlayerInputSchema,
} from '@/contracts/players';

describe('normalizeIndianPhone', () => {
  it('returns null for null, undefined, or blank strings', () => {
    expect(normalizeIndianPhone(null)).toBeNull();
    expect(normalizeIndianPhone(undefined)).toBeNull();
    expect(normalizeIndianPhone('')).toBeNull();
    expect(normalizeIndianPhone('   - () ')).toBeNull();
  });

  it('normalizes valid 10-digit Indian mobile numbers with optional prefixes and formatting', () => {
    expect(normalizeIndianPhone('9876543210')).toBe('9876543210');
    expect(normalizeIndianPhone('6123456789')).toBe('6123456789');
    expect(normalizeIndianPhone('+91 98765-43210')).toBe('9876543210');
    expect(normalizeIndianPhone('91 98765 43210')).toBe('9876543210');
    expect(normalizeIndianPhone('09876543210')).toBe('9876543210');
    expect(normalizeIndianPhone('(0) 87654-32109')).toBe('8765432109');
  });

  it('returns undefined for invalid mobile numbers', () => {
    const invalidNumbers = [
      '5876543210',
      '1234567890',
      '987654321',
      '98765432101',
      '+91 5876543210',
      '+1 9876543210',
      '98765abcde',
    ];
    for (const raw of invalidNumbers) {
      expect(normalizeIndianPhone(raw), `expected ${raw} to be invalid`).toBeUndefined();
    }
  });
});

describe('CreatePlayerInputSchema', () => {
  it('applies defaults and trims name when optional fields are omitted', () => {
    const parsed = CreatePlayerInputSchema.parse({ name: '  Aman  ' });
    expect(parsed).toEqual({
      name: 'Aman',
      phone: null,
      defaultTier: 'FULL',
      defaultCustomPaise: null,
    });
  });

  it('normalizes phone and treats blank phone as null', () => {
    expect(CreatePlayerInputSchema.parse({ name: 'Aman', phone: '+91 98765 43210' }).phone).toBe(
      '9876543210',
    );

    expect(CreatePlayerInputSchema.parse({ name: 'Aman', phone: '   ' }).phone).toBeNull();
  });

  it('rejects invalid phone numbers', () => {
    const result = CreatePlayerInputSchema.safeParse({ name: 'Aman', phone: '5123456789' });
    expect(result.success).toBe(false);
  });

  it('accepts CUSTOM tier with positive integer defaultCustomPaise', () => {
    const parsed = CreatePlayerInputSchema.parse({
      name: 'Rohan',
      defaultTier: 'CUSTOM',
      defaultCustomPaise: 15000,
    });
    expect(parsed).toEqual({
      name: 'Rohan',
      phone: null,
      defaultTier: 'CUSTOM',
      defaultCustomPaise: 15000,
    });
  });

  it('rejects CUSTOM tier without a positive integer defaultCustomPaise', () => {
    expect(
      CreatePlayerInputSchema.safeParse({ name: 'Rohan', defaultTier: 'CUSTOM' }).success,
    ).toBe(false);
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'CUSTOM',
        defaultCustomPaise: null,
      }).success,
    ).toBe(false);
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'CUSTOM',
        defaultCustomPaise: 0,
      }).success,
    ).toBe(false);
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'CUSTOM',
        defaultCustomPaise: -500,
      }).success,
    ).toBe(false);
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'CUSTOM',
        defaultCustomPaise: 150.5,
      }).success,
    ).toBe(false);
  });

  it('rejects defaultCustomPaise when tier is FULL or STUDENT', () => {
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'FULL',
        defaultCustomPaise: 10000,
      }).success,
    ).toBe(false);
    expect(
      CreatePlayerInputSchema.safeParse({
        name: 'Rohan',
        defaultTier: 'STUDENT',
        defaultCustomPaise: 10000,
      }).success,
    ).toBe(false);
  });
});

describe('UpdatePlayerInputSchema', () => {
  it('accepts partial updates including clearing phone to null', () => {
    expect(UpdatePlayerInputSchema.parse({ name: '  Kabir  ' })).toEqual({ name: 'Kabir' });
    expect(UpdatePlayerInputSchema.parse({ phone: '' })).toEqual({ phone: null });
    expect(UpdatePlayerInputSchema.parse({ phone: '09876543210' })).toEqual({
      phone: '9876543210',
    });
  });

  it('requires defaultCustomPaise when changing tier to CUSTOM', () => {
    expect(UpdatePlayerInputSchema.safeParse({ defaultTier: 'CUSTOM' }).success).toBe(false);
    expect(
      UpdatePlayerInputSchema.safeParse({ defaultTier: 'CUSTOM', defaultCustomPaise: null })
        .success,
    ).toBe(false);
    expect(
      UpdatePlayerInputSchema.parse({ defaultTier: 'CUSTOM', defaultCustomPaise: 12000 }),
    ).toEqual({
      defaultTier: 'CUSTOM',
      defaultCustomPaise: 12000,
    });
  });

  it('rejects non-null defaultCustomPaise when changing tier to FULL or STUDENT', () => {
    expect(
      UpdatePlayerInputSchema.safeParse({ defaultTier: 'STUDENT', defaultCustomPaise: 12000 })
        .success,
    ).toBe(false);
    expect(
      UpdatePlayerInputSchema.parse({ defaultTier: 'STUDENT', defaultCustomPaise: null }),
    ).toEqual({
      defaultTier: 'STUDENT',
      defaultCustomPaise: null,
    });
  });
});
