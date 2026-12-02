import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { PublicClaimResultDtoSchema, PublicSessionDtoSchema } from '@/contracts/public-session';
import { DomainError } from '@/server/errors';
import {
  type ClaimPaymentRecord,
  type LockedShareRecord,
  type PendingClaimRecord,
  type PublicExpenseItemRecord,
  type PublicSessionClaimTxStore,
  type PublicSessionHeaderRecord,
  PublicSessionService,
  type PublicSessionStore,
  type PublicShareRecord,
} from '@/server/services/public-session.service';

const SLUG = 'aB3k9Lm2Qp';
const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const GROUP_ID = '22222222-2222-4222-8222-222222222222';
const ITEM_ID = '33333333-3333-4333-8333-333333333333';
const ORGANIZER_SHARE_ID = '44444444-4444-4444-8444-444444444444';
const AARAV_SHARE_ID = '55555555-5555-4555-8555-555555555555';
const ZARA_SHARE_ID = '66666666-6666-4666-8666-666666666666';
const AARAV_PLAYER_ID = '77777777-7777-4777-8777-777777777777';
const CLAIM_ID_1 = '88888888-8888-4888-8888-888888888888';
const IDEMPOTENCY_KEY_1 = '99999999-9999-4999-8999-999999999999';
const IDEMPOTENCY_KEY_2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const FIXED_NOW = new Date('2026-12-06T09:20:00.000Z');
const PUBLISHED_AT = new Date('2026-12-06T09:15:00.000Z');

type StoreFixture = {
  header?: PublicSessionHeaderRecord | null;
  items?: PublicExpenseItemRecord[];
  shares?: PublicShareRecord[];
  pendingClaims?: PendingClaimRecord[];
  paymentsByKey?: Map<string, ClaimPaymentRecord>;
  lockedShares?: Map<string, LockedShareRecord>;
  pendingClaimByShare?: Map<string, PendingClaimRecord>;
  insertedClaims?: Array<{
    groupId: string;
    payerPlayerId: string;
    claimShareId: string;
    amountPaise: number;
    mode: 'UPI' | 'CASH';
    note: string | null;
    idempotencyKey: string;
  }>;
  updatedClaims?: Array<{
    claimId: string;
    amountPaise: number;
    mode: 'UPI' | 'CASH';
    note: string | null;
    idempotencyKey: string;
  }>;
  markedPendingShareIds?: string[];
};

function createStubStore(fixture: StoreFixture): PublicSessionStore {
  const header = fixture.header === undefined ? null : fixture.header;
  const items = fixture.items ?? [];
  const shares = fixture.shares ?? [];
  const pendingClaims = fixture.pendingClaims ?? [];
  const paymentsByKey = fixture.paymentsByKey ?? new Map<string, ClaimPaymentRecord>();
  const lockedShares = fixture.lockedShares ?? new Map<string, LockedShareRecord>();
  const pendingClaimByShare = fixture.pendingClaimByShare ?? new Map<string, PendingClaimRecord>();
  const insertedClaims = fixture.insertedClaims ?? [];
  const updatedClaims = fixture.updatedClaims ?? [];
  const markedPendingShareIds = fixture.markedPendingShareIds ?? [];

  const txStore: PublicSessionClaimTxStore = {
    async findPublishedSessionBySlug(slug) {
      if (!header || header.slug !== slug) {
        return null;
      }
      return { id: header.id, groupId: header.groupId };
    },
    async findPaymentByIdempotencyKey(idempotencyKey) {
      return paymentsByKey.get(idempotencyKey) ?? null;
    },
    async lockSessionShareForUpdate(sessionId, shareId) {
      if (!header || header.id !== sessionId) {
        return null;
      }
      return lockedShares.get(shareId) ?? null;
    },
    async findPendingClaimForShare(shareId) {
      return pendingClaimByShare.get(shareId) ?? null;
    },
    async updatePendingClaim(claimId, values) {
      updatedClaims.push({
        claimId,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        idempotencyKey: values.idempotencyKey,
      });
      const existing = [...pendingClaimByShare.values()].find((c) => c.id === claimId);
      const next: PendingClaimRecord = {
        id: claimId,
        claimShareId: existing?.claimShareId ?? AARAV_SHARE_ID,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        claimedAt: values.claimedAt,
        createdAt: existing?.createdAt ?? values.claimedAt,
      };
      pendingClaimByShare.set(next.claimShareId, next);
      return next;
    },
    async insertPendingClaim(values) {
      insertedClaims.push({
        groupId: values.groupId,
        payerPlayerId: values.payerPlayerId,
        claimShareId: values.claimShareId,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        idempotencyKey: values.idempotencyKey,
      });
      const created: PendingClaimRecord = {
        id: CLAIM_ID_1,
        claimShareId: values.claimShareId,
        amountPaise: values.amountPaise,
        mode: values.mode,
        note: values.note,
        claimedAt: values.claimedAt,
        createdAt: values.claimedAt,
      };
      pendingClaimByShare.set(values.claimShareId, created);
      return created;
    },
    async markSharePendingVerification(shareId) {
      markedPendingShareIds.push(shareId);
    },
  };

  return {
    async findPublishedSessionHeaderBySlug(slug) {
      if (!header || header.slug !== slug) {
        return null;
      }
      return header;
    },
    async listExpenseItems() {
      return items;
    },
    async listRedactedShares() {
      return shares;
    },
    async listPendingClaimsForShares(shareIds) {
      const idSet = new Set(shareIds);
      return pendingClaims.filter((claim) => idSet.has(claim.claimShareId));
    },
    async runClaimTransaction(fn) {
      return fn(txStore);
    },
  };
}

