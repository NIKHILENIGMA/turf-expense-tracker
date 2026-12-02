import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  CreatePublicClaimInputSchema,
  PublicClaimResultDtoSchema,
  PublicSessionDtoSchema,
  PublicSlugParamSchema,
} from '@/contracts/public-session';
import { buildUpiPayUri } from '@/domain/upi';
import {
  PUBLIC_CLAIM_RATE_LIMIT,
  PUBLIC_CLAIM_WINDOW_MS,
  SlidingWindowRateLimiter,
} from '@/server/rate-limit';
import {
  type ClaimPaymentRecord,
  type LockedShareRecord,
  type PendingClaimRecord,
  type PublicSessionClaimTxStore,
  type PublicSessionHeaderRecord,
  PublicSessionService,
  type PublicSessionStore,
  type PublicShareRecord,
} from '@/server/services/public-session.service';

const SLUG = 'sUnD4yTurF';
const SESSION_ID = '10000000-0000-4000-8000-000000000001';
const GROUP_ID = '20000000-0000-4000-8000-000000000002';
const ITEM_ID = '30000000-0000-4000-8000-000000000003';
const ORGANIZER_SHARE_ID = '40000000-0000-4000-8000-000000000004';
const PLAYER_SHARE_ID = '50000000-0000-4000-8000-000000000005';
const SETTLED_SHARE_ID = '60000000-0000-4000-8000-000000000006';
const PLAYER_ID = '70000000-0000-4000-8000-000000000007';
const CLAIM_ID = '80000000-0000-4000-8000-000000000008';
const KEY_FIRST = '90000000-0000-4000-8000-000000000009';
const KEY_SECOND = 'a0000000-0000-4000-8000-000000000010';
const KEY_SETTLED = 'b0000000-0000-4000-8000-000000000011';

/**
 * Stateful in-memory store exercising the full `PublicSessionService` lifecycle
 * without a live database connection.
 */
