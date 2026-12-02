import { describe, expect, it } from 'vitest';
import { calculateRecoverySummary } from '@/domain/share-status';
import {
  buildUpiPayUri,
  buildUpiTransactionNote,
  formatUpiNoteDate,
  MAX_UPI_NOTE_LENGTH,
} from '@/domain/upi';

describe('formatUpiNoteDate', () => {
  it('formats ISO YYYY-MM-DD dates into dd-MMM without timezone drift', () => {
    expect(formatUpiNoteDate('2026-01-05')).toBe('05-Jan');
    expect(formatUpiNoteDate('2026-12-06')).toBe('06-Dec');
    expect(formatUpiNoteDate('2026-08-31')).toBe('31-Aug');
  });

  it('rejects malformed or out-of-range dates', () => {
    expect(() => formatUpiNoteDate('06-12-2026')).toThrow(RangeError);
    expect(() => formatUpiNoteDate('2026-13-01')).toThrow(RangeError);
    expect(() => formatUpiNoteDate('2026-02-00')).toThrow(RangeError);
  });
});

describe('buildUpiTransactionNote', () => {
  it('builds canonical note and collapses extra whitespace', () => {
    expect(buildUpiTransactionNote('2026-12-06', '  Aarav   Mehta  ')).toBe(
      'Turf 06-Dec - Aarav Mehta',
    );
  });

  it('truncates long player names cleanly to <= 50 characters', () => {
    const note = buildUpiTransactionNote(
      '2026-12-06',
      'Thiruvananthapuram Subramanian Venkataraman Junior',
    );
    expect(note.length).toBeLessThanOrEqual(MAX_UPI_NOTE_LENGTH);
    expect(note.startsWith('Turf 06-Dec - ')).toBe(true);
    expect(note.endsWith(' ')).toBe(false);
  });

  it('omits trailing separator when playerName is blank', () => {
    expect(buildUpiTransactionNote('2026-12-06', '   ')).toBe('Turf 06-Dec');
  });
});

describe('buildUpiPayUri', () => {
  it('builds RFC-3986 percent-encoded upi://pay URI with exact 2-decimal rupees', () => {
    const uri = buildUpiPayUri({
      vpa: 'nikhil@okaxis',
      payeeName: 'Nikhil Sharma',
      amountPaise: 21800,
      sessionDate: '2026-12-06',
      playerName: 'Aarav',
    });

    expect(uri).toBe(
      'upi://pay?pa=nikhil%40okaxis&pn=Nikhil%20Sharma&am=218.00&cu=INR&tn=Turf%2006-Dec%20-%20Aarav',
    );
    expect(uri).not.toContain('+');
  });

  it('formats sub-rupee and fractional paise amounts accurately', () => {
    expect(
      buildUpiPayUri({
        vpa: 'org@upi',
        payeeName: 'Org',
        amountPaise: 5,
        sessionDate: '2026-12-06',
        playerName: 'Rohan',
      }),
    ).toContain('&am=0.05&');

    expect(
      buildUpiPayUri({
        vpa: 'org@upi',
        payeeName: 'Org',
        amountPaise: 10950,
        sessionDate: '2026-12-06',
        playerName: 'Rohan',
      }),
    ).toContain('&am=109.50&');
  });

  it('falls back to VPA when payeeName is blank and encodes special characters', () => {
    const uri = buildUpiPayUri({
      vpa: 'turf.club@icici',
      payeeName: '   ',
      amountPaise: 15000,
      sessionDate: '2026-12-06',
      playerName: 'Raj & Simran',
    });

    expect(uri).toContain('pn=turf.club%40icici');
    expect(uri).toContain('tn=Turf%2006-Dec%20-%20Raj%20%26%20Simran');
  });

  it('throws on blank VPA or non-positive/non-integer amountPaise', () => {
    expect(() =>
      buildUpiPayUri({
        vpa: '  ',
        payeeName: 'Nikhil',
        amountPaise: 10000,
        sessionDate: '2026-12-06',
        playerName: 'Aarav',
      }),
    ).toThrow(RangeError);

    expect(() =>
      buildUpiPayUri({
        vpa: 'nikhil@okaxis',
        payeeName: 'Nikhil',
        amountPaise: 0,
        sessionDate: '2026-12-06',
        playerName: 'Aarav',
      }),
    ).toThrow(RangeError);

    expect(() =>
      buildUpiPayUri({
        vpa: 'nikhil@okaxis',
        payeeName: 'Nikhil',
        amountPaise: 100.5,
        sessionDate: '2026-12-06',
        playerName: 'Aarav',
      }),
    ).toThrow(RangeError);
  });
});

describe('calculateRecoverySummary', () => {
  it('separates confirmed recovery (including organizer self-share) from pending claims', () => {
    const summary = calculateRecoverySummary(
      [
        { sharePaise: 25000, creditAppliedPaise: 0, paidPaise: 0, isOrganizer: true },
        {
          sharePaise: 25000,
          creditAppliedPaise: 5000,
          paidPaise: 5000,
          isOrganizer: false,
          pendingClaimPaise: 15000,
        },
        {
          sharePaise: 25000,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer: false,
          pendingClaimPaise: 50000, // overpayment claim should cap at share's netDue (25000)
        },
        { sharePaise: 25000, creditAppliedPaise: 0, paidPaise: 0, isOrganizer: false },
      ],
      100000,
    );

    expect(summary).toEqual({
      totalPaise: 100000,
      confirmedPaise: 35000, // 25000 organizer + 10000 (credit+paid)
      pendingPaise: 40000, // 15000 + 25000 capped
      remainingPaise: 65000,
      confirmedPercent: 35,
      pendingPercent: 40,
      settledCount: 1,
      pendingCount: 2,
      unpaidCount: 1,
      totalAttendeeCount: 4,
    });
  });

  it('caps confirmedPercent + pendingPercent at 100% and handles fully settled sessions', () => {
    const summary = calculateRecoverySummary(
      [
        { sharePaise: 10000, creditAppliedPaise: 0, paidPaise: 0, isOrganizer: true },
        { sharePaise: 10000, creditAppliedPaise: 0, paidPaise: 10000, isOrganizer: false },
      ],
      20000,
    );

    expect(summary.confirmedPaise).toBe(20000);
    expect(summary.pendingPaise).toBe(0);
    expect(summary.remainingPaise).toBe(0);
    expect(summary.confirmedPercent).toBe(100);
    expect(summary.pendingPercent).toBe(0);
    expect(summary.settledCount).toBe(2);
    expect(summary.pendingCount).toBe(0);
    expect(summary.unpaidCount).toBe(0);
  });

  it('handles zero-total edge case cleanly without NaN', () => {
    const summary = calculateRecoverySummary([], 0);
    expect(summary).toEqual({
      totalPaise: 0,
      confirmedPaise: 0,
      pendingPaise: 0,
      remainingPaise: 0,
      confirmedPercent: 0,
      pendingPercent: 0,
      settledCount: 0,
      pendingCount: 0,
      unpaidCount: 0,
      totalAttendeeCount: 0,
    });
  });
});
