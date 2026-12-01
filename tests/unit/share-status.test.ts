import { describe, expect, it } from 'vitest';
import { computeNetDuePaise, deriveShareStatus } from '@/domain/share-status';

describe('deriveShareStatus', () => {
  it('always returns SETTLED for the organizer self-share regardless of paid/credit/claims', () => {
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: true,
        hasPendingClaim: false,
      }),
    ).toBe('SETTLED');

    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: true,
        hasPendingClaim: true,
      }),
    ).toBe('SETTLED');
  });

  it('returns SETTLED when paidPaise + creditAppliedPaise >= sharePaise', () => {
    // Exact paid coverage
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 21_800,
        isOrganizer: false,
      }),
    ).toBe('SETTLED');

    // Exact credit coverage
    expect(
      deriveShareStatus({
        sharePaise: 10_900,
        creditAppliedPaise: 10_900,
        paidPaise: 0,
        isOrganizer: false,
      }),
    ).toBe('SETTLED');

    // Combined credit + paid coverage exceeding share (even if hasPendingClaim is true)
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 10_000,
        paidPaise: 15_000,
        isOrganizer: false,
        hasPendingClaim: true,
      }),
    ).toBe('SETTLED');

    // Zero-paise share is immediately settled
    expect(
      deriveShareStatus({
        sharePaise: 0,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: false,
      }),
    ).toBe('SETTLED');
  });

  it('returns PENDING_VERIFICATION when uncovered and a pending claim exists', () => {
    // Unpaid with pending claim
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: false,
        hasPendingClaim: true,
      }),
    ).toBe('PENDING_VERIFICATION');

    // Partially covered with pending claim still surfaces PENDING_VERIFICATION
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 5_000,
        paidPaise: 5_000,
        isOrganizer: false,
        hasPendingClaim: true,
      }),
    ).toBe('PENDING_VERIFICATION');
  });

  it('returns PARTIAL when 0 < paidPaise + creditAppliedPaise < sharePaise and no pending claim', () => {
    // Partial via payment
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 10_000,
        isOrganizer: false,
      }),
    ).toBe('PARTIAL');

    // Partial via credit
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 5_000,
        paidPaise: 0,
        isOrganizer: false,
        hasPendingClaim: false,
      }),
    ).toBe('PARTIAL');
  });

  it('returns UNPAID when nothing is paid or credited and no pending claim exists', () => {
    expect(
      deriveShareStatus({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: false,
      }),
    ).toBe('UNPAID');
  });

  it('throws RangeError for non-integer paise inputs', () => {
    expect(() =>
      deriveShareStatus({
        sharePaise: 100.5,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: false,
      }),
    ).toThrow(RangeError);
  });
});

describe('computeNetDuePaise', () => {
  it('returns 0 for organizer self-shares', () => {
    expect(
      computeNetDuePaise({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
        isOrganizer: true,
      }),
    ).toBe(0);
  });

  it('computes exact remaining due paise and clamps overpayments to 0', () => {
    expect(
      computeNetDuePaise({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: 0,
      }),
    ).toBe(21_800);

    expect(
      computeNetDuePaise({
        sharePaise: 21_800,
        creditAppliedPaise: 4_800,
        paidPaise: 7_000,
        isOrganizer: false,
      }),
    ).toBe(10_000);

    expect(
      computeNetDuePaise({
        sharePaise: 21_800,
        creditAppliedPaise: 10_000,
        paidPaise: 20_000,
      }),
    ).toBe(0);
  });

  it('throws RangeError for non-integer paise inputs', () => {
    expect(() =>
      computeNetDuePaise({
        sharePaise: 21_800,
        creditAppliedPaise: 0,
        paidPaise: Number.NaN,
      }),
    ).toThrow(RangeError);
  });
});
