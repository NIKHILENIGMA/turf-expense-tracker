import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  ApprovePaymentResultDtoSchema,
  type PaymentAllocationDto,
  RecordPaymentResultDtoSchema,
  RejectPaymentResultDtoSchema,
  VerificationQueueDtoSchema,
} from '@/contracts/payments';
import {
  type LockedOwnedPlayerRecord,
  type OwnedGroupRecord,
  type OwnedPaymentRecord,
  PaymentLedgerService,
  type PaymentLedgerStore,
  type PaymentLedgerTxStore,
  type QueueClaimRowRecord,
  type ShareWithSessionRecord,
} from '@/server/services/payment-ledger.service';

const USER_ID = 'org-user-1';
const OTHER_USER_ID = 'org-user-2';
const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const SESSION_ID = '22222222-2222-4222-8222-222222222222';
const PLAYER_ID = '33333333-3333-4333-8333-333333333333';
const ORGANIZER_PLAYER_ID = '44444444-4444-4444-8444-444444444444';
const SHARE_ID = '55555555-5555-4555-8555-555555555555';
const PAYMENT_ID = '66666666-6666-4666-8666-666666666666';
const ALLOC_ID_1 = '77777777-7777-4777-8777-777777777777';
const ALLOC_ID_2 = '88888888-8888-4888-8888-888888888888';
const IDEMPOTENCY_KEY = '99999999-9999-4999-8999-999999999999';

const FIXED_NOW = new Date('2026-12-06T09:35:00.000Z');
const CLAIMED_AT = new Date('2026-12-06T09:20:00.000Z');

type LedgerFixture = {
  ownerUserId?: string;
  group?: OwnedGroupRecord | null;
  queueRows?: QueueClaimRowRecord[];
  payments?: Map<string, OwnedPaymentRecord>;
  players?: Map<string, LockedOwnedPlayerRecord>;
  shares?: Map<string, ShareWithSessionRecord>;
  allocations?: Map<string, PaymentAllocationDto[]>;
  allSessionSharesSettled?: boolean;
  settledSessionIds?: string[];
};