function createInMemoryPublicSessionStore(): PublicSessionStore {
  const header: PublicSessionHeaderRecord = {
    id: SESSION_ID,
    groupId: GROUP_ID,
    slug: SLUG,
    title: 'Sunday Morning Turf',
    groupName: 'Indiranagar FC',
    sessionDate: '2026-12-06',
    startTime: '07:00:00',
    durationMin: 120,
    studentWeightBp: 5000,
    status: 'PUBLISHED',
    totalPaise: 90_000,
    publishedAt: new Date('2026-12-06T09:15:00.000Z'),
    settledAt: null,
    upiVpa: 'nikhil@okaxis',
    upiPayeeName: 'Nikhil Sharma',
    organizerName: 'Nikhil',
  };

  const sharesState = new Map<
    string,
    LockedShareRecord & { name: string; isGuest: boolean; tier: PublicShareRecord['tier'] }
  >([
    [
      ORGANIZER_SHARE_ID,
      {
        id: ORGANIZER_SHARE_ID,
        playerId: '70000000-0000-4000-8000-000000000001',
        name: 'Nikhil',
        isOrganizer: true,
        isGuest: false,
        tier: 'FULL',
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'SETTLED',
      },
    ],
    [
      PLAYER_SHARE_ID,
      {
        id: PLAYER_SHARE_ID,
        playerId: PLAYER_ID,
        name: 'Aarav',
        isOrganizer: false,
        isGuest: false,
        tier: 'FULL',
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'UNPAID',
      },
    ],
    [
      SETTLED_SHARE_ID,
      {
        id: SETTLED_SHARE_ID,
        playerId: '70000000-0000-4000-8000-000000000002',
        name: 'Rohan',
        isOrganizer: false,
        isGuest: false,
        tier: 'FULL',
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 30_000,
        status: 'SETTLED',
      },
    ],
  ]);

  const pendingClaimsByShare = new Map<string, PendingClaimRecord>();
  const paymentsByIdempotencyKey = new Map<string, ClaimPaymentRecord>();

  const txStore: PublicSessionClaimTxStore = {
    async findPublishedSessionBySlug(slug) {
      return slug === header.slug ? { id: header.id, groupId: header.groupId } : null;
    },
    async findPaymentByIdempotencyKey(key) {
      return paymentsByIdempotencyKey.get(key) ?? null;
    },
    async lockSessionShareForUpdate(sessionId, shareId) {
      if (sessionId !== header.id) {
        return null;
      }
      return sharesState.get(shareId) ?? null;
    },
    async findPendingClaimForShare(shareId) {
      return pendingClaimsByShare.get(shareId) ?? null;
    },
    async updatePendingClaim(claimId, values) {
      const existing = [...pendingClaimsByShare.values()].find((item) => item.id === claimId);
      const shareId = existing?.claimShareId ?? PLAYER_SHARE_ID;
      const updated: PendingClaimRecord = {
        id: claimId,
        claimShareId: shareId,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        claimedAt: values.claimedAt,
        createdAt: existing?.createdAt ?? values.claimedAt,
      };
      pendingClaimsByShare.set(shareId, updated);
      paymentsByIdempotencyKey.set(values.idempotencyKey, {
        ...updated,
        verificationStatus: 'PENDING',
      });
      return updated;
    },
    async insertPendingClaim(values) {
      const created: PendingClaimRecord = {
        id: CLAIM_ID,
        claimShareId: values.claimShareId,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        claimedAt: values.claimedAt,
        createdAt: values.claimedAt,
      };
      pendingClaimsByShare.set(values.claimShareId, created);
      paymentsByIdempotencyKey.set(values.idempotencyKey, {
        ...created,
        verificationStatus: 'PENDING',
      });
      return created;
    },
    async markSharePendingVerification(shareId) {
      const share = sharesState.get(shareId);
      if (share) {
        share.status = 'PENDING_VERIFICATION';
      }
    },
  };

  return {
    async findPublishedSessionHeaderBySlug(slug) {
      return slug === header.slug ? header : null;
    },
    async listExpenseItems() {
      return [
        {
          id: ITEM_ID,
          category: 'TURF',
          label: '2 hr turf booking',
          unitCostPaise: 90_000,
          quantity: 1,
        },
      ];
    },
    async listRedactedShares() {
      return [...sharesState.values()].map((share) => ({
        id: share.id,
        playerName: share.name,
        isOrganizer: share.isOrganizer,
        isGuest: share.isGuest,
        tier: share.tier,
        sharePaise: share.sharePaise,
        creditAppliedPaise: share.creditAppliedPaise,
        paidPaise: share.paidPaise,
      }));
    },
    async listPendingClaimsForShares(shareIds) {
      const allowed = new Set(shareIds);
      return [...pendingClaimsByShare.values()].filter((claim) => allowed.has(claim.claimShareId));
    },
    async runClaimTransaction(fn) {
      return fn(txStore);
    },
  };
}

