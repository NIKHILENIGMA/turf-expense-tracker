import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { PlayerLedgerDtoSchema } from '@/contracts/ledger';
import {
  ApprovePaymentResultDtoSchema,
  RecordPaymentResultDtoSchema,
  ReversePaymentResultDtoSchema,
} from '@/contracts/payments';
import { computeNetDuePaise } from '@/domain/share-status';
import { DomainError } from '@/server/errors';
import {
  type LockedOwnedPlayerRecord,
  type OwnedGroupRecord,
  type OwnedPaymentRecord,
  PaymentLedgerService,
  type PaymentLedgerStore,
  type PaymentLedgerTxStore,
  type PlayerLedgerRawData,
  type ShareWithSessionRecord,
} from '@/server/services/payment-ledger.service';
import { planPublishShareCreditApplications } from '@/server/services/session-split.service';

const ORG_USER_ID = 'org-user-001';
const GROUP_ID = '11111111-1111-4111-8111-111111111111';
const ORG_PLAYER_ID = '22222222-2222-4222-8222-222222222222';
const PLAYER_ID = '33333333-3333-4333-8333-333333333333';

const SESSION_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_C_ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const SHARE_A_ID = '10000000-0000-4000-8000-000000000001';
const SHARE_B_ID = '10000000-0000-4000-8000-000000000002';
const SHARE_C_ID = '10000000-0000-4000-8000-000000000003';
const SHARE_C_ORG_ID = '10000000-0000-4000-8000-000000000004';

const CLAIM_C_ID = '20000000-0000-4000-8000-000000000001';
const IDEMP_LUMP_SUM = '30000000-0000-4000-8000-000000000001';
const IDEMP_REV_BLOCKED = '30000000-0000-4000-8000-000000000002';
const IDEMP_REV_C = '30000000-0000-4000-8000-000000000003';
const IDEMP_HYBRID = '30000000-0000-4000-8000-000000000004';
const IDEMP_REV_HYBRID = '30000000-0000-4000-8000-000000000005';

type SessionRecord = {
  id: string;
  groupId: string;
  title: string;
  sessionDate: string;
  status: 'DRAFT' | 'PUBLISHED' | 'SETTLED';
};

type ShareRecord = ShareWithSessionRecord & {
  sessionTitle: string;
  sessionDate: string;
  createdAt: Date;
};

type AllocationRecord = {
  id: string;
  paymentId: string;
  sessionShareId: string | null;
  beneficiaryPlayerId: string;
  allocatedPaise: number;
  kind: 'SHARE' | 'CREDIT';
};

type CreditTxRecord = {
  id: string;
  playerId: string;
  deltaPaise: number;
  reason: 'SURPLUS' | 'APPLIED' | 'REVERSAL' | 'RECALC';
  paymentId: string | null;
  sessionShareId: string | null;
  createdAt: Date;
};

function makeUuid(prefix: string, seq: number): string {
  return `${prefix}-0000-4000-8000-${String(seq).padStart(12, '0')}`;
}