function makeDefaultHeader(): PublicSessionHeaderRecord {
  return {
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
    totalPaise: 60_000,
    publishedAt: PUBLISHED_AT,
    settledAt: null,
    upiVpa: 'nikhil@okaxis',
    upiPayeeName: 'Nikhil Sharma',
    organizerName: 'Nikhil',
  };
}

function createService(fixture: StoreFixture): PublicSessionService {
  const unusedDb = () => {
    throw new Error('DB should not be called when stub store is injected');
  };
  return new PublicSessionService(unusedDb, () => FIXED_NOW, createStubStore(fixture));
}

describe('PublicSessionService.getPublicSessionBySlug', () => {
  it('throws 404 NOT_FOUND when session slug is missing or still a draft', async () => {
    const service = createService({ header: null });

    await expect(service.getPublicSessionBySlug(SLUG)).rejects.toMatchObject({
      name: 'DomainError',
      code: 'NOT_FOUND',
      statusCode: 404,
    });
  });

  it('assembles redacted PublicSessionDto sorted alphabetically with derived statuses and recovery summary', async () => {
    const service = createService({
      header: makeDefaultHeader(),
      items: [
        {
          id: ITEM_ID,
          category: 'TURF',
          label: '2 hr turf booking',
          unitCostPaise: 30_000,
          quantity: 2,
        },
      ],
      shares: [
        {
          id: ZARA_SHARE_ID,
          playerName: 'Zara',
          isOrganizer: false,
          isGuest: true,
          tier: 'STUDENT',
          sharePaise: 20_000,
          creditAppliedPaise: 0,
          paidPaise: 0,
        },
        {
          id: ORGANIZER_SHARE_ID,
          playerName: 'Nikhil',
          isOrganizer: true,
          isGuest: false,
          tier: 'FULL',
          sharePaise: 20_000,
          creditAppliedPaise: 0,
          paidPaise: 0,
        },
        {
          id: AARAV_SHARE_ID,
          playerName: 'Aarav',
          isOrganizer: false,
          isGuest: false,
          tier: 'FULL',
          sharePaise: 20_000,
          creditAppliedPaise: 5_000,
          paidPaise: 0,
        },
      ],
      pendingClaims: [
        {
          id: CLAIM_ID_1,
          claimShareId: AARAV_SHARE_ID,
          amountPaise: 25_000, // overpayment claim; recovery pendingPaise should cap at netDue (15_000)
          mode: 'UPI',
          note: 'Paid extra for next week',
          claimedAt: FIXED_NOW,
          createdAt: FIXED_NOW,
        },
      ],
    });

    const dto = await service.getPublicSessionBySlug(SLUG);
    const parsed = PublicSessionDtoSchema.parse(dto);

    // Shares sorted alphabetically by playerName
    expect(parsed.shares.map((s) => s.playerName)).toEqual(['Aarav', 'Nikhil', 'Zara']);

    // PII redaction check: no phone, email, groupId, or playerId keys anywhere
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('phone');
    expect(serialized).not.toContain('email');
    expect(serialized).not.toContain('groupId');
    expect(serialized).not.toContain('playerId');

    // Derived statuses & net due
    expect(parsed.shares[0]).toMatchObject({
      id: AARAV_SHARE_ID,
      netDuePaise: 15_000,
      status: 'PENDING_VERIFICATION',
      pendingClaim: {
        id: CLAIM_ID_1,
        amountPaise: 25_000,
        mode: 'UPI',
        note: 'Paid extra for next week',
        claimedAt: FIXED_NOW.toISOString(),
      },
    });
    expect(parsed.shares[1]).toMatchObject({
      id: ORGANIZER_SHARE_ID,
      netDuePaise: 0,
      status: 'SETTLED',
      pendingClaim: null,
    });
    expect(parsed.shares[2]).toMatchObject({
      id: ZARA_SHARE_ID,
      netDuePaise: 20_000,
      status: 'UNPAID',
      pendingClaim: null,
    });

    // Expense lineTotalPaise computation
    expect(parsed.items[0]?.lineTotalPaise).toBe(60_000);

    // Dual-segment recovery: confirmed = 20_000 (organizer) + 5_000 (Aarav credit) = 25_000;
    // pending = min(15_000 netDue, 25_000 claim) = 15_000; remaining = 35_000
    expect(parsed.recovery).toEqual({
      totalPaise: 60_000,
      confirmedPaise: 25_000,
      pendingPaise: 15_000,
      remainingPaise: 35_000,
      confirmedPercent: 42,
      pendingPercent: 25,
      settledCount: 1,
      pendingCount: 1,
      unpaidCount: 1,
      totalAttendeeCount: 3,
    });
  });

  it('falls back to organizerName when upiPayeeName is blank', async () => {
    const header = { ...makeDefaultHeader(), upiPayeeName: '   ' };
    const service = createService({ header });

    const dto = await service.getPublicSessionBySlug(SLUG);
    expect(dto.payee.payeeName).toBe('Nikhil');
  });
});

