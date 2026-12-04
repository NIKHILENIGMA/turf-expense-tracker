import { z } from 'zod';
import { STUDENT_WEIGHT_BP_MAX, STUDENT_WEIGHT_BP_MIN } from './groups';
import { PlayerTierSchema } from './players';
import { type AttendeeInput, AttendeeInputSchema, ShareStatusSchema } from './sessions';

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

export const PreviewSplitInputSchema = z.object({
  studentWeightBp: z
    .number()
    .int('Student weight must be an integer in basis points')
    .min(STUDENT_WEIGHT_BP_MIN, 'Student share must be at least 30% (3000 bp)')
    .max(STUDENT_WEIGHT_BP_MAX, 'Student share must be at most 70% (7000 bp)')
    .optional(),
  totalPaise: z
    .number()
    .int('Session total must be an integer in paise')
    .nonnegative('Session total cannot be negative')
    .optional(),
  attendees: z
    .array(AttendeeInputSchema)
    .refine(hasUniquePlayerIds, 'Duplicate players are not allowed in the same session')
    .optional(),
});

export type PreviewSplitInput = z.infer<typeof PreviewSplitInputSchema>;

export const SplitPreviewWarningSchema = z.object({
  code: z.enum(['UNRECOVERED_GAP']),
  message: z.string(),
  unrecoveredPaise: z.number().int().positive(),
});

export type SplitPreviewWarningDto = z.infer<typeof SplitPreviewWarningSchema>;

export const SplitPreviewShareDtoSchema = z.object({
  playerId: z.uuid(),
  playerName: z.string(),
  isOrganizer: z.boolean(),
  tier: PlayerTierSchema,
  weightBp: z.number().int().nonnegative(),
  customPaise: z.number().int().positive().nullable(),
  sharePaise: z.number().int().nonnegative(),
  creditAvailablePaise: z.number().int().nonnegative().optional(),
  creditAppliedPaise: z.number().int().nonnegative().optional(),
  netDuePaise: z.number().int().nonnegative().optional(),
  resultingStatus: ShareStatusSchema,
});

export type SplitPreviewShareDto = z.infer<typeof SplitPreviewShareDtoSchema>;

export const RemainderRecipientTierSchema = z.enum(['FULL', 'STUDENT']).nullable();
export type RemainderRecipientTierDto = z.infer<typeof RemainderRecipientTierSchema>;

export const SplitPreviewDtoSchema = z.object({
  totalPaise: z.number().int().positive(),
  customTotalPaise: z.number().int().nonnegative(),
  weightedPoolPaise: z.number().int().nonnegative(),
  allocatedTotalPaise: z.number().int().nonnegative(),
  unrecoveredPaise: z.number().int().nonnegative(),
  studentWeightBp: z.number().int().min(STUDENT_WEIGHT_BP_MIN).max(STUDENT_WEIGHT_BP_MAX),
  remainderRecipientTier: RemainderRecipientTierSchema,
  canPublish: z.boolean(),
  warnings: z.array(SplitPreviewWarningSchema),
  shares: z.array(SplitPreviewShareDtoSchema),
});

export type SplitPreviewDto = z.infer<typeof SplitPreviewDtoSchema>;

export const PublishSessionInputSchema = z.object({
  allowUnrecoveredGap: z.boolean().default(false),
});

export type PublishSessionInput = z.infer<typeof PublishSessionInputSchema>;
