/**
 * Pure UPI payment deep-link (`upi://pay`) builder.
 * Framework-free: no Next.js, React, Drizzle, or `server-only` imports.
 */

import { assertPaise, type Paise } from './money';

export const MAX_UPI_NOTE_LENGTH = 50;

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export type BuildUpiPayUriInput = {
  vpa: string;
  payeeName: string;
  amountPaise: Paise;
  sessionDate: string;
  playerName: string;
};

/**
 * Formats an ISO calendar date (`YYYY-MM-DD`) into `dd-MMM` (e.g., `2026-12-06` -> `06-Dec`)
 * using pure string parsing so output is completely independent of host timezone or locale.
 */
export function formatUpiNoteDate(sessionDate: string): string {
  const match = ISO_DATE_PATTERN.exec(sessionDate.trim());
  if (!match) {
    throw new RangeError(`sessionDate must be YYYY-MM-DD, received: "${sessionDate}"`);
  }

  const month = Number(match[2]);
  const day = Number(match[3]);
  const monthName = MONTH_SHORT_NAMES[month - 1];

  if (!monthName || day < 1 || day > 31) {
    throw new RangeError(`sessionDate has an invalid calendar month/day: "${sessionDate}"`);
  }

  return `${match[3]}-${monthName}`;
}

/**
 * Builds a concise UPI transaction note (`Turf <dd-MMM> - <player>`) normalized for
 * whitespace and safely truncated to 50 characters per UPI specification limits.
 */
export function buildUpiTransactionNote(sessionDate: string, playerName: string): string {
  const dateLabel = formatUpiNoteDate(sessionDate);
  const cleanPlayer = playerName.trim().replace(/\s+/g, ' ');
  const rawNote =
    cleanPlayer.length > 0 ? `Turf ${dateLabel} - ${cleanPlayer}` : `Turf ${dateLabel}`;

  if (rawNote.length <= MAX_UPI_NOTE_LENGTH) {
    return rawNote;
  }

  return rawNote.slice(0, MAX_UPI_NOTE_LENGTH).trimEnd();
}

/**
 * Formats integer paise as an exact 2-decimal INR string (e.g., `21800` -> `"218.00"`).
 */
function formatPaiseAsUpiAmount(amountPaise: Paise): string {
  const paise = assertPaise(amountPaise, 'amountPaise');
  if (paise <= 0) {
    throw new RangeError(`amountPaise must be > 0 for UPI payment, received: ${paise}`);
  }

  const rupees = Math.floor(paise / 100);
  const remainderPaise = paise % 100;
  return `${rupees}.${String(remainderPaise).padStart(2, '0')}`;
}

/**
 * Builds an RFC-3986 percent-encoded `upi://pay` URI (`%20` for spaces, never `+`)
 * suitable for both mobile UPI app deep links and scannable QR codes.
 */
export function buildUpiPayUri(input: BuildUpiPayUriInput): string {
  const cleanVpa = input.vpa.trim();
  if (cleanVpa.length === 0) {
    throw new RangeError('UPI VPA must be a non-empty string');
  }

  const cleanPayee = input.payeeName.trim().replace(/\s+/g, ' ') || cleanVpa;
  const amount = formatPaiseAsUpiAmount(input.amountPaise);
  const note = buildUpiTransactionNote(input.sessionDate, input.playerName);

  const params: ReadonlyArray<readonly [string, string]> = [
    ['pa', cleanVpa],
    ['pn', cleanPayee],
    ['am', amount],
    ['cu', 'INR'],
    ['tn', note],
  ];

  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');

  return `upi://pay?${query}`;
}
