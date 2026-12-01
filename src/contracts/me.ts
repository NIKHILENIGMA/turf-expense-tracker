import { z } from 'zod';

/** Matches standard Indian UPI VPA handles such as `name@okaxis` or `turf.club@ybl`. */
export const UPI_VPA_REGEX = /^[A-Za-z0-9._-]{2,255}@[a-zA-Z]{2,64}$/;

export const UpdateMeInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'Display name is required')
    .max(80, 'Display name must be at most 80 characters'),
  upiVpa: z
    .string()
    .trim()
    .toLowerCase()
    .regex(UPI_VPA_REGEX, 'Enter a valid UPI ID (e.g. name@okaxis)'),
  upiPayeeName: z
    .string()
    .trim()
    .min(1, 'UPI payee name is required')
    .max(80, 'UPI payee name must be at most 80 characters'),
});

export type UpdateMeInput = z.infer<typeof UpdateMeInputSchema>;

export const OrganizerProfileDtoSchema = z.object({
  id: z.string(),
  email: z.email(),
  name: z.string(),
  upiVpa: z.string().nullable(),
  upiPayeeName: z.string().nullable(),
});

export type OrganizerProfileDto = z.infer<typeof OrganizerProfileDtoSchema>;
