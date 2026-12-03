import 'server-only';
import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  CONFLICT,
  INTERNAL_SERVER_ERROR,
  NOT_FOUND,
  UNPROCESSABLE_ENTITY,
} from '@/constants/errors';
import type {
  ApprovePaymentInput,
  ApprovePaymentResultDto,
  PaymentAllocationDto,
  RecordDirectPaymentInput,
  RecordPaymentResultDto,
  RejectPaymentInput,
  RejectPaymentResultDto,
  VerificationQueueDto,
  VerificationQueueItemDto,
} from '@/contracts/payments';
import { allocatePayment } from '@/domain/allocation';
import { computeNetDuePaise, deriveShareStatus } from '@/domain/share-status';
import { type Database, getDb } from '@/server/db/client';
import {
  groups,
  type PaymentAllocationKind,
  type PaymentMode,
  type PaymentSource,
  type PaymentVerificationStatus,
  paymentAllocations,
  payments,
  players,
  type SessionStatus,
  type ShareStatus,
  sessionShares,
  turfSessions,
} from '@/server/db/schema';
import { DomainError } from '@/server/errors';

export type OwnedGroupRecord = {
  id: string;
  name: string;
};

export type QueueClaimRowRecord = {
  paymentId: string;
  sessionId: string;
  sessionTitle: string;
  sessionDate: string;
  shareId: string;
  payerPlayerId: string;
  playerName: string;
  mode: PaymentMode;
  claimedAmountPaise: number;
  sharePaise: number;
  paidPaise: number;
  creditAppliedPaise: number;
  isOrganizer: boolean;
  note: string | null;
  claimedAt: Date | null;
  createdAt: Date;
};

export type OwnedPaymentRecord = {
  id: string;
  groupId: string;
  payerPlayerId: string;
  claimShareId: string | null;
  amountPaise: number;
  mode: PaymentMode;
  source: PaymentSource;
  verificationStatus: PaymentVerificationStatus;
  receivedAt: Date;
  approvedAt: Date | null;
  rejectedReason: string | null;
  note: string | null;
  idempotencyKey: string | null;
};

export type ShareWithSessionRecord = {
  id: string;
  sessionId: string;
  sessionStatus: SessionStatus;
  playerId: string;
  sharePaise: number;
  creditAppliedPaise: number;
  paidPaise: number;
  status: ShareStatus;
  isOrganizer: boolean;
};

export type LockedOwnedPlayerRecord = {
  id: string;
  groupId: string;
  isOrganizer: boolean;
};

export interface PaymentLedgerTxStore {
  findOwnedPaymentById(userId: string, paymentId: string): Promise<OwnedPaymentRecord | null>;
  findPaymentByIdempotencyKey(idempotencyKey: string): Promise<OwnedPaymentRecord | null>;
  lockPlayerForUpdate(playerId: string): Promise<void>;
  lockOwnedPlayerForUpdate(
    userId: string,
    playerId: string,
  ): Promise<LockedOwnedPlayerRecord | null>;
  findShareWithSessionById(shareId: string): Promise<ShareWithSessionRecord | null>;
  findPlayerShareInGroup(
    playerId: string,
    groupId: string,
    shareId: string,
  ): Promise<ShareWithSessionRecord | null>;
  findOldestOpenShareForPlayer(
    playerId: string,
    groupId: string,
  ): Promise<ShareWithSessionRecord | null>;
  hasPendingClaimForShare(shareId: string, excludePaymentId?: string): Promise<boolean>;
  listAllocationsForPayment(paymentId: string): Promise<PaymentAllocationDto[]>;
  updatePaymentApproved(
    paymentId: string,
    values: { amountPaise: number; approvedAt: Date; approvedBy: string },
  ): Promise<void>;
  updatePaymentRejected(
    paymentId: string,
    values: { rejectedReason: string | null },
  ): Promise<void>;
  insertOrganizerPayment(values: {
    groupId: string;
    payerPlayerId: string;
    amountPaise: number;
    mode: PaymentMode;
    receivedAt: Date;
    approvedAt: Date;
    approvedBy: string;
    note: string | null;
    idempotencyKey: string;
  }): Promise<OwnedPaymentRecord>;
  insertAllocations(
    rows: ReadonlyArray<{
      paymentId: string;
      sessionShareId: string | null;
      beneficiaryPlayerId: string;
      allocatedPaise: number;
      kind: PaymentAllocationKind;
    }>,
  ): Promise<PaymentAllocationDto[]>;
  updateShareAfterPayment(
    shareId: string,
    values: { paidPaise: number; status: ShareStatus; settledAt: Date | null; updatedAt: Date },
  ): Promise<void>;
  updateShareStatus(shareId: string, status: ShareStatus, updatedAt: Date): Promise<void>;
  areAllSessionSharesSettled(sessionId: string): Promise<boolean>;
  markSessionSettled(sessionId: string, settledAt: Date): Promise<void>;
}

