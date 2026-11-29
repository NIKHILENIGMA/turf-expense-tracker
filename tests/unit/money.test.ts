import { describe, expect, it } from 'vitest';
import { assertPaise, formatInr, paiseToRupees, rupeesToPaise } from '@/domain/money';

describe('money helpers (integer paise)', () => {
  it('converts rupees to integer paise without floating-point drift', () => {
    expect(rupeesToPaise(218)).toBe(21_800);
    expect(rupeesToPaise(19.99)).toBe(1_999);
    expect(rupeesToPaise(0.1 + 0.2)).toBe(30);
  });

  it('converts paise back to rupees', () => {
    expect(paiseToRupees(21_800)).toBe(218);
    expect(paiseToRupees(10_950)).toBe(109.5);
  });

  it('rejects non-integer paise values', () => {
    expect(() => assertPaise(10.5)).toThrow(RangeError);
    expect(() => assertPaise(Number.NaN)).toThrow(RangeError);
  });

  it('formats paise as en-IN INR strings', () => {
    expect(formatInr(218_000)).toBe('₹2,180');
    expect(formatInr(10_950)).toBe('₹109.5');
    expect(formatInr(10_000_000)).toBe('₹1,00,000');
  });
});
