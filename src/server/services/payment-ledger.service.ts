import 'server-only';
import { and, asc, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  CONFLICT,
  INTERNAL_SERVER_ERROR,
  NOT_FOUND,
  UNPROCESSABLE_ENTITY,
} from '@/constants/errors';
import type {
  PlayerLedgerAllocationDto,
  PlayerLedgerCreditTxDto,
  PlayerLedgerDto,
  PlayerLedgerPaymentDto,
  PlayerLedgerPlayerDto,
  PlayerLedgerShareDto,
} from '@/contracts/ledger';
import type {
  ApprovePaymentInput,
  ApprovePaymentResultDto,
  PaymentAllocationDto,
  RecordDirectPaymentInput,
  RecordPaymentResultDto,
  RejectPaymentInput,
  RejectPaymentResultDto,
  ReversePaymentInput,
  ReversePaymentResultDto,
  VerificationQueueDto,
  VerificationQueueItemDto,
} from '@/contracts/payments';
import {
  allocatePayment,
  orderSharesForHybridFifo,
  planPaymentReversal,
  ReversalError,
} from '@/domain/allocation';
import { computeNetDuePaise, deriveShareStatus } from '@/domain/share-status';
import { type Database, getDb } from '@/server/db/client';
import {
  type CreditTransactionReason,
  creditTransactions,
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
  reversesPaymentId?: string | null;
  note: string | null;
  idempotencyKey: string | null;
};

export type ShareWithSessionRecord = {
  id: string;
  sessionId: string;
  sessionStatus: SessionStatus;
  sessionDate?: string;
  createdAt?: Date;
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
  creditBalancePaise?: number;
};

export type PlayerLedgerRawData = {
  player: PlayerLedgerPlayerDto & { creditBalancePaise: number };
  shares: Array<Omit<PlayerLedgerShareDto, 'netDuePaise'>>;
  payments: Array<Omit<PlayerLedgerPaymentDto, 'canReverse'>>;
  creditTransactions: PlayerLedgerCreditTxDto[];
};