function createStubStore(fixture: LedgerFixture): PaymentLedgerStore {
  const ownerUserId = fixture.ownerUserId ?? USER_ID;
  const group =
    fixture.group === undefined ? { id: GROUP_ID, name: 'Indiranagar FC' } : fixture.group;
  const queueRows = fixture.queueRows ?? [];
  const paymentsMap = fixture.payments ?? new Map<string, OwnedPaymentRecord>();
  const playersMap = fixture.players ?? new Map<string, LockedOwnedPlayerRecord>();
  const sharesMap = fixture.shares ?? new Map<string, ShareWithSessionRecord>();
  const allocationsMap = fixture.allocations ?? new Map<string, PaymentAllocationDto[]>();
  const settledSessionIds = fixture.settledSessionIds ?? [];
  let allocSeq = 0;

  const txStore: PaymentLedgerTxStore = {
    async findOwnedPaymentById(userId, paymentId) {
      if (userId !== ownerUserId) return null;
      return paymentsMap.get(paymentId) ?? null;
    },
    async findPaymentByIdempotencyKey(key) {
      for (const p of paymentsMap.values()) {
        if (p.idempotencyKey === key) return p;
      }
      return null;
    },
    async lockPlayerForUpdate() {
      // No-op in unit stub
    },
    async lockOwnedPlayerForUpdate(userId, playerId) {
      if (userId !== ownerUserId) return null;
      return playersMap.get(playerId) ?? null;
    },
    async findShareWithSessionById(shareId) {
      return sharesMap.get(shareId) ?? null;
    },
    async findPlayerShareInGroup(playerId, groupId, shareId) {
      if (!group || group.id !== groupId) return null;
      const share = sharesMap.get(shareId);
      if (!share || share.playerId !== playerId) return null;
      return share;
    },
    async findOldestOpenShareForPlayer(playerId) {
      for (const share of sharesMap.values()) {
        if (
          share.playerId === playerId &&
          share.sessionStatus === 'PUBLISHED' &&
          !share.isOrganizer &&
          share.status !== 'SETTLED'
        ) {
          return share;
        }
      }
      return null;
    },
    async hasPendingClaimForShare(shareId, excludePaymentId) {
      for (const p of paymentsMap.values()) {
        if (
          p.claimShareId === shareId &&
          p.verificationStatus === 'PENDING' &&
          p.id !== excludePaymentId
        ) {
          return true;
        }
      }
      return false;
    },
    async listAllocationsForPayment(paymentId) {
      return allocationsMap.get(paymentId) ?? [];
    },
    async updatePaymentApproved(paymentId, values) {
      const existing = paymentsMap.get(paymentId);
      if (existing) {
        existing.amountPaise = values.amountPaise;
        existing.verificationStatus = 'APPROVED';
        existing.approvedAt = values.approvedAt;
      }
    },
    async updatePaymentRejected(paymentId, values) {
      const existing = paymentsMap.get(paymentId);
      if (existing) {
        existing.verificationStatus = 'REJECTED';
        existing.rejectedReason = values.rejectedReason;
      }
    },
    async insertOrganizerPayment(values) {
      const created: OwnedPaymentRecord = {
        id: PAYMENT_ID,
        groupId: values.groupId,
        payerPlayerId: values.payerPlayerId,
        claimShareId: null,
        amountPaise: values.amountPaise,
        mode: values.mode,
        source: 'ORGANIZER',
        verificationStatus: 'APPROVED',
        receivedAt: values.receivedAt,
        approvedAt: values.approvedAt,
        rejectedReason: null,
        note: values.note,
        idempotencyKey: values.idempotencyKey,
      };
      paymentsMap.set(created.id, created);
      return created;
    },
    async insertAllocations(rows) {
      const created: PaymentAllocationDto[] = rows.map((row) => {
        allocSeq += 1;
        return {
          id: allocSeq === 1 ? ALLOC_ID_1 : ALLOC_ID_2,
          sessionShareId: row.sessionShareId,
          beneficiaryPlayerId: row.beneficiaryPlayerId,
          allocatedPaise: row.allocatedPaise,
          kind: row.kind,
        };
      });
      const paymentId = rows[0]?.paymentId;
      if (paymentId) {
        allocationsMap.set(paymentId, created);
      }
      return created;
    },
    async updateShareAfterPayment(shareId, values) {
      const share = sharesMap.get(shareId);
      if (share) {
        share.paidPaise = values.paidPaise;
        share.status = values.status;
      }
    },
    async updateShareStatus(shareId, status) {
      const share = sharesMap.get(shareId);
      if (share) {
        share.status = status;
      }
    },
    async areAllSessionSharesSettled(sessionId) {
      if (fixture.allSessionSharesSettled !== undefined) {
        return fixture.allSessionSharesSettled;
      }
      for (const share of sharesMap.values()) {
        if (share.sessionId === sessionId && share.status !== 'SETTLED') {
          return false;
        }
      }
      return true;
    },
    async markSessionSettled(sessionId) {
      settledSessionIds.push(sessionId);
      for (const share of sharesMap.values()) {
        if (share.sessionId === sessionId) {
          share.sessionStatus = 'SETTLED';
        }
      }
    },
  };

  return {
    async findOwnedGroup(userId, groupId) {
      if (userId !== ownerUserId || !group || group.id !== groupId) return null;
      return group;
    },
    async listPendingGroupClaims() {
      return queueRows;
    },
    async runTransaction(fn) {
      return fn(txStore);
    },
  };
}

function createService(fixture: LedgerFixture): PaymentLedgerService {
  const unusedDb = () => {
    throw new Error('DB not used in unit test');
  };
  return new PaymentLedgerService(unusedDb, () => FIXED_NOW, createStubStore(fixture));
}

describe('PaymentLedgerService.getGroupQueue', () => {
  it('returns pending claims with computed expectedNetDuePaise and totals, and rejects cross-tenant access with 404', async () => {
    const service = createService({
      queueRows: [
        {
          paymentId: PAYMENT_ID,
          sessionId: SESSION_ID,
          sessionTitle: 'Sunday Morning Turf',
          sessionDate: '2026-12-06',
          shareId: SHARE_ID,
          payerPlayerId: PLAYER_ID,
          playerName: 'Aarav',
          mode: 'UPI',
          claimedAmountPaise: 25_000,
          sharePaise: 21_800,
          paidPaise: 1_800,
          creditAppliedPaise: 0,
          isOrganizer: false,
          note: 'Paid extra',
          claimedAt: CLAIMED_AT,
          createdAt: CLAIMED_AT,
        },
      ],
    });

    const queue = VerificationQueueDtoSchema.parse(await service.getGroupQueue(USER_ID, GROUP_ID));
    expect(queue.pendingCount).toBe(1);
    expect(queue.totalClaimedPaise).toBe(25_000);
    expect(queue.items[0]?.expectedNetDuePaise).toBe(20_000);

    await expect(service.getGroupQueue(OTHER_USER_ID, GROUP_ID)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      statusCode: 404,
    });
  });
});

