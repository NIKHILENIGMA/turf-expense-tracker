import { z } from 'zod';
import { PlayerTierSchema } from './players';
import { ExpenseCategorySchema, ShareStatusSchema } from './sessions';

export const MAX_CLAIM_AMOUNT_PAISE = 1_000_000; // ₹10,000 per public claim
export const MAX_CLAIM_NOTE_LENGTH = 140;

const PUBLIC_SLUG_REGEX = /^[A-Za-z0-9_-]{6,32}$/;

export const PublicSlugParamSchema = z
  .string()
  .trim()
  .regex(PUBLIC_SLUG_REGEX, 'Invalid session link');

export const PaymentModeSchema = z.enum(['UPI', 'CASH']);
export type PaymentModeDto = z.infer<typeof PaymentModeSchema>;

export const PublicSessionStatusSchema = z.enum(['PUBLISHED', 'SETTLED']);
export type PublicSessionStatusDto = z.infer<typeof PublicSessionStatusSchema>;

export const CreatePublicClaimInputSchema = z.object({
  shareId: z.uuid('Invalid share ID'),
  amountPaise: z
    .number()
    .int('Claim amount must be an integer in paise')
    .min(1, 'Claim amount must be at least ₹0.01')
    .max(MAX_CLAIM_AMOUNT_PAISE, 'Claim amount cannot exceed ₹10,000'),
  mode: PaymentModeSchema.default('UPI'),
  note: z
    .string()
    .trim()
    .max(MAX_CLAIM_NOTE_LENGTH, `Note must be at most ${MAX_CLAIM_NOTE_LENGTH} characters`)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null)),
  idempotencyKey: z.uuid('Invalid idempotency key'),
});

export type CreatePublicClaimInput = z.infer<typeof CreatePublicClaimInputSchema>;

export const PublicPayeeDtoSchema = z.object({
  upiVpa: z.string().nullable(),
  payeeName: z.string(),
});

export type PublicPayeeDto = z.infer<typeof PublicPayeeDtoSchema>;

export const PublicExpenseItemDtoSchema = z.object({
  id: z.uuid(),
  category: ExpenseCategorySchema,
  label: z.string(),
  unitCostPaise: z.number().int().positive(),
  quantity: z.number().int().positive(),
  lineTotalPaise: z.number().int().positive(),
});

export type PublicExpenseItemDto = z.infer<typeof PublicExpenseItemDtoSchema>;

export const PublicPendingClaimDtoSchema = z.object({
  id: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: PaymentModeSchema,
  note: z.string().nullable(),
  claimedAt: z.iso.datetime(),
});

export type PublicPendingClaimDto = z.infer<typeof PublicPendingClaimDtoSchema>;

/**
 * Redacted public share contract — intentionally excludes `playerId`, `phone`, and `email`.
 */
export const PublicShareDtoSchema = z.object({
  id: z.uuid(),
  playerName: z.string(),
  isOrganizer: z.boolean(),
  isGuest: z.boolean(),
  tier: PlayerTierSchema,
  sharePaise: z.number().int().nonnegative(),
  creditAppliedPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  netDuePaise: z.number().int().nonnegative(),
  status: ShareStatusSchema,
  pendingClaim: PublicPendingClaimDtoSchema.nullable(),
  lastRejectedReason: z.string().nullable().default(null),
});

export type PublicShareDto = z.infer<typeof PublicShareDtoSchema>;

export const PublicRecoveryDtoSchema = z.object({
  totalPaise: z.number().int().nonnegative(),
  confirmedPaise: z.number().int().nonnegative(),
  pendingPaise: z.number().int().nonnegative(),
  remainingPaise: z.number().int().nonnegative(),
  confirmedPercent: z.number().int().min(0).max(100),
  pendingPercent: z.number().int().min(0).max(100),
  settledCount: z.number().int().nonnegative(),
  pendingCount: z.number().int().nonnegative(),
  unpaidCount: z.number().int().nonnegative(),
  totalAttendeeCount: z.number().int().nonnegative(),
});

export type PublicRecoveryDto = z.infer<typeof PublicRecoveryDtoSchema>;

export const PublicSessionDtoSchema = z.object({
  slug: PublicSlugParamSchema,
  title: z.string(),
  groupName: z.string(),
  sessionDate: z.iso.date(),
  startTime: z.string(),
  durationMin: z.number().int().positive(),
  studentWeightBp: z.number().int(),
  status: PublicSessionStatusSchema,
  totalPaise: z.number().int().nonnegative(),
  publishedAt: z.iso.datetime().nullable(),
  settledAt: z.iso.datetime().nullable(),
  payee: PublicPayeeDtoSchema,
  items: z.array(PublicExpenseItemDtoSchema),
  shares: z.array(PublicShareDtoSchema),
  recovery: PublicRecoveryDtoSchema,
});

export type PublicSessionDto = z.infer<typeof PublicSessionDtoSchema>;

export const PublicClaimResultDtoSchema = z.object({
  claimId: z.uuid(),
  shareId: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: PaymentModeSchema,
  note: z.string().nullable(),
  verificationStatus: z.literal('PENDING'),
  shareStatus: z.literal('PENDING_VERIFICATION'),
  claimedAt: z.iso.datetime(),
  merged: z.boolean(),
});

export type PublicClaimResultDto = z.infer<typeof PublicClaimResultDtoSchema>;
