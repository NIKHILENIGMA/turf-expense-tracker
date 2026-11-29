/**
 * Pure integer-paise money helpers.
 * All monetary amounts are stored and calculated in integer paise (1 INR = 100 paise).
 */

export type Paise = number;

export function assertPaise(amount: number, label = 'amount'): Paise {
  if (!Number.isSafeInteger(amount)) {
    throw new RangeError(`${label} must be a safe integer in paise, received: ${amount}`);
  }
  return amount;
}

export function rupeesToPaise(rupees: number): Paise {
  if (!Number.isFinite(rupees)) {
    throw new RangeError(`rupees must be a finite number, received: ${rupees}`);
  }
  return Math.round(rupees * 100);
}

export function paiseToRupees(paise: Paise): number {
  assertPaise(paise, 'paise');
  return paise / 100;
}

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

export function formatInr(paise: Paise): string {
  assertPaise(paise, 'paise');
  return inrFormatter.format(paise / 100);
}
