import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  ApprovePaymentInputSchema,
  ApprovePaymentResultDtoSchema,
  type PaymentAllocationDto,
  RecordDirectPaymentInputSchema,
  RecordPaymentResultDtoSchema,
  RejectPaymentInputSchema,
  RejectPaymentResultDtoSchema,
  VerificationQueueDtoSchema,
} from '@/contracts/payments';
import { CreatePublicClaimInputSchema } from '@/contracts/public-session';
import type { SessionStatus } from '@/server/db/schema';
import {
  type OwnedPaymentRecord,
  PaymentLedgerService,
  type PaymentLedgerStore,
  type PaymentLedgerTxStore,
  type ShareWithSessionRecord,
} from '@/server/services/payment-ledger.service';
import {
  PublicSessionService,
  type PublicSessionStore,
} from '@/server/services/public-session.service';

const ORG_USER_ID = 'org-smoke-1';
const GROUP_ID = '10000000-0000-4000-8000-000000000001';
const SESSION_ID = '20000000-0000-4000-8000-000000000002';
const SLUG = 'fEaT04SmOkE';
const ORG_PLAYER_ID = '30000000-0000-4000-8000-000000000001';
const AARAV_PLAYER_ID = '30000000-0000-4000-8000-000000000002';
const ROHAN_PLAYER_ID = '30000000-0000-4000-8000-000000000003';
const ORG_SHARE_ID = '40000000-0000-4000-8000-000000000001';
const AARAV_SHARE_ID = '40000000-0000-4000-8000-000000000002';
const ROHAN_SHARE_ID = '40000000-0000-4000-8000-000000000003';

const KEY_1 = '50000000-0000-4000-8000-000000000001';
const KEY_2 = '50000000-0000-4000-8000-000000000002';
const KEY_3 = '50000000-0000-4000-8000-000000000003';
const KEY_4 = '50000000-0000-4000-8000-000000000004';

function makeUuid(seq: number): string {
  return `60000000-0000-4000-8000-${String(seq).padStart(12, '0')}`;
}

/**
 * Shared stateful in-memory ledger backing both `PublicSessionService` (player claims)
 * and `PaymentLedgerService` (organizer queue, approve, reject, direct record).
 */