export interface PaymentLedgerTxStore {
  findOwnedPaymentById(userId: string, paymentId: string): Promise<OwnedPaymentRecord | null>;
  findPaymentByIdempotencyKey(idempotencyKey: string): Promise<OwnedPaymentRecord | null>;
  lockPlayerForUpdate(playerId: string): Promise<void>;
  lockOwnedPlayerForUpdate(
    userId: string,
    playerId: string,
  ): Promise<LockedOwnedPlayerRecord | null>;
  getPlayerCreditBalance?(playerId: string): Promise<number>;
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
  listOpenSharesForPlayerInGroup?(
    playerId: string,
    groupId: string,
  ): Promise<ShareWithSessionRecord[]>;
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
  updatePaymentReversed?(paymentId: string): Promise<void>;
  findReversalForPayment?(reversedPaymentId: string): Promise<OwnedPaymentRecord | null>;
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
  insertReversalPayment?(values: {
    groupId: string;
    payerPlayerId: string;
    amountPaise: number;
    mode: PaymentMode;
    reversesPaymentId: string;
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
  insertCreditTransaction?(values: {
    playerId: string;
    deltaPaise: number;
    reason: CreditTransactionReason;
    paymentId: string | null;
    sessionShareId: string | null;
    createdBy: string | null;
  }): Promise<void>;
  updatePlayerCreditBalance?(
    playerId: string,
    newCreditBalancePaise: number,
    updatedAt: Date,
  ): Promise<void>;
  updateShareAfterPayment(
    shareId: string,
    values: { paidPaise: number; status: ShareStatus; settledAt: Date | null; updatedAt: Date },
  ): Promise<void>;
  updateShareStatus(shareId: string, status: ShareStatus, updatedAt: Date): Promise<void>;
  areAllSessionSharesSettled(sessionId: string): Promise<boolean>;
  markSessionSettled(sessionId: string, settledAt: Date): Promise<void>;
  markSessionPublished?(sessionId: string, updatedAt: Date): Promise<void>;
}

export interface PaymentLedgerStore {
  findOwnedGroup(userId: string, groupId: string): Promise<OwnedGroupRecord | null>;
  listPendingGroupClaims(groupId: string): Promise<QueueClaimRowRecord[]>;
  loadPlayerLedger?(userId: string, playerId: string): Promise<PlayerLedgerRawData | null>;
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
          reversesPaymentId: payments.reversesPaymentId,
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
          reversesPaymentId: payments.reversesPaymentId,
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
          creditBalancePaise: players.creditBalancePaise,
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

    async getPlayerCreditBalance(playerId) {
      const [row] = await tx
        .select({ creditBalancePaise: players.creditBalancePaise })
        .from(players)
        .where(eq(players.id, playerId))
        .limit(1);

      return row?.creditBalancePaise ?? 0;
    },

    async findShareWithSessionById(shareId) {
      const [row] = await tx
        .select({
          id: sessionShares.id,
          sessionId: sessionShares.sessionId,
          sessionStatus: turfSessions.status,
          sessionDate: turfSessions.sessionDate,
          createdAt: sessionShares.createdAt,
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
          sessionDate: turfSessions.sessionDate,
          createdAt: sessionShares.createdAt,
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
      const openShares = await this.listOpenSharesForPlayerInGroup?.(playerId, groupId);
      return openShares?.[0] ?? null;
    },

    async listOpenSharesForPlayerInGroup(playerId, groupId) {
      const rows = await tx
        .select({
          id: sessionShares.id,
          sessionId: sessionShares.sessionId,
          sessionStatus: turfSessions.status,
          sessionDate: turfSessions.sessionDate,
          createdAt: sessionShares.createdAt,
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

      return rows.filter(
        (row) =>
          !row.isOrganizer &&
          computeNetDuePaise({
            sharePaise: row.sharePaise,
            creditAppliedPaise: row.creditAppliedPaise,
            paidPaise: row.paidPaise,
            isOrganizer: false,
          }) > 0,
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

    async updatePaymentReversed(paymentId) {
      await tx
        .update(payments)
        .set({
          verificationStatus: 'REVERSED',
        })
        .where(eq(payments.id, paymentId));
    },

    async findReversalForPayment(reversedPaymentId) {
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
          reversesPaymentId: payments.reversesPaymentId,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        })
        .from(payments)
        .where(
          and(eq(payments.source, 'REVERSAL'), eq(payments.reversesPaymentId, reversedPaymentId)),
        )
        .limit(1);

      return row ?? null;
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
          reversesPaymentId: payments.reversesPaymentId,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        });

      if (!inserted) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to record direct payment');
      }

      return inserted;
    },

    async insertReversalPayment(values) {
      const [inserted] = await tx
        .insert(payments)
        .values({
          groupId: values.groupId,
          payerPlayerId: values.payerPlayerId,
          claimShareId: null,
          amountPaise: values.amountPaise,
          mode: values.mode,
          source: 'REVERSAL',
          verificationStatus: 'APPROVED',
          claimedAt: null,
          receivedAt: values.receivedAt,
          approvedAt: values.approvedAt,
          approvedBy: values.approvedBy,
          reversesPaymentId: values.reversesPaymentId,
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
          reversesPaymentId: payments.reversesPaymentId,
          note: payments.note,
          idempotencyKey: payments.idempotencyKey,
        });

      if (!inserted) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to create reversal payment');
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

    async insertCreditTransaction(values) {
      await tx.insert(creditTransactions).values({
        playerId: values.playerId,
        deltaPaise: values.deltaPaise,
        reason: values.reason,
        paymentId: values.paymentId,
        sessionShareId: values.sessionShareId,
        createdBy: values.createdBy,
      });
    },

    async updatePlayerCreditBalance(playerId, newCreditBalancePaise, updatedAt) {
      await tx
        .update(players)
        .set({
          creditBalancePaise: newCreditBalancePaise,
          updatedAt,
        })
        .where(eq(players.id, playerId));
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

    async markSessionPublished(sessionId, updatedAt) {
      await tx
        .update(turfSessions)
        .set({
          status: 'PUBLISHED',
          settledAt: null,
          updatedAt,
        })
        .where(and(eq(turfSessions.id, sessionId), eq(turfSessions.status, 'SETTLED')));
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
      return getDatabase()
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
    },

    async loadPlayerLedger(userId, playerId) {
      const db = getDatabase();
      const [playerRow] = await db
        .select({
          id: players.id,
          groupId: players.groupId,
          groupName: groups.name,
          name: players.name,
          phone: players.phone,
          defaultTier: players.defaultTier,
          isOrganizer: players.isOrganizer,
          creditBalancePaise: players.creditBalancePaise,
        })
        .from(players)
        .innerJoin(groups, eq(players.groupId, groups.id))
        .where(
          and(eq(players.id, playerId), eq(groups.ownerUserId, userId), isNull(groups.archivedAt)),
        )
        .limit(1);

      if (!playerRow) {
        return null;
      }

      const [shareRows, paymentRows, creditRows] = await Promise.all([
        db
          .select({
            shareId: sessionShares.id,
            sessionId: turfSessions.id,
            sessionTitle: turfSessions.title,
            sessionDate: turfSessions.sessionDate,
            sessionStatus: turfSessions.status,
            tier: sessionShares.tier,
            sharePaise: sessionShares.sharePaise,
            creditAppliedPaise: sessionShares.creditAppliedPaise,
            paidPaise: sessionShares.paidPaise,
            status: sessionShares.status,
          })
          .from(sessionShares)
          .innerJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
          .where(
            and(
              eq(sessionShares.playerId, playerRow.id),
              inArray(turfSessions.status, ['PUBLISHED', 'SETTLED']),
            ),
          )
          .orderBy(desc(turfSessions.sessionDate), desc(sessionShares.createdAt)),
        db
          .select({
            id: payments.id,
            amountPaise: payments.amountPaise,
            mode: payments.mode,
            source: payments.source,
            verificationStatus: payments.verificationStatus,
            receivedAt: payments.receivedAt,
            approvedAt: payments.approvedAt,
            rejectedReason: payments.rejectedReason,
            reversesPaymentId: payments.reversesPaymentId,
            note: payments.note,
          })
          .from(payments)
          .where(eq(payments.payerPlayerId, playerRow.id))
          .orderBy(desc(payments.receivedAt), desc(payments.createdAt)),
        db
          .select({
            id: creditTransactions.id,
            deltaPaise: creditTransactions.deltaPaise,
            reason: creditTransactions.reason,
            paymentId: creditTransactions.paymentId,
            sessionShareId: creditTransactions.sessionShareId,
            sessionTitle: turfSessions.title,
            createdAt: creditTransactions.createdAt,
          })
          .from(creditTransactions)
          .leftJoin(sessionShares, eq(creditTransactions.sessionShareId, sessionShares.id))
          .leftJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
          .where(eq(creditTransactions.playerId, playerRow.id))
          .orderBy(desc(creditTransactions.createdAt), desc(creditTransactions.id)),
      ]);

      const paymentIds = paymentRows.map((p) => p.id);
      const allocsByPaymentId = new Map<string, PlayerLedgerAllocationDto[]>();
      if (paymentIds.length > 0) {
        const allocRows = await db
          .select({
            id: paymentAllocations.id,
            paymentId: paymentAllocations.paymentId,
            kind: paymentAllocations.kind,
            allocatedPaise: paymentAllocations.allocatedPaise,
            sessionShareId: paymentAllocations.sessionShareId,
            sessionId: turfSessions.id,
            sessionTitle: turfSessions.title,
            sessionDate: turfSessions.sessionDate,
          })
          .from(paymentAllocations)
          .leftJoin(sessionShares, eq(paymentAllocations.sessionShareId, sessionShares.id))
          .leftJoin(turfSessions, eq(sessionShares.sessionId, turfSessions.id))
          .where(inArray(paymentAllocations.paymentId, paymentIds))
          .orderBy(asc(paymentAllocations.createdAt), asc(paymentAllocations.id));

        for (const row of allocRows) {
          const list = allocsByPaymentId.get(row.paymentId) ?? [];
          list.push({
            id: row.id,
            kind: row.kind,
            allocatedPaise: row.allocatedPaise,
            sessionShareId: row.sessionShareId,
            sessionId: row.sessionId,
            sessionTitle: row.sessionTitle,
            sessionDate: row.sessionDate,
          });
          allocsByPaymentId.set(row.paymentId, list);
        }
      }

      return {
        player: playerRow,
        shares: shareRows,
        payments: paymentRows.map((p) => ({
          id: p.id,
          amountPaise: p.amountPaise,
          mode: p.mode,
          source: p.source,
          verificationStatus: p.verificationStatus,
          receivedAt: p.receivedAt.toISOString(),
          approvedAt: p.approvedAt ? p.approvedAt.toISOString() : null,
          rejectedReason: p.rejectedReason,
          reversesPaymentId: p.reversesPaymentId,
          note: p.note,
          allocations: allocsByPaymentId.get(p.id) ?? [],
        })),
        creditTransactions: creditRows.map((c) => ({
          id: c.id,
          deltaPaise: c.deltaPaise,
          reason: c.reason,
          paymentId: c.paymentId,
          sessionShareId: c.sessionShareId,
          sessionTitle: c.sessionTitle,
          createdAt: c.createdAt.toISOString(),
        })),
      };
    },

    async runTransaction(fn) {
      return getDatabase().transaction(async (tx) => fn(createDrizzleTxStore(tx)));
    },
  };
}

/**
 * Handles organizer verification queue reads, hybrid cross-session FIFO claim approval
 * and direct payment recording, credit wallet surplus/application accounting, compensating
 * reversals, and per-player ledger assembly (`FEAT-04` + `FEAT-05`).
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
   * Loads a single organizer-owned player's complete ledger: summary totals, published/settled
   * session shares, payment history with per-session allocations & `canReverse` eligibility,
   * and append-only credit wallet transactions.
   */
  async getPlayerLedger(userId: string, playerId: string): Promise<PlayerLedgerDto> {
    if (!this.store.loadPlayerLedger) {
      throw DomainError.from(INTERNAL_SERVER_ERROR, 'Player ledger store is not configured');
    }

    const raw = await this.store.loadPlayerLedger(userId, playerId);
    if (!raw) {
      throw DomainError.from(NOT_FOUND, 'Player not found');
    }

    let totalSharesPaise = 0;
    let totalCreditAppliedPaise = 0;
    let totalPaidPaise = 0;
    let totalOutstandingPaise = 0;
    let openShareCount = 0;

    const shares: PlayerLedgerShareDto[] = raw.shares.map((share) => {
      const netDuePaise = computeNetDuePaise({
        sharePaise: share.sharePaise,
        creditAppliedPaise: share.creditAppliedPaise,
        paidPaise: share.paidPaise,
        isOrganizer: raw.player.isOrganizer,
      });

      totalSharesPaise += share.sharePaise;
      totalCreditAppliedPaise += share.creditAppliedPaise;
      totalPaidPaise += share.paidPaise;
      totalOutstandingPaise += netDuePaise;
      if (netDuePaise > 0) {
        openShareCount += 1;
      }

      return {
        ...share,
        netDuePaise,
      };
    });

    const creditBalancePaise = raw.player.creditBalancePaise;
    const paymentsList: PlayerLedgerPaymentDto[] = raw.payments.map((payment) => {
      const surplusAllocated = payment.allocations
        .filter((a) => a.kind === 'CREDIT')
        .reduce((sum, a) => sum + a.allocatedPaise, 0);
      const canReverse =
        payment.verificationStatus === 'APPROVED' &&
        payment.source !== 'REVERSAL' &&
        surplusAllocated <= creditBalancePaise;

      return {
        ...payment,
        canReverse,
      };
    });

    return {
      player: {
        id: raw.player.id,
        groupId: raw.player.groupId,
        groupName: raw.player.groupName,
        name: raw.player.name,
        phone: raw.player.phone,
        defaultTier: raw.player.defaultTier,
        isOrganizer: raw.player.isOrganizer,
      },
      summary: {
        totalSharesPaise,
        totalCreditAppliedPaise,
        totalPaidPaise,
        totalOutstandingPaise,
        creditBalancePaise,
        openShareCount,
      },
      shares,
      payments: paymentsList,
      creditTransactions: raw.creditTransactions,
    };
  }

  /**
   * Transactionally approves a `PENDING` payment claim (with an optional organizer-edited
   * `amountPaise`) under a `players FOR UPDATE` row lock using hybrid FIFO:
   * covers `claimShareId` first, spills any extra FIFO across the player's oldest open shares
   * in the group, credits any leftover to `credit_transactions` (`SURPLUS`) + `credit_balance_paise`,
   * and auto-settles every session whose shares are now all `SETTLED`.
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

      const currentCredit = tx.getPlayerCreditBalance
        ? await tx.getPlayerCreditBalance(payment.payerPlayerId)
        : 0;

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
          affectedSessionIds: share ? [share.sessionId] : [],
          settledSessionIds: share?.sessionStatus === 'SETTLED' ? [share.sessionId] : [],
          newCreditBalancePaise: currentCredit,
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

      const openShares = tx.listOpenSharesForPlayerInGroup
        ? await tx.listOpenSharesForPlayerInGroup(payment.payerPlayerId, payment.groupId)
        : claimShare
          ? [claimShare]
          : [];

      const shareById = new Map<string, ShareWithSessionRecord>();
      for (const s of openShares) {
        shareById.set(s.id, s);
      }
      if (claimShare && !shareById.has(claimShare.id)) {
        shareById.set(claimShare.id, claimShare);
      }

      const orderedShares = orderSharesForHybridFifo(
        [...shareById.values()].map((s) => ({
          ...s,
          shareId: s.id,
          sessionDate: s.sessionDate ?? '9999-12-31',
          createdAtIso: (s.createdAt ?? now).toISOString(),
        })),
        payment.claimShareId,
      );

      const pendingChecks = await Promise.all(
        orderedShares.map(
          async (s) => [s.id, await tx.hasPendingClaimForShare(s.id, payment.id)] as const,
        ),
      );
      const otherPendingByShareId = new Map(pendingChecks);

      const allocationPlan = allocatePayment({
        amountPaise: finalAmountPaise,
        payerPlayerId: payment.payerPlayerId,
        targetShares: orderedShares.map((s) => ({
          shareId: s.id,
          playerId: s.playerId,
          sharePaise: s.sharePaise,
          creditAppliedPaise: s.creditAppliedPaise,
          paidPaise: s.paidPaise,
          isOrganizer: s.isOrganizer,
          hasOtherPendingClaim: otherPendingByShareId.get(s.id) ?? false,
        })),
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

      let newCreditBalancePaise = currentCredit;
      if (allocationPlan.surplusPaise > 0) {
        newCreditBalancePaise = currentCredit + allocationPlan.surplusPaise;
        if (tx.insertCreditTransaction) {
          await tx.insertCreditTransaction({
            playerId: payment.payerPlayerId,
            deltaPaise: allocationPlan.surplusPaise,
            reason: 'SURPLUS',
            paymentId: payment.id,
            sessionShareId: null,
            createdBy: userId,
          });
        }
        if (tx.updatePlayerCreditBalance) {
          await tx.updatePlayerCreditBalance(payment.payerPlayerId, newCreditBalancePaise, now);
        }
      }

      let claimShareNextStatus: ShareStatus | null = claimShare?.status ?? null;
      const affectedSessionIdsSet = new Set<string>();
      const settledSessionIdsSet = new Set<string>();

      for (const updatedShare of allocationPlan.updatedShares) {
        await tx.updateShareAfterPayment(updatedShare.sessionShareId, {
          paidPaise: updatedShare.newPaidPaise,
          status: updatedShare.nextStatus,
          settledAt: updatedShare.nextStatus === 'SETTLED' ? now : null,
          updatedAt: now,
        });

        const meta = shareById.get(updatedShare.sessionShareId);
        if (meta) {
          affectedSessionIdsSet.add(meta.sessionId);
          if (updatedShare.sessionShareId === claimShare?.id) {
            claimShareNextStatus = updatedShare.nextStatus;
          }
          if (updatedShare.nextStatus === 'SETTLED' && meta.sessionStatus === 'PUBLISHED') {
            const allSettled = await tx.areAllSessionSharesSettled(meta.sessionId);
            if (allSettled) {
              await tx.markSessionSettled(meta.sessionId, now);
              settledSessionIdsSet.add(meta.sessionId);
            }
          }
        }
      }

      if (
        claimShare &&
        !allocationPlan.updatedShares.some((u) => u.sessionShareId === claimShare.id)
      ) {
        const recomputed = deriveShareStatus({
          sharePaise: claimShare.sharePaise,
          creditAppliedPaise: claimShare.creditAppliedPaise,
          paidPaise: claimShare.paidPaise,
          isOrganizer: claimShare.isOrganizer,
          hasPendingClaim: otherPendingByShareId.get(claimShare.id) ?? false,
        });
        await tx.updateShareStatus(claimShare.id, recomputed, now);
        claimShareNextStatus = recomputed;
      }

      const claimSessionStatus: SessionStatus | null = claimShare
        ? settledSessionIdsSet.has(claimShare.sessionId)
          ? 'SETTLED'
          : claimShare.sessionStatus
        : null;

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
        shareStatus: claimShareNextStatus,
        sessionStatus: claimSessionStatus,
        allocatedSharePaise: allocationPlan.allocatedSharePaise,
        surplusPaise: allocationPlan.surplusPaise,
        allocations: createdAllocations,
        affectedSessionIds: [...affectedSessionIdsSet],
        settledSessionIds: [...settledSessionIdsSet],
        newCreditBalancePaise,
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
   * editable `receivedAt` timestamp using hybrid FIFO (targeted `sessionShareId` first if
   * provided, otherwise pure oldest-first across all open shares) and deposits any leftover
   * surplus into the player's credit wallet (`credit_transactions` + `credit_balance_paise`).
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

      const currentCredit =
        player.creditBalancePaise ??
        (tx.getPlayerCreditBalance ? await tx.getPlayerCreditBalance(player.id) : 0);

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
          affectedSessionIds: affectedShare ? [affectedShare.sessionId] : [],
          settledSessionIds:
            affectedShare?.sessionStatus === 'SETTLED' ? [affectedShare.sessionId] : [],
          newCreditBalancePaise: currentCredit,
          created: false,
        };
      }

      let explicitTargetShare: ShareWithSessionRecord | null = null;
      if (input.sessionShareId) {
        explicitTargetShare = await tx.findPlayerShareInGroup(
          player.id,
          player.groupId,
          input.sessionShareId,
        );
        if (!explicitTargetShare) {
          throw DomainError.from(NOT_FOUND, 'Session share not found for this player');
        }
        if (explicitTargetShare.sessionStatus === 'DRAFT') {
          throw DomainError.from(
            UNPROCESSABLE_ENTITY,
            'Cannot record a payment against a draft session',
          );
        }
        const currentStatus = deriveShareStatus({
          sharePaise: explicitTargetShare.sharePaise,
          creditAppliedPaise: explicitTargetShare.creditAppliedPaise,
          paidPaise: explicitTargetShare.paidPaise,
          isOrganizer: explicitTargetShare.isOrganizer,
        });
        if (explicitTargetShare.status === 'SETTLED' || currentStatus === 'SETTLED') {
          throw DomainError.from(UNPROCESSABLE_ENTITY, 'This share is already settled');
        }
      }

      const now = this.nowProvider();
      const receivedAt = input.receivedAt ? new Date(input.receivedAt) : now;

      const openShares = tx.listOpenSharesForPlayerInGroup
        ? await tx.listOpenSharesForPlayerInGroup(player.id, player.groupId)
        : explicitTargetShare
          ? [explicitTargetShare]
          : await tx
              .findOldestOpenShareForPlayer(player.id, player.groupId)
              .then((s) => (s ? [s] : []));

      const shareById = new Map<string, ShareWithSessionRecord>();
      for (const s of openShares) {
        shareById.set(s.id, s);
      }
      if (explicitTargetShare && !shareById.has(explicitTargetShare.id)) {
        shareById.set(explicitTargetShare.id, explicitTargetShare);
      }

      const orderedShares = orderSharesForHybridFifo(
        [...shareById.values()].map((s) => ({
          ...s,
          shareId: s.id,
          sessionDate: s.sessionDate ?? '9999-12-31',
          createdAtIso: (s.createdAt ?? now).toISOString(),
        })),
        explicitTargetShare?.id ?? null,
      );

      const pendingChecks = await Promise.all(
        orderedShares.map(async (s) => [s.id, await tx.hasPendingClaimForShare(s.id)] as const),
      );
      const pendingByShareId = new Map(pendingChecks);

      const allocationPlan = allocatePayment({
        amountPaise: input.amountPaise,
        payerPlayerId: player.id,
        targetShares: orderedShares.map((s) => ({
          shareId: s.id,
          playerId: s.playerId,
          sharePaise: s.sharePaise,
          creditAppliedPaise: s.creditAppliedPaise,
          paidPaise: s.paidPaise,
          isOrganizer: s.isOrganizer,
          hasOtherPendingClaim: pendingByShareId.get(s.id) ?? false,
        })),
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

      let newCreditBalancePaise = currentCredit;
      if (allocationPlan.surplusPaise > 0) {
        newCreditBalancePaise = currentCredit + allocationPlan.surplusPaise;
        if (tx.insertCreditTransaction) {
          await tx.insertCreditTransaction({
            playerId: player.id,
            deltaPaise: allocationPlan.surplusPaise,
            reason: 'SURPLUS',
            paymentId: createdPayment.id,
            sessionShareId: null,
            createdBy: userId,
          });
        }
        if (tx.updatePlayerCreditBalance) {
          await tx.updatePlayerCreditBalance(player.id, newCreditBalancePaise, now);
        }
      }

      const affectedSessionIdsSet = new Set<string>();
      const settledSessionIdsSet = new Set<string>();

      for (const updatedShare of allocationPlan.updatedShares) {
        await tx.updateShareAfterPayment(updatedShare.sessionShareId, {
          paidPaise: updatedShare.newPaidPaise,
          status: updatedShare.nextStatus,
          settledAt: updatedShare.nextStatus === 'SETTLED' ? now : null,
          updatedAt: now,
        });

        const meta = shareById.get(updatedShare.sessionShareId);
        if (meta) {
          affectedSessionIdsSet.add(meta.sessionId);
          if (updatedShare.nextStatus === 'SETTLED' && meta.sessionStatus === 'PUBLISHED') {
            const allSettled = await tx.areAllSessionSharesSettled(meta.sessionId);
            if (allSettled) {
              await tx.markSessionSettled(meta.sessionId, now);
              settledSessionIdsSet.add(meta.sessionId);
            }
          }
        }
      }

      const affectedSessionIds = [...affectedSessionIdsSet];
      const settledSessionIds = [...settledSessionIdsSet];
      const primarySessionId = explicitTargetShare?.sessionId ?? affectedSessionIds[0] ?? null;
      const primarySessionStatus: SessionStatus | null = primarySessionId
        ? settledSessionIdsSet.has(primarySessionId)
          ? 'SETTLED'
          : (explicitTargetShare?.sessionStatus ?? 'PUBLISHED')
        : null;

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
        affectedSessionId: primarySessionId,
        affectedSessionStatus: primarySessionStatus,
        allocations: createdAllocations,
        affectedSessionIds,
        settledSessionIds,
        newCreditBalancePaise,
        created: true,
      };
    });
  }

  /**
   * Transactionally reverses an `APPROVED` non-reversal payment by inserting a compensating
   * `REVERSAL` payment row (and `REVERSAL` credit transaction if surplus existed), subtracting
   * share `paid_paise`, and reopening `SETTLED` sessions back to `PUBLISHED`. Rejects with `422`
   * if surplus credit was already applied to a newer session (`credit_balance_paise < surplusPaise`).
   */
  async reversePayment(
    userId: string,
    paymentId: string,
    input: ReversePaymentInput,
  ): Promise<ReversePaymentResultDto> {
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

      const currentCredit = tx.getPlayerCreditBalance
        ? await tx.getPlayerCreditBalance(payment.payerPlayerId)
        : 0;

      const existingByKey = await tx.findPaymentByIdempotencyKey(input.idempotencyKey);
      if (existingByKey) {
        if (existingByKey.source === 'REVERSAL' && existingByKey.reversesPaymentId === payment.id) {
          const allocations = await tx.listAllocationsForPayment(payment.id);
          const revertedSharePaise = allocations
            .filter((a) => a.kind === 'SHARE')
            .reduce((sum, a) => sum + a.allocatedPaise, 0);
          const reversedSurplusPaise = allocations
            .filter((a) => a.kind === 'CREDIT')
            .reduce((sum, a) => sum + a.allocatedPaise, 0);

          return {
            reversalPaymentId: existingByKey.id,
            reversedPaymentId: payment.id,
            groupId: payment.groupId,
            payerPlayerId: payment.payerPlayerId,
            amountPaise: payment.amountPaise,
            revertedSharePaise,
            reversedSurplusPaise,
            newCreditBalancePaise: currentCredit,
            reopenedSessionIds: [],
            alreadyReversed: true,
          };
        }

        throw DomainError.from(
          CONFLICT,
          'Idempotency key has already been used for another payment',
        );
      }

      if (payment.verificationStatus === 'REVERSED') {
        const existingReversal = tx.findReversalForPayment
          ? await tx.findReversalForPayment(payment.id)
          : null;
        const allocations = await tx.listAllocationsForPayment(payment.id);
        const revertedSharePaise = allocations
          .filter((a) => a.kind === 'SHARE')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);
        const reversedSurplusPaise = allocations
          .filter((a) => a.kind === 'CREDIT')
          .reduce((sum, a) => sum + a.allocatedPaise, 0);

        return {
          reversalPaymentId: existingReversal?.id ?? payment.id,
          reversedPaymentId: payment.id,
          groupId: payment.groupId,
          payerPlayerId: payment.payerPlayerId,
          amountPaise: payment.amountPaise,
          revertedSharePaise,
          reversedSurplusPaise,
          newCreditBalancePaise: currentCredit,
          reopenedSessionIds: [],
          alreadyReversed: true,
        };
      }

      if (payment.verificationStatus !== 'APPROVED' || payment.source === 'REVERSAL') {
        throw DomainError.from(
          UNPROCESSABLE_ENTITY,
          'Only approved non-reversal payments can be reversed',
        );
      }

      const allocations = await tx.listAllocationsForPayment(payment.id);
      const uniqueShareIds = [
        ...new Set(
          allocations
            .filter((a) => a.kind === 'SHARE' && a.sessionShareId)
            .map((a) => a.sessionShareId as string),
        ),
      ];

      const affectedShares = (
        await Promise.all(
          uniqueShareIds.map(async (shareId) => {
            const share = await tx.findShareWithSessionById(shareId);
            if (!share) return null;
            const hasPendingClaim = await tx.hasPendingClaimForShare(share.id);
            return {
              shareId: share.id,
              sessionId: share.sessionId,
              sessionStatus: share.sessionStatus,
              sharePaise: share.sharePaise,
              creditAppliedPaise: share.creditAppliedPaise,
              paidPaise: share.paidPaise,
              isOrganizer: share.isOrganizer,
              hasPendingClaim,
            };
          }),
        )
      ).filter((s): s is NonNullable<typeof s> => s !== null);

      let plan: ReturnType<typeof planPaymentReversal>;
      try {
        plan = planPaymentReversal({
          paymentAmountPaise: payment.amountPaise,
          currentCreditBalancePaise: currentCredit,
          allocations,
          affectedShares,
        });
      } catch (error) {
        if (error instanceof ReversalError) {
          throw DomainError.from(UNPROCESSABLE_ENTITY, error.message, {
            reversalErrorCode: error.code,
            ...error.details,
          });
        }
        throw error;
      }

      if (!tx.insertReversalPayment || !tx.updatePaymentReversed) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Reversal store methods are not configured');
      }

      const now = this.nowProvider();
      await tx.updatePaymentReversed(payment.id);

      const reversalPayment = await tx.insertReversalPayment({
        groupId: payment.groupId,
        payerPlayerId: payment.payerPlayerId,
        amountPaise: payment.amountPaise,
        mode: payment.mode,
        reversesPaymentId: payment.id,
        receivedAt: now,
        approvedAt: now,
        approvedBy: userId,
        note: input.reason ?? null,
        idempotencyKey: input.idempotencyKey,
      });

      if (plan.reversedSurplusPaise > 0) {
        if (tx.insertCreditTransaction) {
          await tx.insertCreditTransaction({
            playerId: payment.payerPlayerId,
            deltaPaise: plan.creditDeltaPaise,
            reason: 'REVERSAL',
            paymentId: reversalPayment.id,
            sessionShareId: null,
            createdBy: userId,
          });
        }
        if (tx.updatePlayerCreditBalance) {
          await tx.updatePlayerCreditBalance(
            payment.payerPlayerId,
            plan.newCreditBalancePaise,
            now,
          );
        }
      }

      for (const upd of plan.shareUpdates) {
        await tx.updateShareAfterPayment(upd.shareId, {
          paidPaise: upd.newPaidPaise,
          status: upd.nextStatus,
          settledAt: upd.nextStatus === 'SETTLED' ? now : null,
          updatedAt: now,
        });
      }

      for (const sessionId of plan.reopenedSessionIds) {
        if (tx.markSessionPublished) {
          await tx.markSessionPublished(sessionId, now);
        }
      }

      return {
        reversalPaymentId: reversalPayment.id,
        reversedPaymentId: payment.id,
        groupId: payment.groupId,
        payerPlayerId: payment.payerPlayerId,
        amountPaise: payment.amountPaise,
        revertedSharePaise: plan.revertedSharePaise,
        reversedSurplusPaise: plan.reversedSurplusPaise,
        newCreditBalancePaise: plan.newCreditBalancePaise,
        reopenedSessionIds: plan.reopenedSessionIds,
        alreadyReversed: false,
      };
    });
  }
}

export const paymentLedgerService = new PaymentLedgerService();
