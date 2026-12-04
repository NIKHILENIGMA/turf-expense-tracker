import { z } from 'zod';
import { MAX_CLAIM_AMOUNT_PAISE, MAX_CLAIM_NOTE_LENGTH, PaymentModeSchema } from './public-session';
import { SessionStatusSchema, ShareStatusSchema } from './sessions';

export const MAX_PAYMENT_AMOUNT_PAISE = MAX_CLAIM_AMOUNT_PAISE; // ₹10,000 per payment
export const MAX_PAYMENT_NOTE_LENGTH = MAX_CLAIM_NOTE_LENGTH;
export const MAX_REJECTION_REASON_LENGTH = 140;

export const PaymentAllocationKindSchema = z.enum(['SHARE', 'CREDIT']);
export type PaymentAllocationKindDto = z.infer<typeof PaymentAllocationKindSchema>;

const optionalTrimmedText = (maxLength: number, label: string) =>
  z
    .string()
    .trim()
    .max(maxLength, `${label} must be at most ${maxLength} characters`)
    .nullable()
    .optional()
    .transform((value) => (value && value.length > 0 ? value : null));

export const ApprovePaymentInputSchema = z.object({
  amountPaise: z
    .number()
    .int('Amount must be an integer in paise')
    .min(1, 'Approved amount must be at least ₹0.01')
    .max(MAX_PAYMENT_AMOUNT_PAISE, 'Approved amount cannot exceed ₹10,000')
    .optional(),
});

export type ApprovePaymentInput = z.infer<typeof ApprovePaymentInputSchema>;

export const RejectPaymentInputSchema = z.object({
  reason: optionalTrimmedText(MAX_REJECTION_REASON_LENGTH, 'Rejection reason'),
});

export type RejectPaymentInput = z.infer<typeof RejectPaymentInputSchema>;

export const RecordDirectPaymentInputSchema = z.object({
  amountPaise: z
    .number()
    .int('Payment amount must be an integer in paise')
    .min(1, 'Payment amount must be at least ₹0.01')
    .max(MAX_PAYMENT_AMOUNT_PAISE, 'Payment amount cannot exceed ₹10,000'),
  mode: PaymentModeSchema.default('CASH'),
  receivedAt: z.iso.datetime('Invalid receivedAt ISO datetime').optional(),
  sessionShareId: z.uuid('Invalid session share ID').nullable().optional().default(null),
  note: optionalTrimmedText(MAX_PAYMENT_NOTE_LENGTH, 'Note'),
  idempotencyKey: z.uuid('Invalid idempotency key'),
});

export type RecordDirectPaymentInput = z.infer<typeof RecordDirectPaymentInputSchema>;

export const PaymentAllocationDtoSchema = z.object({
  id: z.uuid(),
  sessionShareId: z.uuid().nullable(),
  beneficiaryPlayerId: z.uuid(),
  allocatedPaise: z.number().int().positive(),
  kind: PaymentAllocationKindSchema,
});

export type PaymentAllocationDto = z.infer<typeof PaymentAllocationDtoSchema>;

export const ApprovePaymentResultDtoSchema = z.object({
  paymentId: z.uuid(),
  groupId: z.uuid(),
  sessionId: z.uuid().nullable(),
  payerPlayerId: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: PaymentModeSchema,
  verificationStatus: z.literal('APPROVED'),
  approvedAt: z.iso.datetime(),
  shareId: z.uuid().nullable(),
  shareStatus: ShareStatusSchema.nullable(),
  sessionStatus: SessionStatusSchema.nullable(),
  allocatedSharePaise: z.number().int().nonnegative(),
  surplusPaise: z.number().int().nonnegative(),
  allocations: z.array(PaymentAllocationDtoSchema),
  affectedSessionIds: z.array(z.uuid()).optional(),
  settledSessionIds: z.array(z.uuid()).optional(),
  newCreditBalancePaise: z.number().int().nonnegative().optional(),
  alreadyProcessed: z.boolean(),
});

export type ApprovePaymentResultDto = z.infer<typeof ApprovePaymentResultDtoSchema>;

export const RejectPaymentResultDtoSchema = z.object({
  paymentId: z.uuid(),
  groupId: z.uuid(),
  sessionId: z.uuid().nullable(),
  verificationStatus: z.literal('REJECTED'),
  rejectedReason: z.string().nullable(),
  shareId: z.uuid().nullable(),
  shareStatus: ShareStatusSchema.nullable(),
  alreadyProcessed: z.boolean(),
});

export type RejectPaymentResultDto = z.infer<typeof RejectPaymentResultDtoSchema>;

export const RecordPaymentResultDtoSchema = z.object({
  paymentId: z.uuid(),
  groupId: z.uuid(),
  payerPlayerId: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: PaymentModeSchema,
  source: z.literal('ORGANIZER'),
  verificationStatus: z.literal('APPROVED'),
  receivedAt: z.iso.datetime(),
  allocatedSharePaise: z.number().int().nonnegative(),
  surplusPaise: z.number().int().nonnegative(),
  affectedSessionId: z.uuid().nullable(),
  affectedSessionStatus: SessionStatusSchema.nullable(),
  allocations: z.array(PaymentAllocationDtoSchema),
  affectedSessionIds: z.array(z.uuid()).optional(),
  settledSessionIds: z.array(z.uuid()).optional(),
  newCreditBalancePaise: z.number().int().nonnegative().optional(),
  created: z.boolean(),
});

export type RecordPaymentResultDto = z.infer<typeof RecordPaymentResultDtoSchema>;

export const ReversePaymentInputSchema = z.object({
  reason: optionalTrimmedText(MAX_REJECTION_REASON_LENGTH, 'Reversal reason'),
  idempotencyKey: z.uuid('Invalid idempotency key'),
});

export type ReversePaymentInput = z.infer<typeof ReversePaymentInputSchema>;

export const ReversePaymentResultDtoSchema = z.object({
  reversalPaymentId: z.uuid(),
  reversedPaymentId: z.uuid(),
  groupId: z.uuid(),
  payerPlayerId: z.uuid(),
  amountPaise: z.number().int().positive(),
  revertedSharePaise: z.number().int().nonnegative(),
  reversedSurplusPaise: z.number().int().nonnegative(),
  newCreditBalancePaise: z.number().int().nonnegative(),
  reopenedSessionIds: z.array(z.uuid()),
  alreadyReversed: z.boolean(),
});

export type ReversePaymentResultDto = z.infer<typeof ReversePaymentResultDtoSchema>;

export const VerificationQueueItemDtoSchema = z.object({
  paymentId: z.uuid(),
  sessionId: z.uuid(),
  sessionTitle: z.string(),
  sessionDate: z.iso.date(),
  shareId: z.uuid(),
  payerPlayerId: z.uuid(),
  playerName: z.string(),
  mode: PaymentModeSchema,
  claimedAmountPaise: z.number().int().positive(),
  expectedNetDuePaise: z.number().int().nonnegative(),
  sharePaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  creditAppliedPaise: z.number().int().nonnegative(),
  note: z.string().nullable(),
  claimedAt: z.iso.datetime(),
});

export type VerificationQueueItemDto = z.infer<typeof VerificationQueueItemDtoSchema>;

export const VerificationQueueDtoSchema = z.object({
  groupId: z.uuid(),
  groupName: z.string(),
  pendingCount: z.number().int().nonnegative(),
  totalClaimedPaise: z.number().int().nonnegative(),
  items: z.array(VerificationQueueItemDtoSchema),
});

export type VerificationQueueDto = z.infer<typeof VerificationQueueDtoSchema>;
