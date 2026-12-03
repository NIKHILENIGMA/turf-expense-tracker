import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  PreviewSplitInputSchema,
  PublishSessionInputSchema,
  SplitPreviewDtoSchema,
} from '@/contracts/split';
import { SplitError } from '@/domain/split';
import {
  isUniqueSlugViolation,
  mapSplitErrorToDomainError,
} from '@/server/services/session-split.service';

const PLAYER_A_ID = '11111111-1111-4111-8111-111111111111';
const PLAYER_B_ID = '22222222-2222-4222-8222-222222222222';

describe('PreviewSplitInputSchema', () => {
  it('accepts an empty object for previewing a persisted draft', () => {
    expect(PreviewSplitInputSchema.parse({})).toEqual({});
  });

  it('accepts optional overrides for studentWeightBp, totalPaise, and unique attendees', () => {
    const parsed = PreviewSplitInputSchema.parse({
      studentWeightBp: 5_000,
      totalPaise: 218_000,
      attendees: [
        { playerId: PLAYER_A_ID, tier: 'FULL' },
        { playerId: PLAYER_B_ID, tier: 'CUSTOM', customPaise: 50_000 },
      ],
    });

    expect(parsed.studentWeightBp).toBe(5_000);
    expect(parsed.totalPaise).toBe(218_000);
    expect(parsed.attendees).toHaveLength(2);
    expect(parsed.attendees?.[0]?.customPaise).toBeNull();
    expect(parsed.attendees?.[1]?.customPaise).toBe(50_000);
  });

  it('rejects duplicate playerIds, invalid studentWeightBp, or negative totalPaise', () => {
    expect(
      PreviewSplitInputSchema.safeParse({
        attendees: [
          { playerId: PLAYER_A_ID, tier: 'FULL' },
          { playerId: PLAYER_A_ID, tier: 'STUDENT' },
        ],
      }).success,
    ).toBe(false);

    expect(
      PreviewSplitInputSchema.safeParse({
        studentWeightBp: 2_500,
      }).success,
    ).toBe(false);

    expect(
      PreviewSplitInputSchema.safeParse({
        totalPaise: -100,
      }).success,
    ).toBe(false);
  });
});

describe('PublishSessionInputSchema', () => {
  it('defaults allowUnrecoveredGap to false when omitted', () => {
    expect(PublishSessionInputSchema.parse({})).toEqual({
      allowUnrecoveredGap: false,
    });
  });

  it('accepts explicit allowUnrecoveredGap boolean', () => {
    expect(PublishSessionInputSchema.parse({ allowUnrecoveredGap: true })).toEqual({
      allowUnrecoveredGap: true,
    });
  });
});

describe('SplitPreviewDtoSchema', () => {
  it('validates a complete preview DTO payload', () => {
    const dto = SplitPreviewDtoSchema.parse({
      totalPaise: 218_000,
      customTotalPaise: 0,
      weightedPoolPaise: 218_000,
      allocatedTotalPaise: 218_000,
      unrecoveredPaise: 0,
      studentWeightBp: 5_000,
      remainderRecipientTier: 'FULL',
      canPublish: true,
      warnings: [],
      shares: [
        {
          playerId: PLAYER_A_ID,
          playerName: 'Nikhil',
          isOrganizer: true,
          tier: 'FULL',
          weightBp: 10_000,
          customPaise: null,
          sharePaise: 218_000,
          resultingStatus: 'SETTLED',
        },
      ],
    });

    expect(dto.canPublish).toBe(true);
    expect(dto.shares[0]?.resultingStatus).toBe('SETTLED');
  });

  it('validates creditAvailablePaise, creditAppliedPaise, and netDuePaise on SplitPreviewShareDto', () => {
    const dto = SplitPreviewDtoSchema.parse({
      totalPaise: 50_000,
      customTotalPaise: 0,
      weightedPoolPaise: 50_000,
      allocatedTotalPaise: 50_000,
      unrecoveredPaise: 0,
      studentWeightBp: 5_000,
      remainderRecipientTier: 'FULL',
      canPublish: true,
      warnings: [],
      shares: [
        {
          playerId: PLAYER_A_ID,
          playerName: 'Aarav',
          isOrganizer: false,
          tier: 'FULL',
          weightBp: 10_000,
          customPaise: null,
          sharePaise: 25_000,
          creditAvailablePaise: 10_000,
          creditAppliedPaise: 10_000,
          netDuePaise: 15_000,
          resultingStatus: 'PARTIAL',
        },
      ],
    });

    expect(dto.shares[0]?.creditAppliedPaise).toBe(10_000);
    expect(dto.shares[0]?.netDuePaise).toBe(15_000);
  });
});

describe('SessionSplitService helpers', () => {
  it('maps SplitError to 422 UNPROCESSABLE_ENTITY DomainError with structured details', () => {
    const splitError = new SplitError(
      'CUSTOM_EXCEEDS_TOTAL',
      'Fixed custom shares exceed session total',
      {
        customTotalPaise: 60_000,
        totalPaise: 50_000,
        overflowPaise: 10_000,
      },
    );

    const domainError = mapSplitErrorToDomainError(splitError);

    expect(domainError.statusCode).toBe(422);
    expect(domainError.code).toBe('UNPROCESSABLE_ENTITY');
    expect(domainError.message).toBe('Fixed custom shares exceed session total');
    expect(domainError.details).toEqual({
      splitErrorCode: 'CUSTOM_EXCEEDS_TOTAL',
      customTotalPaise: 60_000,
      totalPaise: 50_000,
      overflowPaise: 10_000,
    });
  });

  it('detects PostgreSQL 23505 unique violations directly and through Drizzle cause chains', () => {
    expect(isUniqueSlugViolation({ code: '23505', constraint: 'sessions_public_slug_key' })).toBe(
      true,
    );
    expect(isUniqueSlugViolation({ cause: { code: '23505' } })).toBe(true);
    expect(isUniqueSlugViolation({ code: '22P02' })).toBe(false);
    expect(isUniqueSlugViolation(null)).toBe(false);
  });
});