describe('PaymentLedgerService.approvePayment', () => {
  it('approves an edited overpayment claim, settles the share & session, records CREDIT surplus, and replays idempotently', async () => {
    const settledSessionIds: string[] = [];
    const service = createService({
      payments: new Map([
        [
          PAYMENT_ID,
          {
            id: PAYMENT_ID,
            groupId: GROUP_ID,
            payerPlayerId: PLAYER_ID,
            claimShareId: SHARE_ID,
            amountPaise: 21_800,
            mode: 'UPI',
            source: 'CLAIM',
            verificationStatus: 'PENDING',
            receivedAt: CLAIMED_AT,
            approvedAt: null,
            rejectedReason: null,
            note: 'Paid via GPay',
            idempotencyKey: IDEMPOTENCY_KEY,
          },
        ],
      ]),
      shares: new Map([
        [
          SHARE_ID,
          {
            id: SHARE_ID,
            sessionId: SESSION_ID,
            sessionStatus: 'PUBLISHED',
            playerId: PLAYER_ID,
            sharePaise: 21_800,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'PENDING_VERIFICATION',
            isOrganizer: false,
          },
        ],
      ]),
      settledSessionIds,
    });

    const approved = ApprovePaymentResultDtoSchema.parse(
      await service.approvePayment(USER_ID, PAYMENT_ID, { amountPaise: 25_000 }),
    );
    expect(approved.alreadyProcessed).toBe(false);
    expect(approved.amountPaise).toBe(25_000);
    expect(approved.allocatedSharePaise).toBe(21_800);
    expect(approved.surplusPaise).toBe(3_200);
    expect(approved.shareStatus).toBe('SETTLED');
    expect(approved.sessionStatus).toBe('SETTLED');
    expect(approved.allocations).toHaveLength(2);
    expect(settledSessionIds).toEqual([SESSION_ID]);

    // Idempotent retry returns existing approved state without double-allocating
    const replay = await service.approvePayment(USER_ID, PAYMENT_ID);
    expect(replay.alreadyProcessed).toBe(true);
    expect(replay.allocatedSharePaise).toBe(21_800);
    expect(replay.surplusPaise).toBe(3_200);
  });

  it('approves an edited partial amount leaving the share PARTIAL and rejects approving REJECTED payments with 422', async () => {
    const service = createService({
      payments: new Map([
        [
          PAYMENT_ID,
          {
            id: PAYMENT_ID,
            groupId: GROUP_ID,
            payerPlayerId: PLAYER_ID,
            claimShareId: SHARE_ID,
            amountPaise: 21_800,
            mode: 'UPI',
            source: 'CLAIM',
            verificationStatus: 'PENDING',
            receivedAt: CLAIMED_AT,
            approvedAt: null,
            rejectedReason: null,
            note: null,
            idempotencyKey: null,
          },
        ],
      ]),
      shares: new Map([
        [
          SHARE_ID,
          {
            id: SHARE_ID,
            sessionId: SESSION_ID,
            sessionStatus: 'PUBLISHED',
            playerId: PLAYER_ID,
            sharePaise: 21_800,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'PENDING_VERIFICATION',
            isOrganizer: false,
          },
        ],
      ]),
    });

    const partial = await service.approvePayment(USER_ID, PAYMENT_ID, { amountPaise: 10_000 });
    expect(partial.shareStatus).toBe('PARTIAL');
    expect(partial.sessionStatus).toBe('PUBLISHED');

    const rejectedService = createService({
      payments: new Map([
        [
          PAYMENT_ID,
          {
            id: PAYMENT_ID,
            groupId: GROUP_ID,
            payerPlayerId: PLAYER_ID,
            claimShareId: SHARE_ID,
            amountPaise: 21_800,
            mode: 'UPI',
            source: 'CLAIM',
            verificationStatus: 'REJECTED',
            receivedAt: CLAIMED_AT,
            approvedAt: null,
            rejectedReason: 'Not received',
            note: null,
            idempotencyKey: null,
          },
        ],
      ]),
    });

    await expect(rejectedService.approvePayment(USER_ID, PAYMENT_ID)).rejects.toMatchObject({
      code: 'UNPROCESSABLE_ENTITY',
      statusCode: 422,
    });
  });
});

