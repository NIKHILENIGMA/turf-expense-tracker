import { z } from 'zod';
import { STUDENT_WEIGHT_BP_MAX, STUDENT_WEIGHT_BP_MIN } from './groups';
import { PlayerTierSchema } from './players';

export const SESSION_DURATION_MIN = 30;
export const SESSION_DURATION_MAX = 480;
export const EXPENSE_QUANTITY_MIN = 1;
export const EXPENSE_QUANTITY_MAX = 999;
export const MAX_UNIT_COST_PAISE = 10_000_000; // ₹1,00,000 per line item

/** Matches 24-hour `HH:MM` or `HH:MM:SS` time strings. */
export const START_TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

export const ExpenseCategorySchema = z.enum(['TURF', 'WATER', 'BALL', 'OTHER']);
export type ExpenseCategoryDto = z.infer<typeof ExpenseCategorySchema>;

export const SessionStatusSchema = z.enum(['DRAFT', 'PUBLISHED', 'SETTLED']);
export type SessionStatusDto = z.infer<typeof SessionStatusSchema>;

export const ShareStatusSchema = z.enum(['UNPAID', 'PARTIAL', 'PENDING_VERIFICATION', 'SETTLED']);
export type ShareStatusDto = z.infer<typeof ShareStatusSchema>;

export const ExpenseItemInputSchema = z.object({
  category: ExpenseCategorySchema,
  label: z
    .string()
    .trim()
    .min(1, 'Expense label is required')
    .max(80, 'Expense label must be at most 80 characters'),
  unitCostPaise: z
    .number()
    .int('Unit cost must be an integer in paise')
    .positive('Unit cost must be greater than 0')
    .max(MAX_UNIT_COST_PAISE, 'Unit cost exceeds maximum allowed limit'),
  quantity: z
    .number()
    .int('Quantity must be a whole number')
    .min(EXPENSE_QUANTITY_MIN, 'Quantity must be at least 1')
    .max(EXPENSE_QUANTITY_MAX, 'Quantity must be at most 999')
    .default(1),
});

export type ExpenseItemInput = z.infer<typeof ExpenseItemInputSchema>;

export const AttendeeInputSchema = z
  .object({
    playerId: z.uuid('Invalid player ID'),
    tier: PlayerTierSchema,
    customPaise: z.number().int().positive().nullable().optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (data.tier === 'CUSTOM' && (data.customPaise === null || data.customPaise <= 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['customPaise'],
        message: 'Custom amount (in paise) must be greater than 0 when tier is CUSTOM',
      });
    }
    if (data.tier !== 'CUSTOM' && data.customPaise !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['customPaise'],
        message: 'Custom amount is only allowed when tier is CUSTOM',
      });
    }
  });

export type AttendeeInput = z.infer<typeof AttendeeInputSchema>;

function hasUniquePlayerIds(attendees: readonly AttendeeInput[]): boolean {
  const seen = new Set<string>();
  for (const attendee of attendees) {
    if (seen.has(attendee.playerId)) {
      return false;
    }
    seen.add(attendee.playerId);
  }
  return true;
}

const UniqueAttendeesSchema = z
  .array(AttendeeInputSchema)
  .refine(hasUniquePlayerIds, 'Duplicate players are not allowed in the same session');

export const CreateSessionInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Session title is required')
    .max(120, 'Session title must be at most 120 characters'),
  sessionDate: z.iso.date('Session date must be in YYYY-MM-DD format'),
  startTime: z.string().regex(START_TIME_REGEX, 'Start time must be in HH:MM format'),
  durationMin: z
    .number()
    .int('Duration must be in whole minutes')
    .min(SESSION_DURATION_MIN, 'Duration must be at least 30 minutes')
    .max(SESSION_DURATION_MAX, 'Duration must be at most 480 minutes')
    .default(120),
  studentWeightBp: z
    .number()
    .int('Student weight must be an integer in basis points')
    .min(STUDENT_WEIGHT_BP_MIN, 'Student share must be at least 30% (3000 bp)')
    .max(STUDENT_WEIGHT_BP_MAX, 'Student share must be at most 70% (7000 bp)')
    .optional(),
  expenseItems: z.array(ExpenseItemInputSchema).default([]),
  attendees: UniqueAttendeesSchema.default([]),
});

