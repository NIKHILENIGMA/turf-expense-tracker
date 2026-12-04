import { z } from 'zod';
import { PaymentAllocationKindSchema } from './payments';
import { PlayerTierSchema } from './players';
import { PaymentModeSchema } from './public-session';
import { SessionStatusSchema, ShareStatusSchema } from './sessions';

export const CreditTransactionReasonSchema = z.enum(['SURPLUS', 'APPLIED', 'REVERSAL', 'RECALC']);
export type CreditTransactionReasonDto = z.infer<typeof CreditTransactionReasonSchema>;

export const PaymentSourceSchema = z.enum(['CLAIM', 'ORGANIZER', 'REVERSAL']);
export type PaymentSourceDto = z.infer<typeof PaymentSourceSchema>;

export const PaymentVerificationStatusSchema = z.enum([
  'PENDING',
  'APPROVED',
  'REJECTED',
  'REVERSED',
]);
export type PaymentVerificationStatusDto = z.infer<typeof PaymentVerificationStatusSchema>;

export const PlayerLedgerPlayerDtoSchema = z.object({
  id: z.uuid(),
  groupId: z.uuid(),
  groupName: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  defaultTier: PlayerTierSchema,
  isOrganizer: z.boolean(),
});

export type PlayerLedgerPlayerDto = z.infer<typeof PlayerLedgerPlayerDtoSchema>;

export const PlayerLedgerSummaryDtoSchema = z.object({
  totalSharesPaise: z.number().int().nonnegative(),
  totalCreditAppliedPaise: z.number().int().nonnegative(),
  totalPaidPaise: z.number().int().nonnegative(),
  totalOutstandingPaise: z.number().int().nonnegative(),
  creditBalancePaise: z.number().int().nonnegative(),
  openShareCount: z.number().int().nonnegative(),
});

export type PlayerLedgerSummaryDto = z.infer<typeof PlayerLedgerSummaryDtoSchema>;

export const PlayerLedgerShareDtoSchema = z.object({
  shareId: z.uuid(),
  sessionId: z.uuid(),
  sessionTitle: z.string(),
  sessionDate: z.iso.date(),
  sessionStatus: SessionStatusSchema,
  tier: PlayerTierSchema,
  sharePaise: z.number().int().nonnegative(),
  creditAppliedPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  netDuePaise: z.number().int().nonnegative(),
  status: ShareStatusSchema,
});

export type PlayerLedgerShareDto = z.infer<typeof PlayerLedgerShareDtoSchema>;

export const PlayerLedgerAllocationDtoSchema = z.object({
  id: z.uuid(),
  kind: PaymentAllocationKindSchema,
  allocatedPaise: z.number().int().positive(),
  sessionShareId: z.uuid().nullable(),
  sessionId: z.uuid().nullable(),
  sessionTitle: z.string().nullable(),
  sessionDate: z.iso.date().nullable(),
});

export type PlayerLedgerAllocationDto = z.infer<typeof PlayerLedgerAllocationDtoSchema>;

export const PlayerLedgerPaymentDtoSchema = z.object({
  id: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: PaymentModeSchema,
  source: PaymentSourceSchema,
  verificationStatus: PaymentVerificationStatusSchema,
  receivedAt: z.iso.datetime(),
  approvedAt: z.iso.datetime().nullable(),
  rejectedReason: z.string().nullable(),
  reversesPaymentId: z.uuid().nullable(),
  note: z.string().nullable(),
  canReverse: z.boolean(),
  allocations: z.array(PlayerLedgerAllocationDtoSchema),
});

export type PlayerLedgerPaymentDto = z.infer<typeof PlayerLedgerPaymentDtoSchema>;

export const PlayerLedgerCreditTxDtoSchema = z.object({
  id: z.uuid(),
  deltaPaise: z
    .number()
    .int()
    .refine((value) => value !== 0, 'Credit delta must be non-zero'),
  reason: CreditTransactionReasonSchema,
  paymentId: z.uuid().nullable(),
  sessionShareId: z.uuid().nullable(),
  sessionTitle: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

export type PlayerLedgerCreditTxDto = z.infer<typeof PlayerLedgerCreditTxDtoSchema>;

export const PlayerLedgerDtoSchema = z.object({
  player: PlayerLedgerPlayerDtoSchema,
  summary: PlayerLedgerSummaryDtoSchema,
  shares: z.array(PlayerLedgerShareDtoSchema),
  payments: z.array(PlayerLedgerPaymentDtoSchema),
  creditTransactions: z.array(PlayerLedgerCreditTxDtoSchema),
});

export type PlayerLedgerDto = z.infer<typeof PlayerLedgerDtoSchema>;