function createSharedSmokeStores() {
  let sessionStatus: SessionStatus = 'PUBLISHED';
  let seq = 0;

  const playersById = new Map([
    [ORG_PLAYER_ID, { id: ORG_PLAYER_ID, groupId: GROUP_ID, name: 'Nikhil', isOrganizer: true }],
    [
      AARAV_PLAYER_ID,
      { id: AARAV_PLAYER_ID, groupId: GROUP_ID, name: 'Aarav', isOrganizer: false },
    ],
    [
      ROHAN_PLAYER_ID,
      { id: ROHAN_PLAYER_ID, groupId: GROUP_ID, name: 'Rohan', isOrganizer: false },
    ],
  ]);

  const sharesById = new Map<string, ShareWithSessionRecord>([
    [
      ORG_SHARE_ID,
      {
        id: ORG_SHARE_ID,
        sessionId: SESSION_ID,
        sessionStatus: 'PUBLISHED',
        playerId: ORG_PLAYER_ID,
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'SETTLED',
        isOrganizer: true,
      },
    ],
    [
      AARAV_SHARE_ID,
      {
        id: AARAV_SHARE_ID,
        sessionId: SESSION_ID,
        sessionStatus: 'PUBLISHED',
        playerId: AARAV_PLAYER_ID,
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'UNPAID',
        isOrganizer: false,
      },
    ],
    [
      ROHAN_SHARE_ID,
      {
        id: ROHAN_SHARE_ID,
        sessionId: SESSION_ID,
        sessionStatus: 'PUBLISHED',
        playerId: ROHAN_PLAYER_ID,
        sharePaise: 30_000,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: 'UNPAID',
        isOrganizer: false,
      },
    ],
  ]);

  const paymentsById = new Map<string, OwnedPaymentRecord>();
  const allocationsByPaymentId = new Map<string, PaymentAllocationDto[]>();

  const publicStore: PublicSessionStore = {
    async findPublishedSessionHeaderBySlug(slug) {
      if (slug !== SLUG) return null;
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
        status: sessionStatus === 'SETTLED' ? 'SETTLED' : 'PUBLISHED',
        totalPaise: 90_000,
        publishedAt: new Date('2026-12-06T09:15:00.000Z'),
        settledAt: sessionStatus === 'SETTLED' ? new Date('2026-12-06T10:00:00.000Z') : null,
        upiVpa: 'nikhil@okaxis',
        upiPayeeName: 'Nikhil Sharma',
        organizerName: 'Nikhil',
      };
    },
    async listExpenseItems() {
      return [];
    },
    async listRedactedShares() {
      return [...sharesById.values()].map((share) => ({
        id: share.id,
        playerName: playersById.get(share.playerId)?.name ?? '',
        isOrganizer: share.isOrganizer,
        isGuest: false,
        tier: 'FULL' as const,
        sharePaise: share.sharePaise,
        creditAppliedPaise: share.creditAppliedPaise,
        paidPaise: share.paidPaise,
      }));
    },
    async listPendingClaimsForShares(shareIds) {
      const allowed = new Set(shareIds);
      return [...paymentsById.values()]
        .filter(
          (p) =>
            p.verificationStatus === 'PENDING' && p.claimShareId && allowed.has(p.claimShareId),
        )
        .map((p) => ({
          id: p.id,
          claimShareId: p.claimShareId ?? '',
          amountPaise: p.amountPaise,
          mode: p.mode,
          note: p.note,
          claimedAt: p.receivedAt,
          createdAt: p.receivedAt,
        }));
    },
    async runClaimTransaction(fn) {
      return fn({
        async findPublishedSessionBySlug(slug) {
          return slug === SLUG ? { id: SESSION_ID, groupId: GROUP_ID } : null;
        },
        async findPaymentByIdempotencyKey(key) {
          for (const p of paymentsById.values()) {
            if (p.idempotencyKey === key) {
              return {
                id: p.id,
                claimShareId: p.claimShareId,
                amountPaise: p.amountPaise,
                mode: p.mode,
                note: p.note,
                verificationStatus: p.verificationStatus,
                claimedAt: p.receivedAt,
                createdAt: p.receivedAt,
              };
            }
          }
          return null;
        },
        async lockSessionShareForUpdate(sessionId, shareId) {
          if (sessionId !== SESSION_ID) return null;
          const share = sharesById.get(shareId);
          return share ?? null;
        },
        async findPendingClaimForShare(shareId) {
          for (const p of paymentsById.values()) {
            if (p.claimShareId === shareId && p.verificationStatus === 'PENDING') {
              return {
                id: p.id,
                claimShareId: shareId,
                amountPaise: p.amountPaise,
                mode: p.mode,
                note: p.note,
                claimedAt: p.receivedAt,
                createdAt: p.receivedAt,
              };
            }
          }
          return null;
        },
        async updatePendingClaim(claimId, values) {
          const p = paymentsById.get(claimId);
          if (!p) throw new Error('missing claim');
          p.amountPaise = values.amountPaise;
          p.mode = values.mode;
          p.note = values.note;
          p.receivedAt = values.receivedAt;
          p.idempotencyKey = values.idempotencyKey;
          return {
            id: p.id,
            claimShareId: p.claimShareId ?? '',
            amountPaise: p.amountPaise,
            mode: p.mode,
            note: p.note,
            claimedAt: values.claimedAt,
            createdAt: values.claimedAt,
          };
        },
        async insertPendingClaim(values) {
          seq += 1;
          const id = makeUuid(seq);
          const created: OwnedPaymentRecord = {
            id,
            groupId: values.groupId,
            payerPlayerId: values.payerPlayerId,
            claimShareId: values.claimShareId,
            amountPaise: values.amountPaise,
            mode: values.mode,
            source: 'CLAIM',
            verificationStatus: 'PENDING',
            receivedAt: values.receivedAt,
            approvedAt: null,
            rejectedReason: null,
            note: values.note,
            idempotencyKey: values.idempotencyKey,
          };
          paymentsById.set(id, created);
          return {
            id,
            claimShareId: values.claimShareId,
            amountPaise: values.amountPaise,
            mode: values.mode,
            note: values.note,
            claimedAt: values.claimedAt,
            createdAt: values.claimedAt,
          };
        },
        async markSharePendingVerification(shareId) {
          const share = sharesById.get(shareId);
          if (share) share.status = 'PENDING_VERIFICATION';
        },
      });
    },
  };

  const ledgerTxStore: PaymentLedgerTxStore = {
    async findOwnedPaymentById(userId, paymentId) {
      if (userId !== ORG_USER_ID) return null;
      return paymentsById.get(paymentId) ?? null;
    },
    async findPaymentByIdempotencyKey(key) {
      for (const p of paymentsById.values()) {
        if (p.idempotencyKey === key) return p;
      }
      return null;
    },
    async lockPlayerForUpdate() {},
    async lockOwnedPlayerForUpdate(userId, playerId) {
      if (userId !== ORG_USER_ID) return null;
      const p = playersById.get(playerId);
      return p ? { id: p.id, groupId: p.groupId, isOrganizer: p.isOrganizer } : null;
    },
    async findShareWithSessionById(shareId) {
      const share = sharesById.get(shareId);
      return share ? { ...share, sessionStatus } : null;
    },
    async findPlayerShareInGroup(playerId, groupId, shareId) {
      if (groupId !== GROUP_ID) return null;
      const share = sharesById.get(shareId);
      if (!share || share.playerId !== playerId) return null;
      return { ...share, sessionStatus };
    },
    async findOldestOpenShareForPlayer(playerId) {
      for (const share of sharesById.values()) {
        if (share.playerId === playerId && !share.isOrganizer && share.status !== 'SETTLED') {
          return { ...share, sessionStatus };
        }
      }
      return null;
    },
    async hasPendingClaimForShare(shareId, excludePaymentId) {
      for (const p of paymentsById.values()) {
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
      return allocationsByPaymentId.get(paymentId) ?? [];
    },
    async updatePaymentApproved(paymentId, values) {
      const p = paymentsById.get(paymentId);
      if (p) {
        p.amountPaise = values.amountPaise;
        p.verificationStatus = 'APPROVED';
        p.approvedAt = values.approvedAt;
      }
    },
    async updatePaymentRejected(paymentId, values) {
      const p = paymentsById.get(paymentId);
      if (p) {
        p.verificationStatus = 'REJECTED';
        p.rejectedReason = values.rejectedReason;
      }
    },
    async insertOrganizerPayment(values) {
      seq += 1;
      const id = makeUuid(seq);
      const created: OwnedPaymentRecord = {
        id,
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
      paymentsById.set(id, created);
      return created;
    },
    async insertAllocations(rows) {
      const created: PaymentAllocationDto[] = rows.map((row) => {
        seq += 1;
        return {
          id: makeUuid(seq),
          sessionShareId: row.sessionShareId,
          beneficiaryPlayerId: row.beneficiaryPlayerId,
          allocatedPaise: row.allocatedPaise,
          kind: row.kind,
        };
      });
      const paymentId = rows[0]?.paymentId;
      if (paymentId) allocationsByPaymentId.set(paymentId, created);
      return created;
    },
    async updateShareAfterPayment(shareId, values) {
      const share = sharesById.get(shareId);
      if (share) {
        share.paidPaise = values.paidPaise;
        share.status = values.status;
      }
    },
    async updateShareStatus(shareId, status) {
      const share = sharesById.get(shareId);
      if (share) share.status = status;
    },
    async areAllSessionSharesSettled() {
      return [...sharesById.values()].every((share) => share.status === 'SETTLED');
    },
    async markSessionSettled() {
      sessionStatus = 'SETTLED';
      for (const share of sharesById.values()) {
        share.sessionStatus = 'SETTLED';
      }
    },
  };

  const ledgerStore: PaymentLedgerStore = {
    async findOwnedGroup(userId, groupId) {
      if (userId !== ORG_USER_ID || groupId !== GROUP_ID) return null;
      return { id: GROUP_ID, name: 'Indiranagar FC' };
    },
    async listPendingGroupClaims() {
      return [...paymentsById.values()]
        .filter((p) => p.verificationStatus === 'PENDING' && p.claimShareId)
        .map((p) => {
          const share = sharesById.get(p.claimShareId ?? '');
          const player = playersById.get(p.payerPlayerId);
          return {
            paymentId: p.id,
            sessionId: SESSION_ID,
            sessionTitle: 'Sunday Morning Turf',
            sessionDate: '2026-12-06',
            shareId: p.claimShareId ?? '',
            payerPlayerId: p.payerPlayerId,
            playerName: player?.name ?? '',
            mode: p.mode,
            claimedAmountPaise: p.amountPaise,
            sharePaise: share?.sharePaise ?? 0,
            paidPaise: share?.paidPaise ?? 0,
            creditAppliedPaise: share?.creditAppliedPaise ?? 0,
            isOrganizer: share?.isOrganizer ?? false,
            note: p.note,
            claimedAt: p.receivedAt,
            createdAt: p.receivedAt,
          };
        });
    },
    async runTransaction(fn) {
      return fn(ledgerTxStore);
    },
  };

  return { publicStore, ledgerStore };
}

describe('FEAT-04 End-to-End Verification Queue & Payment Ledger Smoke Suite', () => {
  it('verifies full claim → queue → edit/approve → overpayment surplus → reject → direct cash → session settled flow', async () => {
    const now = new Date('2026-12-06T09:30:00.000Z');
    const unusedDb = () => {
      throw new Error('DB not used in smoke test');
    };
    const { publicStore, ledgerStore } = createSharedSmokeStores();
    const publicService = new PublicSessionService(unusedDb, () => now, publicStore);
    const ledgerService = new PaymentLedgerService(unusedDb, () => now, ledgerStore);

    // 1. Aarav submits an "I've Paid" claim → surfaces in organizer verification queue
    const aaravClaim1 = await publicService.submitPublicClaim(
      SLUG,
      CreatePublicClaimInputSchema.parse({
        shareId: AARAV_SHARE_ID,
        amountPaise: 30_000,
        mode: 'UPI',
        note: 'Paid via GPay',
        idempotencyKey: KEY_1,
      }),
    );

    const queue1 = VerificationQueueDtoSchema.parse(
      await ledgerService.getGroupQueue(ORG_USER_ID, GROUP_ID),
    );
    expect(queue1.pendingCount).toBe(1);
    expect(queue1.items[0]).toMatchObject({
      paymentId: aaravClaim1.result.claimId,
      claimedAmountPaise: 30_000,
      expectedNetDuePaise: 30_000,
    });

    // 2. Organizer edits to actual received partial amount (₹120) & approves; retry is idempotent
    const partialApproved = ApprovePaymentResultDtoSchema.parse(
      await ledgerService.approvePayment(
        ORG_USER_ID,
        aaravClaim1.result.claimId,
        ApprovePaymentInputSchema.parse({ amountPaise: 12_000 }),
      ),
    );
    expect(partialApproved.shareStatus).toBe('PARTIAL');
    expect(partialApproved.allocatedSharePaise).toBe(12_000);
    expect(partialApproved.surplusPaise).toBe(0);
    expect(partialApproved.sessionStatus).toBe('PUBLISHED');

    const replayApproved = await ledgerService.approvePayment(
      ORG_USER_ID,
      aaravClaim1.result.claimId,
    );
    expect(replayApproved.alreadyProcessed).toBe(true);

    // 3. Aarav submits remaining ₹180 + ₹50 extra (₹230) → settles share + ₹50 CREDIT allocation
    const aaravClaim2 = await publicService.submitPublicClaim(
      SLUG,
      CreatePublicClaimInputSchema.parse({
        shareId: AARAV_SHARE_ID,
        amountPaise: 23_000,
        mode: 'UPI',
        note: 'Remaining + extra for next week',
        idempotencyKey: KEY_2,
      }),
    );
    const settledWithSurplus = ApprovePaymentResultDtoSchema.parse(
      await ledgerService.approvePayment(ORG_USER_ID, aaravClaim2.result.claimId),
    );
    expect(settledWithSurplus.shareStatus).toBe('SETTLED');
    expect(settledWithSurplus.allocatedSharePaise).toBe(18_000);
    expect(settledWithSurplus.surplusPaise).toBe(5_000);
    expect(settledWithSurplus.allocations.reduce((sum, item) => sum + item.allocatedPaise, 0)).toBe(
      23_000,
    );

    // 4. Rohan submits a claim, organizer rejects with reason → reverts cleanly to UNPAID
    const rohanClaim = await publicService.submitPublicClaim(
      SLUG,
      CreatePublicClaimInputSchema.parse({
        shareId: ROHAN_SHARE_ID,
        amountPaise: 30_000,
        mode: 'UPI',
        idempotencyKey: KEY_3,
      }),
    );
    const rejected = RejectPaymentResultDtoSchema.parse(
      await ledgerService.rejectPayment(
        ORG_USER_ID,
        rohanClaim.result.claimId,
        RejectPaymentInputSchema.parse({ reason: 'Not received in GPay' }),
      ),
    );
    expect(rejected.shareStatus).toBe('UNPAID');
    expect(rejected.rejectedReason).toBe('Not received in GPay');

    // 5. Organizer records direct CASH with custom receivedAt on Rohan's share → session settles
    const customReceivedAt = '2026-12-08T15:30:00.000Z';
    const recorded = RecordPaymentResultDtoSchema.parse(
      await ledgerService.recordDirectPayment(
        ORG_USER_ID,
        ROHAN_PLAYER_ID,
        RecordDirectPaymentInputSchema.parse({
          amountPaise: 30_000,
          mode: 'CASH',
          receivedAt: customReceivedAt,
          sessionShareId: ROHAN_SHARE_ID,
          note: 'Cash at next game',
          idempotencyKey: KEY_4,
        }),
      ),
    );
    expect(recorded.created).toBe(true);
    expect(recorded.receivedAt).toBe(customReceivedAt);
    expect(recorded.affectedSessionStatus).toBe('SETTLED');

    // Public view now reflects 100% settled session and empty verification queue
    const finalPublic = await publicService.getPublicSessionBySlug(SLUG);
    expect(finalPublic.status).toBe('SETTLED');
    expect(finalPublic.recovery.remainingPaise).toBe(0);
    expect(finalPublic.recovery.settledCount).toBe(3);

    const finalQueue = await ledgerService.getGroupQueue(ORG_USER_ID, GROUP_ID);
    expect(finalQueue.pendingCount).toBe(0);
  });
});
