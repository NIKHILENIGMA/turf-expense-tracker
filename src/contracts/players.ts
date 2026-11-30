import { z } from 'zod';

/** Matches a normalized 10-digit Indian mobile number starting with 6–9. */
export const INDIAN_MOBILE_REGEX = /^[6-9]\d{9}$/;

/**
 * Strips formatting characters and optional `+91` / `91` / `0` prefixes from an Indian mobile number.
 * Returns `null` for blank input, the 10-digit string if valid, or `undefined` if invalid.
 */
export function normalizeIndianPhone(raw: string | null | undefined): string | null | undefined {
  if (raw === null || raw === undefined) {
    return null;
  }

  const compact = raw.replace(/[\s\-()]/g, '');
  if (compact.length === 0) {
    return null;
  }

  let digits = compact;
  if (digits.startsWith('+91')) {
    digits = digits.slice(3);
  } else if (digits.startsWith('91') && digits.length === 12) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0') && digits.length === 11) {
    digits = digits.slice(1);
  }

  return INDIAN_MOBILE_REGEX.test(digits) ? digits : undefined;
}

export const PlayerTierSchema = z.enum(['FULL', 'STUDENT', 'CUSTOM']);
export type PlayerTierDto = z.infer<typeof PlayerTierSchema>;

export const OptionalIndianPhoneSchema = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value, ctx): string | null => {
    const normalized = normalizeIndianPhone(value);
    if (normalized === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Enter a valid 10-digit Indian mobile number',
      });
      return z.NEVER;
    }
    return normalized;
  });

export const CreatePlayerInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Player name is required')
      .max(80, 'Player name must be at most 80 characters'),
    phone: OptionalIndianPhoneSchema.optional().default(null),
    defaultTier: PlayerTierSchema.default('FULL'),
    defaultCustomPaise: z.number().int().positive().nullable().optional().default(null),
  })
  .superRefine((data, ctx) => {
    if (
      data.defaultTier === 'CUSTOM' &&
      (data.defaultCustomPaise === null || data.defaultCustomPaise <= 0)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultCustomPaise'],
        message: 'Custom share amount (in paise) must be greater than 0 when tier is CUSTOM',
      });
    }
    if (data.defaultTier !== 'CUSTOM' && data.defaultCustomPaise !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultCustomPaise'],
        message: 'Custom share amount is only allowed when tier is CUSTOM',
      });
    }
  });

export type CreatePlayerInput = z.infer<typeof CreatePlayerInputSchema>;

export const UpdatePlayerInputSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Player name is required')
      .max(80, 'Player name must be at most 80 characters')
      .optional(),
    phone: OptionalIndianPhoneSchema.optional(),
    defaultTier: PlayerTierSchema.optional(),
    defaultCustomPaise: z.number().int().positive().nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.defaultTier === 'CUSTOM' &&
      (data.defaultCustomPaise === undefined || data.defaultCustomPaise === null)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultCustomPaise'],
        message: 'Custom share amount (in paise) is required when changing tier to CUSTOM',
      });
    }
    if (
      data.defaultTier !== undefined &&
      data.defaultTier !== 'CUSTOM' &&
      data.defaultCustomPaise !== undefined &&
      data.defaultCustomPaise !== null
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['defaultCustomPaise'],
        message: 'Custom share amount must be null when tier is not CUSTOM',
      });
    }
  });

export type UpdatePlayerInput = z.infer<typeof UpdatePlayerInputSchema>;

export const PlayerDtoSchema = z.object({
  id: z.uuid(),
  groupId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  defaultTier: PlayerTierSchema,
  defaultCustomPaise: z.number().int().nullable(),
  isOrganizer: z.boolean(),
  isGuest: z.boolean(),
  creditBalancePaise: z.number().int().nonnegative(),
  createdAt: z.iso.datetime(),
});

export type PlayerDto = z.infer<typeof PlayerDtoSchema>;