function createInMemoryFifoHarness() {
  let seq = 1;

  const group: OwnedGroupRecord = { id: GROUP_ID, name: 'Sunday Turf FC' };

  const playersMap = new Map<
    string,
    { id: string; groupId: string; name: string; isOrganizer: boolean; creditBalancePaise: number }
  >([
    [
      ORG_PLAYER_ID,
      {
        id: ORG_PLAYER_ID,
        groupId: GROUP_ID,
        name: 'Aarav (Organizer)',
        isOrganizer: true,
        creditBalancePaise: 0,
      },
    ],
    [
      PLAYER_ID,
      {
        id: PLAYER_ID,
        groupId: GROUP_ID,
        name: 'Rohan Sharma',
        isOrganizer: false,
        creditBalancePaise: 0,
      },
    ],
  ]);

  const sessionsMap = new Map<string, SessionRecord>([
    [
      SESSION_A_ID,
      {
        id: SESSION_A_ID,
        groupId: GROUP_ID,
        title: 'Session A (Dec 1)',
        sessionDate: '2026-12-01',
        status: 'PUBLISHED',
      },
    ],
    [
      SESSION_B_ID,
      {
        id: SESSION_B_ID,
        groupId: GROUP_ID,
        title: 'Session B (Dec 2)',
        sessionDate: '2026-12-02',
        status: 'PUBLISHED',
      },
    ],
  ]);

  const sharesMap = new Map<string, ShareRecord>([
    [
      SHARE_A_ID,
      {
        id: SHARE_A_ID,
        sessionId: SESSION_A_ID,
        sessionTitle: 'Session A (Dec 1)',
        sessionStatus: 'PUBLISHED',
        sessionDate: '2026-12-01',
        createdAt: new Date('2026-12-01T18:00:00.000Z'),
        playerId: PLAYER_ID,
        sharePaise: 20_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'UNPAID',
        isOrganizer: false,
      },
    ],
    [
      SHARE_B_ID,
      {
        id: SHARE_B_ID,
        sessionId: SESSION_B_ID,
        sessionTitle: 'Session B (Dec 2)',
        sessionStatus: 'PUBLISHED',
        sessionDate: '2026-12-02',
        createdAt: new Date('2026-12-02T18:00:00.000Z'),
        playerId: PLAYER_ID,
        sharePaise: 20_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'UNPAID',
        isOrganizer: false,
      },
    ],
  ]);

  const paymentsMap = new Map<string, OwnedPaymentRecord>();
  const allocationsList: AllocationRecord[] = [];
  const creditTxList: CreditTxRecord[] = [];

  function syncShareSessionStatus(sessionId: string) {
    const session = sessionsMap.get(sessionId);
    if (!session) return;
    for (const share of sharesMap.values()) {
      if (share.sessionId === sessionId) {
        share.sessionStatus = session.status;
      }
    }
  }

  /**
   * Mirrors `SessionSplitService.publishSession()` credit auto-application
   * using the real `planPublishShareCreditApplications()` domain planner.
   */
  function publishSessionWithAutoCredit(input: {
    sessionId: string;
    title: string;
    sessionDate: string;
    shares: Array<{ shareId: string; playerId: string; sharePaise: number }>;
  }) {
    const shareByPlayer = new Map(
      input.shares.map((item) => {
        const player = playersMap.get(item.playerId);
        if (!player) throw new Error(`Missing player ${item.playerId}`);
        return [
          item.playerId,
          {
            id: item.shareId,
            isOrganizer: player.isOrganizer,
            creditBalancePaise: player.creditBalancePaise,
          },
        ] as const;
      }),
    );

    const plan = planPublishShareCreditApplications(
      input.shares.map((item) => ({
        playerId: item.playerId,
        weightBp: 10_000,
        sharePaise: item.sharePaise,
      })),
      shareByPlayer,
    );

    const sessionStatus = plan.allSharesSettled ? 'SETTLED' : 'PUBLISHED';
    sessionsMap.set(input.sessionId, {
      id: input.sessionId,
      groupId: GROUP_ID,
      title: input.title,
      sessionDate: input.sessionDate,
      status: sessionStatus,
    });

    for (const item of plan.items) {
      const player = playersMap.get(item.playerId);
      if (!player) throw new Error(`Missing player ${item.playerId}`);

      sharesMap.set(item.shareId, {
        id: item.shareId,
        sessionId: input.sessionId,
        sessionTitle: input.title,
        sessionStatus,
        sessionDate: input.sessionDate,
        createdAt: new Date(`${input.sessionDate}T18:00:00.000Z`),
        playerId: item.playerId,
        sharePaise: item.sharePaise,
        creditAppliedPaise: item.creditAppliedPaise,
        paidPaise: 0,
        status: item.nextStatus,
        isOrganizer: player.isOrganizer,
      });

      if (item.creditAppliedPaise > 0) {
        player.creditBalancePaise = item.remainingCreditPaise;
        creditTxList.push({
          id: makeUuid('40000000', seq++),
          playerId: item.playerId,
          deltaPaise: -item.creditAppliedPaise,
          reason: 'APPLIED',
          paymentId: null,
          sessionShareId: item.shareId,
          createdAt: new Date(`${input.sessionDate}T18:00:01.000Z`),
        });
      }
    }

    return plan;
  }

  function addPendingClaim(input: {
    paymentId: string;
    playerId: string;
    shareId: string;
    amountPaise: number;
  }) {
    const share = sharesMap.get(input.shareId);
    if (!share) throw new Error(`Missing share ${input.shareId}`);
    share.status = 'PENDING_VERIFICATION';
    paymentsMap.set(input.paymentId, {
      id: input.paymentId,
      groupId: GROUP_ID,
      payerPlayerId: input.playerId,
      claimShareId: input.shareId,
      amountPaise: input.amountPaise,
      mode: 'UPI',
      source: 'CLAIM',
      verificationStatus: 'PENDING',
      receivedAt: new Date('2026-12-03T19:00:00.000Z'),
      approvedAt: null,
      rejectedReason: null,
      reversesPaymentId: null,
      note: 'Paid via GPay',
      idempotencyKey: makeUuid('50000000', seq++),
    });
  }

  const txStore: PaymentLedgerTxStore = {
    async findOwnedPaymentById(userId, paymentId) {
      if (userId !== ORG_USER_ID) return null;
      return paymentsMap.get(paymentId) ?? null;
    },
    async findPaymentByIdempotencyKey(idempotencyKey) {
      for (const payment of paymentsMap.values()) {
        if (payment.idempotencyKey === idempotencyKey) return payment;
      }
      return null;
    },
    async lockPlayerForUpdate() {},
    async lockOwnedPlayerForUpdate(userId, playerId): Promise<LockedOwnedPlayerRecord | null> {
      if (userId !== ORG_USER_ID) return null;
      const player = playersMap.get(playerId);
      if (!player) return null;
      return {
        id: player.id,
        groupId: player.groupId,
        isOrganizer: player.isOrganizer,
        creditBalancePaise: player.creditBalancePaise,
      };
    },
    async getPlayerCreditBalance(playerId) {
      return playersMap.get(playerId)?.creditBalancePaise ?? 0;
    },
    async findShareWithSessionById(shareId) {
      return sharesMap.get(shareId) ?? null;
    },
    async findPlayerShareInGroup(playerId, groupId, shareId) {
      const share = sharesMap.get(shareId);
      if (!share || share.playerId !== playerId) return null;
      const session = sessionsMap.get(share.sessionId);
      if (!session || session.groupId !== groupId) return null;
      return share;
    },
    async findOldestOpenShareForPlayer(playerId, groupId) {
      const open = await txStore.listOpenSharesForPlayerInGroup?.(playerId, groupId);
      return open?.[0] ?? null;
    },
    async listOpenSharesForPlayerInGroup(playerId, groupId) {
      return [...sharesMap.values()]
        .filter((share) => {
          const session = sessionsMap.get(share.sessionId);
          return (
            session?.groupId === groupId &&
            session.status === 'PUBLISHED' &&
            share.playerId === playerId &&
            !share.isOrganizer &&
            share.status !== 'SETTLED'
          );
        })
        .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
    },
    async hasPendingClaimForShare(shareId, excludePaymentId) {
      for (const payment of paymentsMap.values()) {
        if (
          payment.claimShareId === shareId &&
          payment.verificationStatus === 'PENDING' &&
          payment.id !== excludePaymentId
        ) {
          return true;
        }
      }
      return false;
    },
    async listAllocationsForPayment(paymentId) {
      return allocationsList.filter((alloc) => alloc.paymentId === paymentId);
    },
    async updatePaymentApproved(paymentId, values) {
      const payment = paymentsMap.get(paymentId);
      if (!payment) return;
      payment.amountPaise = values.amountPaise;
      payment.approvedAt = values.approvedAt;
      payment.verificationStatus = 'APPROVED';
    },
    async updatePaymentRejected(paymentId, values) {
      const payment = paymentsMap.get(paymentId);
      if (!payment) return;
      payment.verificationStatus = 'REJECTED';
      payment.rejectedReason = values.rejectedReason;
    },
    async updatePaymentReversed(paymentId) {
      const payment = paymentsMap.get(paymentId);
      if (!payment) return;
      payment.verificationStatus = 'REVERSED';
    },
    async findReversalForPayment(reversedPaymentId) {
      for (const payment of paymentsMap.values()) {
        if (payment.reversesPaymentId === reversedPaymentId) return payment;
      }
      return null;
    },
    async insertOrganizerPayment(values) {
      const payment: OwnedPaymentRecord = {
        id: makeUuid('60000000', seq++),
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
        reversesPaymentId: null,
        note: values.note,
        idempotencyKey: values.idempotencyKey,
      };
      paymentsMap.set(payment.id, payment);
      return payment;
    },
    async insertReversalPayment(values) {
      const payment: OwnedPaymentRecord = {
        id: makeUuid('70000000', seq++),
        groupId: values.groupId,
        payerPlayerId: values.payerPlayerId,
        claimShareId: null,
        amountPaise: values.amountPaise,
        mode: values.mode,
        source: 'REVERSAL',
        verificationStatus: 'APPROVED',
        receivedAt: values.receivedAt,
        approvedAt: values.approvedAt,
        rejectedReason: null,
        reversesPaymentId: values.reversesPaymentId,
        note: values.note,
        idempotencyKey: values.idempotencyKey,
      };
      paymentsMap.set(payment.id, payment);
      return payment;
    },
    async insertAllocations(rows) {
      const created = rows.map((row) => ({
        id: makeUuid('80000000', seq++),
        paymentId: row.paymentId,
        sessionShareId: row.sessionShareId,
        beneficiaryPlayerId: row.beneficiaryPlayerId,
        allocatedPaise: row.allocatedPaise,
        kind: row.kind,
      }));
      allocationsList.push(...created);
      return created;
    },
    async insertCreditTransaction(values) {
      creditTxList.push({
        id: makeUuid('90000000', seq++),
        playerId: values.playerId,
        deltaPaise: values.deltaPaise,
        reason: values.reason,
        paymentId: values.paymentId,
        sessionShareId: values.sessionShareId,
        createdAt: new Date(),
      });
    },
    async updatePlayerCreditBalance(playerId, newCreditBalancePaise) {
      const player = playersMap.get(playerId);
      if (player) player.creditBalancePaise = newCreditBalancePaise;
    },
    async updateShareAfterPayment(shareId, values) {
      const share = sharesMap.get(shareId);
      if (!share) return;
      share.paidPaise = values.paidPaise;
      share.status = values.status;
    },
    async updateShareStatus(shareId, status) {
      const share = sharesMap.get(shareId);
      if (share) share.status = status;
    },
    async areAllSessionSharesSettled(sessionId) {
      const sessionSharesList = [...sharesMap.values()].filter((s) => s.sessionId === sessionId);
      return sessionSharesList.length > 0 && sessionSharesList.every((s) => s.status === 'SETTLED');
    },
    async markSessionSettled(sessionId) {
      const session = sessionsMap.get(sessionId);
      if (session) {
        session.status = 'SETTLED';
        syncShareSessionStatus(sessionId);
      }
    },
    async markSessionPublished(sessionId) {
      const session = sessionsMap.get(sessionId);
      if (session) {
        session.status = 'PUBLISHED';
        syncShareSessionStatus(sessionId);
      }
    },
  };

  const store: PaymentLedgerStore = {
    async findOwnedGroup(userId, groupId) {
      if (userId !== ORG_USER_ID || groupId !== GROUP_ID) return null;
      return group;
    },
    async listPendingGroupClaims() {
      return [];
    },
    async loadPlayerLedger(userId, playerId): Promise<PlayerLedgerRawData | null> {
      if (userId !== ORG_USER_ID) return null;
      const player = playersMap.get(playerId);
      if (!player) return null;

      const playerShares = [...sharesMap.values()]
        .filter((s) => s.playerId === playerId)
        .map((s) => ({
          shareId: s.id,
          sessionId: s.sessionId,
          sessionTitle: s.sessionTitle,
          sessionDate: s.sessionDate,
          sessionStatus: s.sessionStatus,
          tier: 'FULL' as const,
          sharePaise: s.sharePaise,
          creditAppliedPaise: s.creditAppliedPaise,
          paidPaise: s.paidPaise,
          status: s.status,
          isOrganizer: s.isOrganizer,
        }));

      const playerPayments = [...paymentsMap.values()]
        .filter((p) => p.payerPlayerId === playerId)
        .map((p) => ({
          id: p.id,
          amountPaise: p.amountPaise,
          mode: p.mode,
          source: p.source,
          verificationStatus: p.verificationStatus,
          receivedAt: p.receivedAt.toISOString(),
          approvedAt: p.approvedAt ? p.approvedAt.toISOString() : null,
          rejectedReason: p.rejectedReason,
          note: p.note,
          reversesPaymentId: p.reversesPaymentId ?? null,
          allocations: allocationsList
            .filter((a) => a.paymentId === p.id)
            .map((a) => {
              const share = a.sessionShareId ? sharesMap.get(a.sessionShareId) : null;
              return {
                id: a.id,
                kind: a.kind,
                allocatedPaise: a.allocatedPaise,
                sessionShareId: a.sessionShareId,
                sessionId: share?.sessionId ?? null,
                sessionTitle: share?.sessionTitle ?? null,
                sessionDate: share?.sessionDate ?? null,
              };
            }),
        }));

      const playerCreditTxs = creditTxList
        .filter((tx) => tx.playerId === playerId)
        .map((tx) => {
          const share = tx.sessionShareId ? sharesMap.get(tx.sessionShareId) : null;
          return {
            id: tx.id,
            deltaPaise: tx.deltaPaise,
            reason: tx.reason,
            paymentId: tx.paymentId,
            sessionShareId: tx.sessionShareId,
            sessionTitle: share?.sessionTitle ?? null,
            createdAt: tx.createdAt.toISOString(),
          };
        });

      return {
        player: {
          id: player.id,
          groupId: player.groupId,
          groupName: group.name,
          name: player.name,
          phone: '9876543210',
          defaultTier: 'FULL',
          isOrganizer: player.isOrganizer,
          creditBalancePaise: player.creditBalancePaise,
        },
        shares: playerShares,
        payments: playerPayments,
        creditTransactions: playerCreditTxs,
      };
    },
    async runTransaction(fn) {
      return fn(txStore);
    },
  };

  const service = new PaymentLedgerService(undefined, undefined, store);

  function assertCreditLedgerInvariant(playerId: string) {
    const player = playersMap.get(playerId);
    if (!player) throw new Error(`Missing player ${playerId}`);
    const ledgerSum = creditTxList
      .filter((tx) => tx.playerId === playerId)
      .reduce((sum, tx) => sum + tx.deltaPaise, 0);
    expect(player.creditBalancePaise).toBeGreaterThanOrEqual(0);
    expect(ledgerSum).toBe(player.creditBalancePaise);
  }

  return {
    service,
    playersMap,
    sessionsMap,
    sharesMap,
    paymentsMap,
    allocationsList,
    creditTxList,
    publishSessionWithAutoCredit,
    addPendingClaim,
    assertCreditLedgerInvariant,
  };
}