export type CreateSessionInput = z.infer<typeof CreateSessionInputSchema>;

export const UpdateSessionInputSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Session title is required')
    .max(120, 'Session title must be at most 120 characters')
    .optional(),
  sessionDate: z.iso.date('Session date must be in YYYY-MM-DD format').optional(),
  startTime: z.string().regex(START_TIME_REGEX, 'Start time must be in HH:MM format').optional(),
  durationMin: z
    .number()
    .int('Duration must be in whole minutes')
    .min(SESSION_DURATION_MIN, 'Duration must be at least 30 minutes')
    .max(SESSION_DURATION_MAX, 'Duration must be at most 480 minutes')
    .optional(),
  studentWeightBp: z
    .number()
    .int('Student weight must be an integer in basis points')
    .min(STUDENT_WEIGHT_BP_MIN, 'Student share must be at least 30% (3000 bp)')
    .max(STUDENT_WEIGHT_BP_MAX, 'Student share must be at most 70% (7000 bp)')
    .optional(),
  expenseItems: z.array(ExpenseItemInputSchema).optional(),
  attendees: UniqueAttendeesSchema.optional(),
});

export type UpdateSessionInput = z.infer<typeof UpdateSessionInputSchema>;

export const ExpenseItemDtoSchema = z.object({
  id: z.uuid(),
  category: ExpenseCategorySchema,
  label: z.string(),
  unitCostPaise: z.number().int().positive(),
  quantity: z.number().int().positive(),
  lineTotalPaise: z.number().int().positive(),
});

export type ExpenseItemDto = z.infer<typeof ExpenseItemDtoSchema>;

export const SessionPendingClaimDtoSchema = z.object({
  id: z.uuid(),
  amountPaise: z.number().int().positive(),
  mode: z.enum(['UPI', 'CASH']),
  note: z.string().nullable(),
  claimedAt: z.iso.datetime(),
});

export type SessionPendingClaimDto = z.infer<typeof SessionPendingClaimDtoSchema>;

export const SessionShareDtoSchema = z.object({
  id: z.uuid(),
  playerId: z.uuid(),
  playerName: z.string(),
  isOrganizer: z.boolean(),
  tier: PlayerTierSchema,
  weightBp: z.number().int().nonnegative(),
  customPaise: z.number().int().positive().nullable(),
  sharePaise: z.number().int().nonnegative(),
  creditAppliedPaise: z.number().int().nonnegative(),
  paidPaise: z.number().int().nonnegative(),
  status: ShareStatusSchema,
  pendingClaim: SessionPendingClaimDtoSchema.nullable(),
  lastRejectedReason: z.string().nullable().default(null),
});

export type SessionShareDto = z.infer<typeof SessionShareDtoSchema>;

export const SessionSummaryDtoSchema = z.object({
  id: z.uuid(),
  groupId: z.uuid(),
  title: z.string(),
  sessionDate: z.iso.date(),
  startTime: z.string(),
  durationMin: z.number().int(),
  studentWeightBp: z.number().int(),
  status: SessionStatusSchema,
  publicSlug: z.string().nullable(),
  totalPaise: z.number().int().nonnegative(),
  attendeeCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export type SessionSummaryDto = z.infer<typeof SessionSummaryDtoSchema>;

export const SessionDetailDtoSchema = SessionSummaryDtoSchema.omit({
  attendeeCount: true,
}).extend({
  expenseItems: z.array(ExpenseItemDtoSchema),
  shares: z.array(SessionShareDtoSchema),
});

export type SessionDetailDto = z.infer<typeof SessionDetailDtoSchema>;
