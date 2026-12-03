import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { planPublishShareCreditApplications } from '@/server/services/session-split.service';

const ORG_ID = '11111111-1111-4111-8111-111111111111';
const PLAYER_A_ID = '22222222-2222-4222-8222-222222222222';
const PLAYER_B_ID = '33333333-3333-4333-8333-333333333333';

describe('planPublishShareCreditApplications', () => {
  it('applies partial credit leaving PARTIAL status, full credit settling the share, and 0 credit for organizer', () => {
    const plan = planPublishShareCreditApplications(
      [
        { playerId: ORG_ID, weightBp: 10_000, sharePaise: 25_000 },
        { playerId: PLAYER_A_ID, weightBp: 10_000, sharePaise: 25_000 },
        { playerId: PLAYER_B_ID, weightBp: 10_000, sharePaise: 25_000 },
      ],
      new Map([
        [ORG_ID, { id: 'share-org', isOrganizer: true, creditBalancePaise: 10_000 }],
        [PLAYER_A_ID, { id: 'share-a', isOrganizer: false, creditBalancePaise: 10_000 }],
        [PLAYER_B_ID, { id: 'share-b', isOrganizer: false, creditBalancePaise: 30_000 }],
      ]),
    );

    expect(plan.allSharesSettled).toBe(false);
    expect(plan.items).toEqual([
      {
        shareId: 'share-org',
        playerId: ORG_ID,
        weightBp: 10_000,
        sharePaise: 25_000,
        creditAppliedPaise: 0,
        remainingCreditPaise: 10_000,
        nextStatus: 'SETTLED',
      },
      {
        shareId: 'share-a',
        playerId: PLAYER_A_ID,
        weightBp: 10_000,
        sharePaise: 25_000,
        creditAppliedPaise: 10_000,
        remainingCreditPaise: 0,
        nextStatus: 'PARTIAL',
      },
      {
        shareId: 'share-b',
        playerId: PLAYER_B_ID,
        weightBp: 10_000,
        sharePaise: 25_000,
        creditAppliedPaise: 25_000,
        remainingCreditPaise: 5_000,
        nextStatus: 'SETTLED',
      },
    ]);
  });

  it('marks allSharesSettled = true when every non-organizer share is fully covered by wallet credit', () => {
    const plan = planPublishShareCreditApplications(
      [
        { playerId: ORG_ID, weightBp: 10_000, sharePaise: 20_000 },
        { playerId: PLAYER_A_ID, weightBp: 10_000, sharePaise: 20_000 },
      ],
      new Map([
        [ORG_ID, { id: 'share-org', isOrganizer: true, creditBalancePaise: 0 }],
        [PLAYER_A_ID, { id: 'share-a', isOrganizer: false, creditBalancePaise: 20_000 }],
      ]),
    );

    expect(plan.allSharesSettled).toBe(true);
    expect(plan.items[1]).toMatchObject({
      creditAppliedPaise: 20_000,
      remainingCreditPaise: 0,
      nextStatus: 'SETTLED',
    });
  });
});