describe('FEAT-05 End-to-End Smoke Suite: FIFO, Credit Wallet & Compensating Reversals', () => {
  it('clears multi-session dues FIFO, credits surplus, auto-applies credit on publish, guards spent credit, and reopens settled sessions on reversal', async () => {
    const harness = createInMemoryFifoHarness();

    // 1. Player owes ₹200 on Session A (older) + ₹200 on Session B (newer).
    // 2. Organizer records a ₹500 lump-sum payment (untargeted -> pure FIFO + ₹100 SURPLUS).
    const lumpSumResult = await harness.service.recordDirectPayment(ORG_USER_ID, PLAYER_ID, {
      amountPaise: 50_000,
      mode: 'UPI',
      sessionShareId: null,
      note: 'Lump sum advance',
      idempotencyKey: IDEMP_LUMP_SUM,
    });

    expect(() => RecordPaymentResultDtoSchema.parse(lumpSumResult)).not.toThrow();
    expect(lumpSumResult.allocations).toHaveLength(3);
    expect(lumpSumResult.allocations[0]).toMatchObject({
      kind: 'SHARE',
      sessionShareId: SHARE_A_ID,
      allocatedPaise: 20_000,
    });
    expect(lumpSumResult.allocations[1]).toMatchObject({
      kind: 'SHARE',
      sessionShareId: SHARE_B_ID,
      allocatedPaise: 20_000,
    });
    expect(lumpSumResult.allocations[2]).toMatchObject({
      kind: 'CREDIT',
      sessionShareId: null,
      allocatedPaise: 10_000,
    });
    expect(lumpSumResult.settledSessionIds).toEqual(
      expect.arrayContaining([SESSION_A_ID, SESSION_B_ID]),
    );
    expect(lumpSumResult.newCreditBalancePaise).toBe(10_000);
    expect(harness.sessionsMap.get(SESSION_A_ID)?.status).toBe('SETTLED');
    expect(harness.sessionsMap.get(SESSION_B_ID)?.status).toBe('SETTLED');
    expect(harness.playersMap.get(PLAYER_ID)?.creditBalancePaise).toBe(10_000);
    harness.assertCreditLedgerInvariant(PLAYER_ID);

    // 3. Publish Session C (₹250 share) -> auto-applies ₹100 credit (APPLIED -10_000),
    //    leaving netDuePaise = ₹150 and creditBalancePaise = 0.
    const publishPlan = harness.publishSessionWithAutoCredit({
      sessionId: SESSION_C_ID,
      title: 'Session C (Dec 3)',
      sessionDate: '2026-12-03',
      shares: [
        { shareId: SHARE_C_ORG_ID, playerId: ORG_PLAYER_ID, sharePaise: 25_000 },
        { shareId: SHARE_C_ID, playerId: PLAYER_ID, sharePaise: 25_000 },
      ],
    });

    expect(publishPlan.allSharesSettled).toBe(false);
    const shareC = harness.sharesMap.get(SHARE_C_ID);
    expect(shareC).toMatchObject({
      sharePaise: 25_000,
      creditAppliedPaise: 10_000,
      paidPaise: 0,
      status: 'PARTIAL',
    });
    expect(shareC ? computeNetDuePaise(shareC) : -1).toBe(15_000);
    expect(harness.playersMap.get(PLAYER_ID)?.creditBalancePaise).toBe(0);
    harness.assertCreditLedgerInvariant(PLAYER_ID);

    // Player ledger confirms ₹150 outstanding, ₹0 credit wallet, and lump-sum cannot be reversed.
    const ledgerAfterPublish = await harness.service.getPlayerLedger(ORG_USER_ID, PLAYER_ID);
    expect(() => PlayerLedgerDtoSchema.parse(ledgerAfterPublish)).not.toThrow();
    expect(ledgerAfterPublish.summary).toMatchObject({
      totalOutstandingPaise: 15_000,
      creditBalancePaise: 0,
      openShareCount: 1,
    });
    const lumpSumLedgerRow = ledgerAfterPublish.payments.find(
      (p) => p.id === lumpSumResult.paymentId,
    );
    expect(lumpSumLedgerRow?.canReverse).toBe(false);

    // 4. Attempting to reverse the ₹500 lump-sum payment after its ₹100 surplus was spent
    //    must fail with 422 CREDIT_ALREADY_SPENT.
    await expect(
      harness.service.reversePayment(ORG_USER_ID, lumpSumResult.paymentId, {
        reason: 'Accidental entry',
        idempotencyKey: IDEMP_REV_BLOCKED,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof DomainError &&
        error.statusCode === 422 &&
        (error.details as { reversalErrorCode?: string } | undefined)?.reversalErrorCode ===
          'CREDIT_ALREADY_SPENT'
      );
    });
    expect(harness.playersMap.get(PLAYER_ID)?.creditBalancePaise).toBe(0);
    expect(harness.sessionsMap.get(SESSION_A_ID)?.status).toBe('SETTLED');
    expect(harness.sessionsMap.get(SESSION_B_ID)?.status).toBe('SETTLED');
    harness.assertCreditLedgerInvariant(PLAYER_ID);

    // 5. Player claims ₹150 on Session C and organizer approves -> Session C becomes SETTLED.
    harness.addPendingClaim({
      paymentId: CLAIM_C_ID,
      playerId: PLAYER_ID,
      shareId: SHARE_C_ID,
      amountPaise: 15_000,
    });
    const approveResult = await harness.service.approvePayment(ORG_USER_ID, CLAIM_C_ID, {});
    expect(() => ApprovePaymentResultDtoSchema.parse(approveResult)).not.toThrow();
    expect(approveResult.settledSessionIds).toEqual([SESSION_C_ID]);
    expect(harness.sessionsMap.get(SESSION_C_ID)?.status).toBe('SETTLED');
    expect(harness.sharesMap.get(SHARE_C_ID)?.status).toBe('SETTLED');

    // 6. Organizer reverses Session C's ₹150 payment -> compensating REVERSAL inserted,
    //    netDuePaise restored to ₹150, Session C reopened from SETTLED to PUBLISHED.
    const reverseResult = await harness.service.reversePayment(ORG_USER_ID, CLAIM_C_ID, {
      reason: 'UPI transfer bounced',
      idempotencyKey: IDEMP_REV_C,
    });
    expect(() => ReversePaymentResultDtoSchema.parse(reverseResult)).not.toThrow();
    expect(reverseResult).toMatchObject({
      reversedPaymentId: CLAIM_C_ID,
      amountPaise: 15_000,
      revertedSharePaise: 15_000,
      reversedSurplusPaise: 0,
      newCreditBalancePaise: 0,
      reopenedSessionIds: [SESSION_C_ID],
      alreadyReversed: false,
    });
    expect(harness.paymentsMap.get(CLAIM_C_ID)?.verificationStatus).toBe('REVERSED');
    expect(harness.paymentsMap.get(reverseResult.reversalPaymentId)?.source).toBe('REVERSAL');
    expect(harness.sessionsMap.get(SESSION_C_ID)?.status).toBe('PUBLISHED');
    const updatedShareC = harness.sharesMap.get(SHARE_C_ID);
    expect(updatedShareC).toMatchObject({
      paidPaise: 0,
      creditAppliedPaise: 10_000,
      status: 'PARTIAL',
    });
    expect(updatedShareC ? computeNetDuePaise(updatedShareC) : -1).toBe(15_000);
    harness.assertCreditLedgerInvariant(PLAYER_ID);

    // Idempotent retry of reversal returns cached result without double-reversing.
    const replayResult = await harness.service.reversePayment(ORG_USER_ID, CLAIM_C_ID, {
      reason: 'UPI transfer bounced',
      idempotencyKey: IDEMP_REV_C,
    });
    expect(replayResult.alreadyReversed).toBe(true);
    expect(replayResult.reversalPaymentId).toBe(reverseResult.reversalPaymentId);
    harness.assertCreditLedgerInvariant(PLAYER_ID);
  });

  it('applies hybrid priority FIFO (target share first, then oldest open share, then credit) and reverses cleanly while surplus is unspent', async () => {
    const harness = createInMemoryFifoHarness();

    // Target newer Session B (₹200) with ₹450 -> ₹200 Session B, ₹200 Session A, ₹50 Credit Wallet.
    const hybridResult = await harness.service.recordDirectPayment(ORG_USER_ID, PLAYER_ID, {
      amountPaise: 45_000,
      mode: 'CASH',
      sessionShareId: SHARE_B_ID,
      note: 'Paid for Dec 2 + backlog',
      idempotencyKey: IDEMP_HYBRID,
    });

    expect(
      hybridResult.allocations.map((a) => [a.kind, a.sessionShareId, a.allocatedPaise]),
    ).toEqual([
      ['SHARE', SHARE_B_ID, 20_000],
      ['SHARE', SHARE_A_ID, 20_000],
      ['CREDIT', null, 5_000],
    ]);
    expect(harness.playersMap.get(PLAYER_ID)?.creditBalancePaise).toBe(5_000);
    harness.assertCreditLedgerInvariant(PLAYER_ID);

    // Since the ₹50 surplus is unspent, reversing succeeds, debits ₹50 credit, and reopens both sessions.
    const reverseResult = await harness.service.reversePayment(
      ORG_USER_ID,
      hybridResult.paymentId,
      {
        reason: 'Wrong player selected',
        idempotencyKey: IDEMP_REV_HYBRID,
      },
    );

    expect(reverseResult.reversedSurplusPaise).toBe(5_000);
    expect(reverseResult.revertedSharePaise).toBe(40_000);
    expect(reverseResult.newCreditBalancePaise).toBe(0);
    expect(reverseResult.reopenedSessionIds).toEqual(
      expect.arrayContaining([SESSION_A_ID, SESSION_B_ID]),
    );
    expect(harness.sessionsMap.get(SESSION_A_ID)?.status).toBe('PUBLISHED');
    expect(harness.sessionsMap.get(SESSION_B_ID)?.status).toBe('PUBLISHED');
    expect(harness.playersMap.get(PLAYER_ID)?.creditBalancePaise).toBe(0);
    harness.assertCreditLedgerInvariant(PLAYER_ID);
  });
});