export interface PaymentLedgerStore {
  findOwnedGroup(userId: string, groupId: string): Promise<OwnedGroupRecord | null>;
  listPendingGroupClaims(groupId: string): Promise<QueueClaimRowRecord[]>;
  runTransaction<T>(fn: (tx: PaymentLedgerTxStore) => Promise<T>): Promise<T>;
}

type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

function createDrizzleTxStore(tx: DbTransaction): PaymentLedgerTxStore {
  return {
    async findOwnedPaymentById(userId, paymentId) {
      const [row] = await tx
        .select({
          id: payments.id,
          groupId: payments.groupId,
          payerPlayerId: payments.payerPlayerId,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          source: payments.source,
          verificationStatus: payments.verificationStatus,
          receivedAt: payments.receivedAt,
          approvedAt: payments.approvedAt,
          rejectedReason: payments.rejectedReason,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        })
        .from(payments)
        .innerJoin(groups, eq(payments.groupId, groups.id))
        .where(
          and(
            eq(payments.id, paymentId),
            eq(groups.ownerUserId, userId),
            isNull(groups.archivedAt),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async findPaymentByIdempotencyKey(idempotencyKey) {
      const [row] = await tx
        .select({
          id: payments.id,
          groupId: payments.groupId,
          payerPlayerId: payments.payerPlayerId,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          source: payments.source,
          verificationStatus: payments.verificationStatus,
          receivedAt: payments.receivedAt,
          approvedAt: payments.approvedAt,
          rejectedReason: payments.rejectedReason,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        })
        .from(payments)
        .where(eq(payments.idempotencyKey, idempotencyKey))
        .limit(1);

      return row ?? null;
    },

    async lockPlayerForUpdate(playerId) {
      await tx
        .select({ id: players.id })
        .from(players)
        .where(eq(players.id, playerId))
        .for('update')
        .limit(1);
    },

    async lockOwnedPlayerForUpdate(userId, playerId) {
      const [row] = await tx
        .select({
          id: players.id,
          groupId: players.groupId,
          isOrganizer: players.isOrganizer,
        })
        .from(players)
        .innerJoin(groups, eq(players.groupId, groups.id))
        .where(
          and(
            eq(players.id, playerId),
            eq(groups.ownerUserId, userId),
            isNull(groups.archivedAt),
            isNull(players.archivedAt),
          ),
        )
        .for('update', { of: players })
        .limit(1);

      return row ?? null;
    },

    async findShareWithSessionById(shareId) {
      const [row] = await tx
        .select({
          id: sessionShares.id,
          sessionId: sessionShares.sessionId,
          sessionStatus: turfSessions.status,
          playerId: sessionShares.playerId,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
          status: sessionShares.status,
          isOrganizer: players.isOrganizer,
        })
        .from(sessionShares)
        .innerJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(eq(sessionShares.id, shareId))
        .limit(1);

      return row ?? null;
    },

    async findPlayerShareInGroup(playerId, groupId, shareId) {
      const [row] = await tx
        .select({
          id: sessionShares.id,
          sessionId: sessionShares.sessionId,
          sessionStatus: turfSessions.status,
          playerId: sessionShares.playerId,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
          status: sessionShares.status,
          isOrganizer: players.isOrganizer,
        })
        .from(sessionShares)
        .innerJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(
          and(
            eq(sessionShares.id, shareId),
            eq(sessionShares.playerId, playerId),
            eq(turfSessions.groupId, groupId),
          ),
        )
        .limit(1);

      return row ?? null;
    },

    async findOldestOpenShareForPlayer(playerId, groupId) {
      const rows = await tx
        .select({
          id: sessionShares.id,
          sessionId: sessionShares.sessionId,
          sessionStatus: turfSessions.status,
          playerId: sessionShares.playerId,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
          status: sessionShares.status,
          isOrganizer: players.isOrganizer,
        })
        .from(sessionShares)
        .innerJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(
          and(
            eq(sessionShares.playerId, playerId),
            eq(turfSessions.groupId, groupId),
            eq(turfSessions.status, 'PUBLISHED'),
            inArray(sessionShares.status, ['UNPAID', 'PARTIAL', 'PENDING_VERIFICATION']),
          ),
        )
        .orderBy(
          asc(turfSessions.sessionDate),
          asc(sessionShares.createdAt),
          asc(sessionShares.id),
        );

      return (
        rows.find(
          (row) =>
            !row.isOrganizer &&
            computeNetDuePaise({
              sharePaise: row.sharePaise,
              creditAppliedPaise: row.creditAppliedPaise,
              paidPaise: row.paidPaise,
              isOrganizer: false,
            }) > 0,
        ) ?? null
      );
    },

    async hasPendingClaimForShare(shareId, excludePaymentId) {
      const conditions = [
        eq(payments.claimShareId, shareId),
        eq(payments.verificationStatus, 'PENDING'),
      ];
      if (excludePaymentId) {
        conditions.push(ne(payments.id, excludePaymentId));
      }

      const [row] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(...conditions))
        .limit(1);

      return Boolean(row);
    },

    async listAllocationsForPayment(paymentId) {
      return tx
        .select({
          id: paymentAllocations.id,
          sessionShareId: paymentAllocations.sessionShareId,
          beneficiaryPlayerId: paymentAllocations.beneficiaryPlayerId,
          allocatedPaise: paymentAllocations.allocatedPaise,
          kind: paymentAllocations.kind,
        })
        .from(paymentAllocations)
        .where(eq(paymentAllocations.paymentId, paymentId))
        .orderBy(asc(paymentAllocations.createdAt), asc(paymentAllocations.id));
    },

    async updatePaymentApproved(paymentId, values) {
      await tx
        .update(payments)
        .set({
          amountPaise: values.amountPaise,
          verificationStatus: 'APPROVED',
          approvedAt: values.approvedAt,
          approvedBy: values.approvedBy,
        })
        .where(eq(payments.id, paymentId));
    },

    async updatePaymentRejected(paymentId, values) {
      await tx
        .update(payments)
        .set({
          verificationStatus: 'REJECTED',
          rejectedReason: values.rejectedReason,
        })
        .where(eq(payments.id, paymentId));
    },

    async insertOrganizerPayment(values) {
      const [inserted] = await tx
        .insert(payments)
        .values({
          groupId: values.groupId,
          payerPlayerId: values.payerPlayerId,
          claimShareId: null,
          amountPaise: values.amountPaise,
          mode: values.mode,
          source: 'ORGANIZER',
          verificationStatus: 'APPROVED',
          claimedAt: null,
          receivedAt: values.receivedAt,
          approvedAt: values.approvedAt,
          approvedBy: values.approvedBy,
          note: values.note,
          idempotencyKey: values.idempotencyKey,
        })
        .returning({
          id: payments.id,
          groupId: payments.groupId,
          payerPlayerId: payments.payerPlayerId,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          source: payments.source,
          verificationStatus: payments.verificationStatus,
          receivedAt: payments.receivedAt,
          approvedAt: payments.approvedAt,
          rejectedReason: payments.rejectedReason,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        });

      if (!inserted) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to record direct payment');
      }

      return inserted;
    },

    async insertAllocations(rows) {
      if (rows.length === 0) {
        return [];
      }

      return tx
        .insert(paymentAllocations)
        .values(
          rows.map((row) => ({
            paymentId: row.paymentId,
            sessionShareId: row.sessionShareId,
            beneficiaryPlayerId: row.beneficiaryPlayerId,
            allocatedPaise: row.allocatedPaise,
            kind: row.kind,
          })),
        )
        .returning({
          id: paymentAllocations.id,
          sessionShareId: paymentAllocations.sessionShareId,
          beneficiaryPlayerId: paymentAllocations.beneficiaryPlayerId,
          allocatedPaise: paymentAllocations.allocatedPaise,
          kind: paymentAllocations.kind,
        });
    },

    async updateShareAfterPayment(shareId, values) {
      await tx
        .update(sessionShares)
        .set({
          paidPaise: values.paidPaise,
          status: values.status,
          settledAt: values.settledAt,
          updatedAt: values.updatedAt,
        })
        .where(eq(sessionShares.id, shareId));
    },

    async updateShareStatus(shareId, status, updatedAt) {
      await tx
        .update(sessionShares)
        .set({
          status,
          updatedAt,
        })
        .where(eq(sessionShares.id, shareId));
    },

    async areAllSessionSharesSettled(sessionId) {
      const [unsettled] = await tx
        .select({ id: sessionShares.id })
        .from(sessionShares)
        .where(and(eq(sessionShares.sessionId, sessionId), ne(sessionShares.status, 'SETTLED')))
        .limit(1);

      return !unsettled;
    },

    async markSessionSettled(sessionId, settledAt) {
      await tx
        .update(turfSessions)
        .set({
          status: 'SETTLED',
          settledAt,
          updatedAt: settledAt,
        })
        .where(and(eq(turfSessions.id, sessionId), eq(turfSessions.status, 'PUBLISHED')));
    },
  };
}

function createDrizzleLedgerStore(getDatabase: () => Database): PaymentLedgerStore {
  return {
    async findOwnedGroup(userId, groupId) {
      const [row] = await getDatabase()
        .select({ id: groups.id, name: groups.name })
        .from(groups)
        .where(
          and(eq(groups.id, groupId), eq(groups.ownerUserId, userId), isNull(groups.archivedAt)),
        )
        .limit(1);

      return row ?? null;
    },

    async listPendingGroupClaims(groupId) {
      const rows = await getDatabase()
        .select({
          paymentId: payments.id,
          sessionId: turfSessions.id,
          sessionTitle: turfSessions.title,
          sessionDate: turfSessions.sessionDate,
          shareId: sessionShares.id,
          payerPlayerId: payments.payerPlayerId,
          playerName: players.name,
          mode: payments.mode,
          claimedAmountPaise: payments.amountPaise,
          sharePaise: sessionShares.sharePaise,
          paidPaise: sessionShares.paidPaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          isOrganizer: players.isOrganizer,
          note: payments.note,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .innerJoin(players, eq(payments.payerPlayerId, players.id))
        .innerJoin(sessionShares, eq(payments.claimShareId, sessionShares.id))
        .innerJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
        .where(and(eq(payments.groupId, groupId), eq(payments.verificationStatus, 'PENDING')))
        .orderBy(asc(payments.createdAt), asc(payments.id));

      return rows;
    },

    async runTransaction(fn) {
      return getDatabase().transaction(async (tx) => fn(createDrizzleTxStore(tx)));
    },
  };
}

/**
 * Handles organizer verification queue reads, claim approval/rejection, and direct
 * offline payment recording backed by the append-only `payment_allocations` ledger (`FEAT-04`).
 *
 * Uses a lazy `this.db` getter so importing the singleton is safe during Next.js static
 * builds and accepts optional DB/clock/store providers for deterministic unit testing.
 */
export class PaymentLedgerService {
  private readonly store: PaymentLedgerStore;

  constructor(
    private readonly dbProvider: () => Database = getDb,
    private readonly nowProvider: () => Date = () => new Date(),
    store?: PaymentLedgerStore,
  ) {
    this.store = store ?? createDrizzleLedgerStore(() => this.db);
  }

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Lists all `PENDING` payment claims for an organizer-owned group ordered oldest-first,
   * paired with each share's expected remaining `expectedNetDuePaise`.
   */
  async getGroupQueue(userId: string, groupId: string): Promise<VerificationQueueDto> {
    const group = await this.store.findOwnedGroup(userId, groupId);
    if (!group) {
      throw DomainError.from(NOT_FOUND, 'Group not found');
    }

    const rows = await this.store.listPendingGroupClaims(group.id);
    let totalClaimedPaise = 0;

    const items: VerificationQueueItemDto[] = rows.map((row) => {
      totalClaimedPaise += row.claimedAmountPaise;
      const expectedNetDuePaise = computeNetDuePaise({
        sharePaise: row.sharePaise,
        creditAppliedPaise: row.creditAppliedPaise,
        paidPaise: row.paidPaise,
        isOrganizer: row.isOrganizer,
      });

      return {
        paymentId: row.paymentId,
        sessionId: row.sessionId,
        sessionTitle: row.sessionTitle,
        sessionDate: row.sessionDate,
        shareId: row.shareId,
        payerPlayerId: row.payerPlayerId,
        playerName: row.playerName,
        mode: row.mode,
        claimedAmountPaise: row.claimedAmountPaise,
        expectedNetDuePaise,
        sharePaise: row.sharePaise,
        paidPaise: row.paidPaise,
        creditAppliedPaise: row.creditAppliedPaise,
        note: row.note,
        claimedAt: (row.claimedAt ?? row.createdAt).toISOString(),
      };
    });

    return {
      groupId: group.id,
      groupName: group.name,
      pendingCount: items.length,
      totalClaimedPaise,
      items,
    };
  }

  /**
   * Transactionally approves a `PENDING` payment claim (with an optional organizer-edited
   * `amountPaise`) under a `players FOR UPDATE` row lock:
   * - Idempotent: if already `APPROVED`, returns existing allocations with `alreadyProcessed: true`.
   * - Rejects `REJECTED` or `REVERSED` payments with `422 UNPROCESSABLE_ENTITY`.
   * - Allocates up to `netDuePaise` to `claimShareId` (`SHARE`) and any excess to `CREDIT`,
   *   inserts `payment_allocations`, updates `session_shares`, and marks the session `SETTLED`
   *   when all shares are settled.
   */
  async approvePayment(
    userId: string,
    paymentId: string,
    input: ApprovePaymentInput = {},
  ): Promise<ApprovePaymentResultDto> {
    return this.store.runTransaction(async (tx) => {
      const initialPayment = await tx.findOwnedPaymentById(userId, paymentId);
      if (!initialPayment) {
        throw DomainError.from(NOT_FOUND, 'Payment not found');
      }

      await tx.lockPlayerForUpdate(initialPayment.payerPlayerId);

      const payment = await tx.findOwnedPaymentById(userId, paymentId);
      if (!payment) {
        throw DomainError.from(NOT_FOUND, 'Payment not found');
      }

      if (payment.verificationStatus === 'APPROVED') {
        const [allocations, share] = await Promise.all([
          tx.listAllocationsForPayment(payment.id),
          payment.claimShareId ? tx.findShareWithSessionById(payment.claimShareId) : null,
        ]);

        const allocatedSharePaise = allocations
          .filter((a) => a.kind === 'SHARE')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);
        const surplusPaise = allocations
          .filter((a) => a.kind === 'CREDIT')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);

        return {
          paymentId: payment.id,
          groupId: payment.groupId,
          sessionId: share?.sessionId ?? null,
          payerPlayerId: payment.payerPlayerId,
          amountPaise: payment.amountPaise,
          mode: payment.mode,
          verificationStatus: 'APPROVED',
          approvedAt: (payment.approvedAt ?? payment.receivedAt).toISOString(),
          shareId: share?.id ?? payment.claimShareId,
          shareStatus: share?.status ?? null,
          sessionStatus: share?.sessionStatus ?? null,
          allocatedSharePaise,
          surplusPaise,
          allocations,
          alreadyProcessed: true,
        };
      }

      if (payment.verificationStatus !== 'PENDING') {
        throw DomainError.from(UNPROCESSABLE_ENTITY, 'Only pending claims can be approved');
      }

      const now = this.nowProvider();
      const finalAmountPaise = input.amountPaise ?? payment.amountPaise;
      const claimShare = payment.claimShareId
        ? await tx.findShareWithSessionById(payment.claimShareId)
        : null;

      const allocationPlan = allocatePayment({
        amountPaise: finalAmountPaise,
        payerPlayerId: payment.payerPlayerId,
        targetShares: claimShare
          ? [
              {
                shareId: claimShare.id,
                playerId: claimShare.playerId,
                sharePaise: claimShare.sharePaise,
                creditAppliedPaise: claimShare.creditAppliedPaise,
                paidPaise: claimShare.paidPaise,
                isOrganizer: claimShare.isOrganizer,
                hasOtherPendingClaim: false,
              },
            ]
          : [],
      });

      await tx.updatePaymentApproved(payment.id, {
        amountPaise: finalAmountPaise,
        approvedAt: now,
        approvedBy: userId,
      });

      const createdAllocations = await tx.insertAllocations(
        allocationPlan.allocations.map((entry) => ({
          paymentId: payment.id,
          sessionShareId: entry.sessionShareId,
          beneficiaryPlayerId: entry.beneficiaryPlayerId,
          allocatedPaise: entry.allocatedPaise,
          kind: entry.kind,
        })),
      );

      let nextShareStatus: ShareStatus | null = claimShare?.status ?? null;
      let nextSessionStatus: SessionStatus | null = claimShare?.sessionStatus ?? null;

      for (const updatedShare of allocationPlan.updatedShares) {
        await tx.updateShareAfterPayment(updatedShare.sessionShareId, {
          paidPaise: updatedShare.newPaidPaise,
          status: updatedShare.nextStatus,
          settledAt: updatedShare.nextStatus === 'SETTLED' ? now : null,
          updatedAt: now,
        });
        nextShareStatus = updatedShare.nextStatus;
      }

      if (claimShare && allocationPlan.updatedShares.length === 0) {
        const recomputed = deriveShareStatus({
          sharePaise: claimShare.sharePaise,
          creditAppliedPaise: claimShare.creditAppliedPaise,
          paidPaise: claimShare.paidPaise,
          isOrganizer: claimShare.isOrganizer,
          hasPendingClaim: false,
        });
        await tx.updateShareStatus(claimShare.id, recomputed, now);
        nextShareStatus = recomputed;
      }

      if (claimShare && nextShareStatus === 'SETTLED' && claimShare.sessionStatus === 'PUBLISHED') {
        const allSettled = await tx.areAllSessionSharesSettled(claimShare.sessionId);
        if (allSettled) {
          await tx.markSessionSettled(claimShare.sessionId, now);
          nextSessionStatus = 'SETTLED';
        }
      }

      return {
        paymentId: payment.id,
        groupId: payment.groupId,
        sessionId: claimShare?.sessionId ?? null,
        payerPlayerId: payment.payerPlayerId,
        amountPaise: finalAmountPaise,
        mode: payment.mode,
        verificationStatus: 'APPROVED',
        approvedAt: now.toISOString(),
        shareId: claimShare?.id ?? payment.claimShareId,
        shareStatus: nextShareStatus,
        sessionStatus: nextSessionStatus,
        allocatedSharePaise: allocationPlan.allocatedSharePaise,
        surplusPaise: allocationPlan.surplusPaise,
        allocations: createdAllocations,
        alreadyProcessed: false,
      };
    });
  }

  /**
   * Transactionally rejects a `PENDING` payment claim with an optional reason under a
   * `players FOR UPDATE` row lock, reverting the linked share to `PARTIAL` or `UNPAID`.
   */
  async rejectPayment(
    userId: string,
    paymentId: string,
    input: RejectPaymentInput = { reason: null },
  ): Promise<RejectPaymentResultDto> {
    return this.store.runTransaction(async (tx) => {
      const initialPayment = await tx.findOwnedPaymentById(userId, paymentId);
      if (!initialPayment) {
        throw DomainError.from(NOT_FOUND, 'Payment not found');
      }

      await tx.lockPlayerForUpdate(initialPayment.payerPlayerId);

      const payment = await tx.findOwnedPaymentById(userId, paymentId);
      if (!payment) {
        throw DomainError.from(NOT_FOUND, 'Payment not found');
      }

      const share = payment.claimShareId
        ? await tx.findShareWithSessionById(payment.claimShareId)
        : null;

      if (payment.verificationStatus === 'REJECTED') {
        return {
          paymentId: payment.id,
          groupId: payment.groupId,
          sessionId: share?.sessionId ?? null,
          verificationStatus: 'REJECTED',
          rejectedReason: payment.rejectedReason,
          shareId: share?.id ?? payment.claimShareId,
          shareStatus: share?.status ?? null,
          alreadyProcessed: true,
        };
      }

      if (payment.verificationStatus !== 'PENDING') {
        throw DomainError.from(UNPROCESSABLE_ENTITY, 'Only pending claims can be rejected');
      }

      const now = this.nowProvider();
      const rejectedReason = input.reason ?? null;

      await tx.updatePaymentRejected(payment.id, { rejectedReason });

      let nextShareStatus: ShareStatus | null = share?.status ?? null;
      if (share) {
        const hasOtherPending = await tx.hasPendingClaimForShare(share.id, payment.id);
        nextShareStatus = deriveShareStatus({
          sharePaise: share.sharePaise,
          creditAppliedPaise: share.creditAppliedPaise,
          paidPaise: share.paidPaise,
          isOrganizer: share.isOrganizer,
          hasPendingClaim: hasOtherPending,
        });
        await tx.updateShareStatus(share.id, nextShareStatus, now);
      }

      return {
        paymentId: payment.id,
        groupId: payment.groupId,
        sessionId: share?.sessionId ?? null,
        verificationStatus: 'REJECTED',
        rejectedReason,
        shareId: share?.id ?? payment.claimShareId,
        shareStatus: nextShareStatus,
        alreadyProcessed: false,
      };
    });
  }

  /**
   * Transactionally records an organizer-verified direct payment (`CASH` or `UPI`) with an
   * editable `receivedAt` timestamp, allocating to the specified `sessionShareId` or the
   * player's oldest open share in the group and holding any surplus as a `CREDIT` allocation.
   */
  async recordDirectPayment(
    userId: string,
    playerId: string,
    input: RecordDirectPaymentInput,
  ): Promise<RecordPaymentResultDto> {
    return this.store.runTransaction(async (tx) => {
      const player = await tx.lockOwnedPlayerForUpdate(userId, playerId);
      if (!player) {
        throw DomainError.from(NOT_FOUND, 'Player not found');
      }

      if (player.isOrganizer) {
        throw DomainError.from(
          UNPROCESSABLE_ENTITY,
          'Cannot record payments for the organizer self-share',
        );
      }

      const existingByKey = await tx.findPaymentByIdempotencyKey(input.idempotencyKey);
      if (existingByKey) {
        if (
          existingByKey.payerPlayerId !== player.id ||
          existingByKey.groupId !== player.groupId ||
          existingByKey.source !== 'ORGANIZER'
        ) {
          throw DomainError.from(
            CONFLICT,
            'Idempotency key has already been used for another payment',
          );
        }

        const allocations = await tx.listAllocationsForPayment(existingByKey.id);
        const shareAllocation = allocations.find((a) => a.kind === 'SHARE' && a.sessionShareId);
        const affectedShare = shareAllocation?.sessionShareId
          ? await tx.findShareWithSessionById(shareAllocation.sessionShareId)
          : null;

        const allocatedSharePaise = allocations
          .filter((a) => a.kind === 'SHARE')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);
        const surplusPaise = allocations
          .filter((a) => a.kind === 'CREDIT')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);

        return {
          paymentId: existingByKey.id,
          groupId: existingByKey.groupId,
          payerPlayerId: existingByKey.payerPlayerId,
          amountPaise: existingByKey.amountPaise,
          mode: existingByKey.mode,
          source: 'ORGANIZER',
          verificationStatus: 'APPROVED',
          receivedAt: existingByKey.receivedAt.toISOString(),
          allocatedSharePaise,
          surplusPaise,
          affectedSessionId: affectedShare?.sessionId ?? null,
          affectedSessionStatus: affectedShare?.sessionStatus ?? null,
          allocations,
          created: false,
        };
      }

      let targetShare: ShareWithSessionRecord | null = null;
      if (input.sessionShareId) {
        targetShare = await tx.findPlayerShareInGroup(
          player.id,
          player.groupId,
          input.sessionShareId,
        );
        if (!targetShare) {
          throw DomainError.from(NOT_FOUND, 'Session share not found for this player');
        }
        if (targetShare.sessionStatus === 'DRAFT') {
          throw DomainError.from(
            UNPROCESSABLE_ENTITY,
            'Cannot record a payment against a draft session',
          );
        }
        const currentStatus = deriveShareStatus({
          sharePaise: targetShare.sharePaise,
          creditAppliedPaise: targetShare.creditAppliedPaise,
          paidPaise: targetShare.paidPaise,
          isOrganizer: targetShare.isOrganizer,
        });
        if (targetShare.status === 'SETTLED' || currentStatus === 'SETTLED') {
          throw DomainError.from(UNPROCESSABLE_ENTITY, 'This share is already settled');
        }
      } else {
        targetShare = await tx.findOldestOpenShareForPlayer(player.id, player.groupId);
      }

      const now = this.nowProvider();
      const receivedAt = input.receivedAt ? new Date(input.receivedAt) : now;
      const hasPendingClaim = targetShare
        ? await tx.hasPendingClaimForShare(targetShare.id)
        : false;

      const allocationPlan = allocatePayment({
        amountPaise: input.amountPaise,
        payerPlayerId: player.id,
        targetShares: targetShare
          ? [
              {
                shareId: targetShare.id,
                playerId: targetShare.playerId,
                sharePaise: targetShare.sharePaise,
                creditAppliedPaise: targetShare.creditAppliedPaise,
                paidPaise: targetShare.paidPaise,
                isOrganizer: targetShare.isOrganizer,
                hasOtherPendingClaim: hasPendingClaim,
              },
            ]
          : [],
      });

      const createdPayment = await tx.insertOrganizerPayment({
        groupId: player.groupId,
        payerPlayerId: player.id,
        amountPaise: input.amountPaise,
        mode: input.mode,
        receivedAt,
        approvedAt: now,
        approvedBy: userId,
        note: input.note ?? null,
        idempotencyKey: input.idempotencyKey,
      });

      const createdAllocations = await tx.insertAllocations(
        allocationPlan.allocations.map((entry) => ({
          paymentId: createdPayment.id,
          sessionShareId: entry.sessionShareId,
          beneficiaryPlayerId: entry.beneficiaryPlayerId,
          allocatedPaise: entry.allocatedPaise,
          kind: entry.kind,
        })),
      );

      let affectedSessionStatus: SessionStatus | null = targetShare?.sessionStatus ?? null;

      for (const updatedShare of allocationPlan.updatedShares) {
        await tx.updateShareAfterPayment(updatedShare.sessionShareId, {
          paidPaise: updatedShare.newPaidPaise,
          status: updatedShare.nextStatus,
          settledAt: updatedShare.nextStatus === 'SETTLED' ? now : null,
          updatedAt: now,
        });

        if (
          targetShare &&
          updatedShare.nextStatus === 'SETTLED' &&
          targetShare.sessionStatus === 'PUBLISHED'
        ) {
          const allSettled = await tx.areAllSessionSharesSettled(targetShare.sessionId);
          if (allSettled) {
            await tx.markSessionSettled(targetShare.sessionId, now);
            affectedSessionStatus = 'SETTLED';
          }
        }
      }

      return {
        paymentId: createdPayment.id,
        groupId: createdPayment.groupId,
        payerPlayerId: createdPayment.payerPlayerId,
        amountPaise: createdPayment.amountPaise,
        mode: createdPayment.mode,
        source: 'ORGANIZER',
        verificationStatus: 'APPROVED',
        receivedAt: createdPayment.receivedAt.toISOString(),
        allocatedSharePaise: allocationPlan.allocatedSharePaise,
        surplusPaise: allocationPlan.surplusPaise,
        affectedSessionId: targetShare?.sessionId ?? null,
        affectedSessionStatus,
        allocations: createdAllocations,
        created: true,
      };
    });
  }
}

export const paymentLedgerService = new PaymentLedgerService();