describe('PublicSessionService.submitPublicClaim', () => {
  it('creates a brand-new PENDING claim and marks the share PENDING_VERIFICATION', async () => {
    const insertedClaims: NonNullable<StoreFixture['insertedClaims']> = [];
    const markedPendingShareIds: string[] = [];

    const service = createService({
      header: makeDefaultHeader(),
      lockedShares: new Map([
        [
          AARAV_SHARE_ID,
          {
            id: AARAV_SHARE_ID,
            playerId: AARAV_PLAYER_ID,
            sharePaise: 20_000,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'UNPAID',
            isOrganizer: false,
          },
        ],
      ]),
      insertedClaims,
      markedPendingShareIds,
    });

    const outcome = await service.submitPublicClaim(SLUG, {
      shareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'UPI',
      note: 'Paid via GPay',
      idempotencyKey: IDEMPOTENCY_KEY_1,
    });

    expect(outcome.created).toBe(true);
    expect(PublicClaimResultDtoSchema.parse(outcome.result)).toEqual({
      claimId: CLAIM_ID_1,
      shareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'UPI',
      note: 'Paid via GPay',
      verificationStatus: 'PENDING',
      shareStatus: 'PENDING_VERIFICATION',
      claimedAt: FIXED_NOW.toISOString(),
      merged: false,
    });
    expect(insertedClaims).toHaveLength(1);
    expect(insertedClaims[0]).toMatchObject({
      groupId: GROUP_ID,
      payerPlayerId: AARAV_PLAYER_ID,
      claimShareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'UPI',
      note: 'Paid via GPay',
      idempotencyKey: IDEMPOTENCY_KEY_1,
    });
    expect(markedPendingShareIds).toEqual([AARAV_SHARE_ID]);
  });

  it('replace-merges a duplicate PENDING claim on the same share with merged: true and created: false', async () => {
    const updatedClaims: NonNullable<StoreFixture['updatedClaims']> = [];
    const markedPendingShareIds: string[] = [];

    const service = createService({
      header: makeDefaultHeader(),
      lockedShares: new Map([
        [
          AARAV_SHARE_ID,
          {
            id: AARAV_SHARE_ID,
            playerId: AARAV_PLAYER_ID,
            sharePaise: 20_000,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'PENDING_VERIFICATION',
            isOrganizer: false,
          },
        ],
      ]),
      pendingClaimByShare: new Map([
        [
          AARAV_SHARE_ID,
          {
            id: CLAIM_ID_1,
            claimShareId: AARAV_SHARE_ID,
            amountPaise: 15_000,
            mode: 'UPI',
            note: 'First attempt',
            claimedAt: PUBLISHED_AT,
            createdAt: PUBLISHED_AT,
          },
        ],
      ]),
      updatedClaims,
      markedPendingShareIds,
    });

    const outcome = await service.submitPublicClaim(SLUG, {
      shareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'CASH',
      note: 'Gave cash instead',
      idempotencyKey: IDEMPOTENCY_KEY_2,
    });

    expect(outcome.created).toBe(false);
    expect(outcome.result).toEqual({
      claimId: CLAIM_ID_1,
      shareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'CASH',
      note: 'Gave cash instead',
      verificationStatus: 'PENDING',
      shareStatus: 'PENDING_VERIFICATION',
      claimedAt: FIXED_NOW.toISOString(),
      merged: true,
    });
    expect(updatedClaims).toEqual([
      {
        claimId: CLAIM_ID_1,
        amountPaise: 20_000,
        mode: 'CASH',
        note: 'Gave cash instead',
        idempotencyKey: IDEMPOTENCY_KEY_2,
      },
    ]);
    expect(markedPendingShareIds).toEqual([AARAV_SHARE_ID]);
  });

  it('returns existing PENDING claim idempotently on exact idempotencyKey replay for the same share', async () => {
    const service = createService({
      header: makeDefaultHeader(),
      paymentsByKey: new Map([
        [
          IDEMPOTENCY_KEY_1,
          {
            id: CLAIM_ID_1,
            claimShareId: AARAV_SHARE_ID,
            amountPaise: 20_000,
            mode: 'UPI',
            note: 'Paid via PhonePe',
            verificationStatus: 'PENDING',
            claimedAt: PUBLISHED_AT,
            createdAt: PUBLISHED_AT,
          },
        ],
      ]),
    });

    const outcome = await service.submitPublicClaim(SLUG, {
      shareId: AARAV_SHARE_ID,
      amountPaise: 20_000,
      mode: 'UPI',
      note: 'Paid via PhonePe',
      idempotencyKey: IDEMPOTENCY_KEY_1,
    });

    expect(outcome).toEqual({
      created: false,
      result: {
        claimId: CLAIM_ID_1,
        shareId: AARAV_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: 'Paid via PhonePe',
        verificationStatus: 'PENDING',
        shareStatus: 'PENDING_VERIFICATION',
        claimedAt: PUBLISHED_AT.toISOString(),
        merged: false,
      },
    });
  });

  it('throws 409 CONFLICT when idempotencyKey was already used for a different share', async () => {
    const service = createService({
      header: makeDefaultHeader(),
      paymentsByKey: new Map([
        [
          IDEMPOTENCY_KEY_1,
          {
            id: CLAIM_ID_1,
            claimShareId: ZARA_SHARE_ID,
            amountPaise: 20_000,
            mode: 'UPI',
            note: null,
            verificationStatus: 'PENDING',
            claimedAt: PUBLISHED_AT,
            createdAt: PUBLISHED_AT,
          },
        ],
      ]),
    });

    await expect(
      service.submitPublicClaim(SLUG, {
        shareId: AARAV_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_1,
      }),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof DomainError && err.statusCode === 409 && err.code === 'CONFLICT',
    );
  });

  it('throws 409 CONFLICT when idempotencyKey matches an already-processed (non-PENDING) payment', async () => {
    const service = createService({
      header: makeDefaultHeader(),
      paymentsByKey: new Map([
        [
          IDEMPOTENCY_KEY_1,
          {
            id: CLAIM_ID_1,
            claimShareId: AARAV_SHARE_ID,
            amountPaise: 20_000,
            mode: 'UPI',
            note: null,
            verificationStatus: 'APPROVED',
            claimedAt: PUBLISHED_AT,
            createdAt: PUBLISHED_AT,
          },
        ],
      ]),
    });

    await expect(
      service.submitPublicClaim(SLUG, {
        shareId: AARAV_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_1,
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      statusCode: 409,
    });
  });

  it('throws 422 UNPROCESSABLE_ENTITY when claiming on an already-SETTLED share or organizer self-share', async () => {
    const service = createService({
      header: makeDefaultHeader(),
      lockedShares: new Map([
        [
          ORGANIZER_SHARE_ID,
          {
            id: ORGANIZER_SHARE_ID,
            playerId: AARAV_PLAYER_ID,
            sharePaise: 20_000,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'SETTLED',
            isOrganizer: true,
          },
        ],
        [
          ZARA_SHARE_ID,
          {
            id: ZARA_SHARE_ID,
            playerId: AARAV_PLAYER_ID,
            sharePaise: 20_000,
            creditAppliedPaise: 10_000,
            paidPaise: 10_000,
            status: 'UNPAID', // even if stale status, covered >= sharePaise rejects with 422
            isOrganizer: false,
          },
        ],
      ]),
    });

    await expect(
      service.submitPublicClaim(SLUG, {
        shareId: ORGANIZER_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_1,
      }),
    ).rejects.toMatchObject({
      code: 'UNPROCESSABLE_ENTITY',
      statusCode: 422,
    });

    await expect(
      service.submitPublicClaim(SLUG, {
        shareId: ZARA_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_2,
      }),
    ).rejects.toMatchObject({
      code: 'UNPROCESSABLE_ENTITY',
      statusCode: 422,
    });
  });

  it('throws 404 NOT_FOUND when session slug is missing or shareId does not belong to the session', async () => {
    const missingSessionService = createService({ header: null });
    await expect(
      missingSessionService.submitPublicClaim(SLUG, {
        shareId: AARAV_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_1,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      statusCode: 404,
    });

    const missingShareService = createService({
      header: makeDefaultHeader(),
      lockedShares: new Map(),
    });
    await expect(
      missingShareService.submitPublicClaim(SLUG, {
        shareId: AARAV_SHARE_ID,
        amountPaise: 20_000,
        mode: 'UPI',
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY_1,
      }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      statusCode: 404,
    });
  });
});