describe('FEAT-03 End-to-End Public Session & Claim Smoke Suite', () => {
  it('verifies full public session redaction, UPI URI parity, claim creation, idempotency, merge, guards, and rate limiting', async () => {
    let clockMs = Date.parse('2026-12-06T09:20:00.000Z');
    const unusedDb = () => {
      throw new Error('DB not used in smoke test');
    };
    const service = new PublicSessionService(
      unusedDb,
      () => new Date(clockMs),
      createInMemoryPublicSessionStore(),
    );

    // 1. Published session read redacts PII and builds valid upi://pay URI matching netDuePaise
    const validatedSlug = PublicSlugParamSchema.parse(SLUG);
    const initialSession = PublicSessionDtoSchema.parse(
      await service.getPublicSessionBySlug(validatedSlug),
    );

    const serialized = JSON.stringify(initialSession);
    expect(serialized).not.toContain('phone');
    expect(serialized).not.toContain('email');
    expect(serialized).not.toContain('groupId');
    expect(serialized).not.toContain('playerId');

    const aaravInitial = initialSession.shares.find((s) => s.id === PLAYER_SHARE_ID);
    expect(aaravInitial).toBeDefined();
    expect(aaravInitial?.netDuePaise).toBe(30_000);
    expect(aaravInitial?.status).toBe('UNPAID');

    const upiUri = buildUpiPayUri({
      vpa: initialSession.payee.upiVpa ?? '',
      payeeName: initialSession.payee.payeeName,
      amountPaise: aaravInitial?.netDuePaise ?? 0,
      sessionDate: initialSession.sessionDate,
      playerName: aaravInitial?.playerName ?? '',
    });
    expect(upiUri).toBe(
      'upi://pay?pa=nikhil%40okaxis&pn=Nikhil%20Sharma&am=300.00&cu=INR&tn=Turf%2006-Dec%20-%20Aarav',
    );
    expect(upiUri).not.toContain('+');

    // 2. First claim transitions share to PENDING_VERIFICATION (created: true, merged: false)
    const firstInput = CreatePublicClaimInputSchema.parse({
      shareId: PLAYER_SHARE_ID,
      amountPaise: 30_000,
      mode: 'UPI',
      note: 'Paid via GPay',
      idempotencyKey: KEY_FIRST,
    });
    const firstOutcome = await service.submitPublicClaim(validatedSlug, firstInput);
    expect(firstOutcome.created).toBe(true);
    expect(PublicClaimResultDtoSchema.parse(firstOutcome.result)).toMatchObject({
      claimId: CLAIM_ID,
      shareId: PLAYER_SHARE_ID,
      amountPaise: 30_000,
      mode: 'UPI',
      note: 'Paid via GPay',
      verificationStatus: 'PENDING',
      shareStatus: 'PENDING_VERIFICATION',
      merged: false,
    });

    const afterFirstClaim = await service.getPublicSessionBySlug(validatedSlug);
    expect(afterFirstClaim.recovery.confirmedPaise).toBe(60_000);
    expect(afterFirstClaim.recovery.pendingPaise).toBe(30_000);
    expect(afterFirstClaim.recovery.pendingCount).toBe(1);

    // 3. Exact idempotencyKey retry returns the existing claim idempotently
    const replayOutcome = await service.submitPublicClaim(validatedSlug, firstInput);
    expect(replayOutcome.created).toBe(false);
    expect(replayOutcome.result.merged).toBe(false);
    expect(replayOutcome.result.claimId).toBe(CLAIM_ID);

    // 4. Second claim with a new key replace-merges amount, mode, and note (merged: true)
    clockMs += 30_000;
    const secondInput = CreatePublicClaimInputSchema.parse({
      shareId: PLAYER_SHARE_ID,
      amountPaise: 35_000,
      mode: 'CASH',
      note: 'Handed cash at turf',
      idempotencyKey: KEY_SECOND,
    });
    const mergedOutcome = await service.submitPublicClaim(validatedSlug, secondInput);
    expect(mergedOutcome.created).toBe(false);
    expect(mergedOutcome.result).toMatchObject({
      claimId: CLAIM_ID,
      amountPaise: 35_000,
      mode: 'CASH',
      note: 'Handed cash at turf',
      merged: true,
    });

    // Recovery pendingPaise stays capped at Aarav's 30_000 netDuePaise even with 35_000 claim
    const afterMerge = await service.getPublicSessionBySlug(validatedSlug);
    expect(afterMerge.recovery.pendingPaise).toBe(30_000);

    // 5. Claim on a SETTLED or organizer self-share fails with 422
    await expect(
      service.submitPublicClaim(
        validatedSlug,
        CreatePublicClaimInputSchema.parse({
          shareId: SETTLED_SHARE_ID,
          amountPaise: 30_000,
          mode: 'UPI',
          idempotencyKey: KEY_SETTLED,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'UNPROCESSABLE_ENTITY' });

    await expect(
      service.submitPublicClaim(
        validatedSlug,
        CreatePublicClaimInputSchema.parse({
          shareId: ORGANIZER_SHARE_ID,
          amountPaise: 30_000,
          mode: 'UPI',
          idempotencyKey: KEY_SETTLED,
        }),
      ),
    ).rejects.toMatchObject({ statusCode: 422, code: 'UNPROCESSABLE_ENTITY' });

    // 6. Draft / unknown slug fails with 404
    await expect(service.getPublicSessionBySlug('unknownSlug1')).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });

    // 7. 11th request within 60 s from the same IP is rejected by the rate limiter (429)
    const limiter = new SlidingWindowRateLimiter({
      limit: PUBLIC_CLAIM_RATE_LIMIT,
      windowMs: PUBLIC_CLAIM_WINDOW_MS,
      now: () => clockMs,
    });
    for (let i = 0; i < PUBLIC_CLAIM_RATE_LIMIT; i += 1) {
      expect(limiter.check('203.0.113.42').allowed).toBe(true);
    }
    const blocked = limiter.check('203.0.113.42');
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBe(60);
  });
});