describe('PaymentLedgerService.rejectPayment', () => {
  it('reverts a share to PARTIAL if partially paid (or UNPAID otherwise) and replays idempotently', async () => {
    const service = createService({
      payments: new Map([
        [
          PAYMENT_ID,
          {
            id: PAYMENT_ID,
            groupId: GROUP_ID,
            payerPlayerId: PLAYER_ID,
            claimShareId: SHARE_ID,
            amountPaise: 11_800,
            mode: 'UPI',
            source: 'CLAIM',
            verificationStatus: 'PENDING',
            receivedAt: CLAIMED_AT,
            approvedAt: null,
            rejectedReason: null,
            note: null,
            idempotencyKey: null,
          },
        ],
      ]),
      shares: new Map([
        [
          SHARE_ID,
          {
            id: SHARE_ID,
            sessionId: SESSION_ID,
            sessionStatus: 'PUBLISHED',
            playerId: PLAYER_ID,
            sharePaise: 21_800,
            creditAppliedPaise: 0,
            paidPaise: 10_000,
            status: 'PENDING_VERIFICATION',
            isOrganizer: false,
          },
        ],
      ]),
    });

    const rejected = RejectPaymentResultDtoSchema.parse(
      await service.rejectPayment(USER_ID, PAYMENT_ID, { reason: 'Not received in GPay' }),
    );
    expect(rejected.alreadyProcessed).toBe(false);
    expect(rejected.shareStatus).toBe('PARTIAL');
    expect(rejected.rejectedReason).toBe('Not received in GPay');

    const replay = await service.rejectPayment(USER_ID, PAYMENT_ID, { reason: 'Ignored' });
    expect(replay.alreadyProcessed).toBe(true);
    expect(replay.rejectedReason).toBe('Not received in GPay');
  });
});

describe('PaymentLedgerService.recordDirectPayment', () => {
  it('records direct CASH payment with custom receivedAt, settles session, replays idempotently, and guards conflicts/organizer', async () => {
    const customReceivedAt = '2026-12-08T14:00:00.000Z';
    const service = createService({
      players: new Map([
        [PLAYER_ID, { id: PLAYER_ID, groupId: GROUP_ID, isOrganizer: false }],
        [ORGANIZER_PLAYER_ID, { id: ORGANIZER_PLAYER_ID, groupId: GROUP_ID, isOrganizer: true }],
      ]),
      shares: new Map([
        [
          SHARE_ID,
          {
            id: SHARE_ID,
            sessionId: SESSION_ID,
            sessionStatus: 'PUBLISHED',
            playerId: PLAYER_ID,
            sharePaise: 21_800,
            creditAppliedPaise: 0,
            paidPaise: 0,
            status: 'UNPAID',
            isOrganizer: false,
          },
        ],
      ]),
    });

    const recorded = RecordPaymentResultDtoSchema.parse(
      await service.recordDirectPayment(USER_ID, PLAYER_ID, {
        amountPaise: 21_800,
        mode: 'CASH',
        receivedAt: customReceivedAt,
        sessionShareId: SHARE_ID,
        note: 'Cash at turf',
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    );

    expect(recorded.created).toBe(true);
    expect(recorded.receivedAt).toBe(customReceivedAt);
    expect(recorded.affectedSessionStatus).toBe('SETTLED');

    // Exact idempotencyKey replay returns created: false
    const replay = await service.recordDirectPayment(USER_ID, PLAYER_ID, {
      amountPaise: 21_800,
      mode: 'CASH',
      receivedAt: customReceivedAt,
      sessionShareId: SHARE_ID,
      note: 'Cash at turf',
      idempotencyKey: IDEMPOTENCY_KEY,
    });
    expect(replay.created).toBe(false);

    // Organizer self-player rejected with 422
    await expect(
      service.recordDirectPayment(USER_ID, ORGANIZER_PLAYER_ID, {
        amountPaise: 21_800,
        mode: 'CASH',
        sessionShareId: null,
        note: null,
        idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      }),
    ).rejects.toMatchObject({ code: 'UNPROCESSABLE_ENTITY', statusCode: 422 });

    // Cross-tenant player rejected with 404
    await expect(
      service.recordDirectPayment(OTHER_USER_ID, PLAYER_ID, {
        amountPaise: 21_800,
        mode: 'CASH',
        sessionShareId: null,
        note: null,
        idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', statusCode: 404 });
  });

  it('throws 409 CONFLICT when idempotencyKey was already used for another player or claim', async () => {
    const service = createService({
      players: new Map([[PLAYER_ID, { id: PLAYER_ID, groupId: GROUP_ID, isOrganizer: false }]]),
      payments: new Map([
        [
          PAYMENT_ID,
          {
            id: PAYMENT_ID,
            groupId: GROUP_ID,
            payerPlayerId: ORGANIZER_PLAYER_ID,
            claimShareId: SHARE_ID,
            amountPaise: 20_000,
            mode: 'UPI',
            source: 'CLAIM',
            verificationStatus: 'PENDING',
            receivedAt: CLAIMED_AT,
            approvedAt: null,
            rejectedReason: null,
            note: null,
            idempotencyKey: IDEMPOTENCY_KEY,
          },
        ],
      ]),
    });

    await expect(
      service.recordDirectPayment(USER_ID, PLAYER_ID, {
        amountPaise: 20_000,
        mode: 'CASH',
        sessionShareId: null,
        note: null,
        idempotencyKey: IDEMPOTENCY_KEY,
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT', statusCode: 409 });
  });
});
