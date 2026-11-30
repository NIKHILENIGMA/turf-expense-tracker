import { z } from 'zod';

export const STUDENT_WEIGHT_BP_MIN = 3000;
export const STUDENT_WEIGHT_BP_MAX = 7000;
export const DEFAULT_STUDENT_WEIGHT_BP = 5000;

export const CreateGroupInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Group name is required')
    .max(80, 'Group name must be at most 80 characters'),
  defaultStudentWeightBp: z
    .number()
    .int('Student weight must be an integer in basis points')
    .min(STUDENT_WEIGHT_BP_MIN, 'Student share must be at least 30% (3000 bp)')
    .max(STUDENT_WEIGHT_BP_MAX, 'Student share must be at most 70% (7000 bp)')
    .default(DEFAULT_STUDENT_WEIGHT_BP),
});

export type CreateGroupInput = z.infer<typeof CreateGroupInputSchema>;

export const GroupSummaryDtoSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  publicSlug: z.string(),
  defaultStudentWeightBp: z.number().int(),
  playerCount: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export type GroupSummaryDto = z.infer<typeof GroupSummaryDtoSchema>;
