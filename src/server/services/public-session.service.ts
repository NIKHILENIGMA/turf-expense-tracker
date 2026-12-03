import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { CONFLICT, NOT_FOUND, UNPROCESSABLE_ENTITY } from '@/constants/errors';
import type {
  CreatePublicClaimInput,
  PublicClaimResultDto,
  PublicExpenseItemDto,
  PublicPendingClaimDto,
  PublicSessionDto,
  PublicShareDto,
} from '@/contracts/public-session';
import {
  calculateRecoverySummary,
  computeNetDuePaise,
  deriveShareStatus,
} from '@/domain/share-status';
import { type Database, getDb } from '@/server/db/client';
import {
  type ExpenseCategory,
  expenseItems,
  groups,
  type PaymentMode,
  type PaymentVerificationStatus,
  type PlayerTier,
  payments,
  players,
  type ShareStatus,
  sessionShares,
  turfSessions,
  user,
} from '@/server/db/schema';
import { DomainError } from '@/server/errors';

export type PublicSessionHeaderRecord = {
  id: string;
  groupId: string;
  slug: string;
  title: string;
  groupName: string;
  sessionDate: string;
  startTime: string;
  durationMin: number;
  studentWeightBp: number;
  status: 'PUBLISHED' | 'SETTLED';
  totalPaise: number;
  publishedAt: Date | null;
  settledAt: Date | null;
  upiVpa: string | null;
  upiPayeeName: string | null;
  organizerName: string;
};

export type PublicExpenseItemRecord = {
  id: string;
  category: ExpenseCategory;
  label: string;
  unitCostPaise: number;
  quantity: number;
};

export type PublicShareRecord = {
  id: string;
  playerName: string;
  isOrganizer: boolean;
  isGuest: boolean;
  tier: PlayerTier;
  sharePaise: number;
  creditAppliedPaise: number;
  paidPaise: number;
};

export type PendingClaimRecord = {
  id: string;
  claimShareId: string;
  amountPaise: number;
  mode: PaymentMode;
  note: string | null;
  claimedAt: Date | null;
  createdAt: Date;
};

export type ClaimPaymentRecord = {
  id: string;
  claimShareId: string | null;
  amountPaise: number;
  mode: PaymentMode;
  note: string | null;
  verificationStatus: PaymentVerificationStatus;
  claimedAt: Date | null;
  createdAt: Date;
};

export type LockedShareRecord = {
  id: string;
  playerId: string;
  sharePaise: number;
  creditAppliedPaise: number;
  paidPaise: number;
  status: ShareStatus;
  isOrganizer: boolean;
};

export type SubmitPublicClaimOutcome = {
  result: PublicClaimResultDto;
  created: boolean;
};

export interface PublicSessionClaimTxStore {
  findPublishedSessionBySlug(slug: string): Promise<{ id: string; groupId: string } | null>;
  findPaymentByIdempotencyKey(idempotencyKey: string): Promise<ClaimPaymentRecord | null>;
  lockSessionShareForUpdate(sessionId: string, shareId: string): Promise<LockedShareRecord | null>;
  findPendingClaimForShare(shareId: string): Promise<PendingClaimRecord | null>;
  updatePendingClaim(
    claimId: string,
    values: {
      amountPaise: number;
      mode: PaymentMode;
      note: string | null;
      claimedAt: Date;
      receivedAt: Date;
      idempotencyKey: string;
    },
  ): Promise<PendingClaimRecord>;
  insertPendingClaim(values: {
    groupId: string;
    payerPlayerId: string;
    claimShareId: string;
    amountPaise: number;
    mode: PaymentMode;
    note: string | null;
    claimedAt: Date;
    receivedAt: Date;
    idempotencyKey: string;
  }): Promise<PendingClaimRecord>;
  markSharePendingVerification(shareId: string, updatedAt: Date): Promise<void>;
}

export interface PublicSessionStore {
  findPublishedSessionHeaderBySlug(slug: string): Promise<PublicSessionHeaderRecord | null>;
  listExpenseItems(sessionId: string): Promise<PublicExpenseItemRecord[]>;
  listRedactedShares(sessionId: string): Promise<PublicShareRecord[]>;
  listPendingClaimsForShares(shareIds: readonly string[]): Promise<PendingClaimRecord[]>;
  listLatestRejectedReasonsForShares?(shareIds: readonly string[]): Promise<Map<string, string>>;
  runClaimTransaction<T>(fn: (tx: PublicSessionClaimTxStore) => Promise<T>): Promise<T>;
}

type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

function createDrizzleClaimTxStore(tx: DbTransaction): PublicSessionClaimTxStore {
  return {
    async findPublishedSessionBySlug(slug) {
      const [row] = await tx
        .select({
          id: turfSessions.id,
          groupId: turfSessions.groupId,
        })
        .from(turfSessions)
        .innerJoin(groups, eq(turfSessions.groupId, groups.id))
        .where(
          and(
            eq(turfSessions.publicSlug, slug),
            inArray(turfSessions.status, ['PUBLISHED', 'SETTLED']),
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
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          note: payments.note,
          verificationStatus: payments.verificationStatus,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(eq(payments.idempotencyKey, idempotencyKey))
        .limit(1);

      return row ?? null;
    },

    async lockSessionShareForUpdate(sessionId, shareId) {
      const [row] = await tx
        .select({
          id: sessionShares.id,
          playerId: sessionShares.playerId,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
          status: sessionShares.status,
          isOrganizer: players.isOrganizer,
        })
        .from(sessionShares)
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(and(eq(sessionShares.id, shareId), eq(sessionShares.sessionId, sessionId)))
        .for('update', { of: sessionShares })
        .limit(1);

      return row ?? null;
    },

    async findPendingClaimForShare(shareId) {
      const [row] = await tx
        .select({
          id: payments.id,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          note: payments.note,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(and(eq(payments.claimShareId, shareId), eq(payments.verificationStatus, 'PENDING')))
        .limit(1);

      if (!row || !row.claimShareId) {
        return null;
      }

      return {
        ...row,
        claimShareId: row.claimShareId,
      };
    },

    async updatePendingClaim(claimId, values) {
      const [updated] = await tx
        .update(payments)
        .set({
          amountPaise: values.amountPaise,
          mode: values.mode,
          note: values.note,
          claimedAt: values.claimedAt,
          receivedAt: values.receivedAt,
          idempotencyKey: values.idempotencyKey,
        })
        .where(eq(payments.id, claimId))
        .returning({
          id: payments.id,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          note: payments.note,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        });

      if (!updated || !updated.claimShareId) {
        throw DomainError.from(NOT_FOUND, 'Pending claim not found');
      }

      return {
        ...updated,
        claimShareId: updated.claimShareId,
      };
    },

    async insertPendingClaim(values) {
      const [inserted] = await tx
        .insert(payments)
        .values({
          groupId: values.groupId,
          payerPlayerId: values.payerPlayerId,
          claimShareId: values.claimShareId,
          amountPaise: values.amountPaise,
          mode: values.mode,
          source: 'CLAIM',
          verificationStatus: 'PENDING',
          claimedAt: values.claimedAt,
          receivedAt: values.receivedAt,
          note: values.note,
          idempotencyKey: values.idempotencyKey,
        })
        .returning({
          id: payments.id,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          note: payments.note,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        });

      if (!inserted || !inserted.claimShareId) {
        throw DomainError.from(NOT_FOUND, 'Failed to create payment claim');
      }

      return {
        ...inserted,
        claimShareId: inserted.claimShareId,
      };
    },

    async markSharePendingVerification(shareId, updatedAt) {
      await tx
        .update(sessionShares)
        .set({
          status: 'PENDING_VERIFICATION',
          updatedAt,
        })
        .where(eq(sessionShares.id, shareId));
    },
  };
}

function createDrizzlePublicSessionStore(getDatabase: () => Database): PublicSessionStore {
  return {
    async findPublishedSessionHeaderBySlug(slug) {
      const [row] = await getDatabase()
        .select({
          id: turfSessions.id,
          groupId: turfSessions.groupId,
          slug: turfSessions.publicSlug,
          title: turfSessions.title,
          groupName: groups.name,
          sessionDate: turfSessions.sessionDate,
          startTime: turfSessions.startTime,
          durationMin: turfSessions.durationMin,
          studentWeightBp: turfSessions.studentWeightBp,
          status: turfSessions.status,
          totalPaise: turfSessions.totalPaise,
          publishedAt: turfSessions.publishedAt,
          settledAt: turfSessions.settledAt,
          upiVpa: user.upiVpa,
          upiPayeeName: user.upiPayeeName,
          organizerName: user.name,
        })
        .from(turfSessions)
        .innerJoin(groups, eq(turfSessions.groupId, groups.id))
        .innerJoin(user, eq(groups.ownerUserId, user.id))
        .where(
          and(
            eq(turfSessions.publicSlug, slug),
            inArray(turfSessions.status, ['PUBLISHED', 'SETTLED']),
            isNull(groups.archivedAt),
          ),
        )
        .limit(1);

      if (!row || !row.slug || (row.status !== 'PUBLISHED' && row.status !== 'SETTLED')) {
        return null;
      }

      return {
        ...row,
        slug: row.slug,
        status: row.status,
      };
    },

    async listExpenseItems(sessionId) {
      return getDatabase()
        .select({
          id: expenseItems.id,
          category: expenseItems.category,
          label: expenseItems.label,
          unitCostPaise: expenseItems.unitCostPaise,
          quantity: expenseItems.quantity,
        })
        .from(expenseItems)
        .where(eq(expenseItems.sessionId, sessionId))
        .orderBy(asc(expenseItems.createdAt), asc(expenseItems.id));
    },

    async listRedactedShares(sessionId) {
      return getDatabase()
        .select({
          id: sessionShares.id,
          playerName: players.name,
          isOrganizer: players.isOrganizer,
          isGuest: players.isGuest,
          tier: sessionShares.tier,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
        })
        .from(sessionShares)
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(eq(sessionShares.sessionId, sessionId))
        .orderBy(asc(players.name), asc(sessionShares.id));
    },

    async listPendingClaimsForShares(shareIds) {
      if (shareIds.length === 0) {
        return [];
      }

      const rows = await getDatabase()
        .select({
          id: payments.id,
          claimShareId: payments.claimShareId,
          amountPaise: payments.amountPaise,
          mode: payments.mode,
          note: payments.note,
          claimedAt: payments.claimedAt,
          createdAt: payments.createdAt,
        })
        .from(payments)
        .where(
          and(
            inArray(payments.claimShareId, [...shareIds]),
            eq(payments.verificationStatus, 'PENDING'),
          ),
        );

      return rows.flatMap((row) =>
        row.claimShareId ? [{ ...row, claimShareId: row.claimShareId }] : [],
      );
    },

    async listLatestRejectedReasonsForShares(shareIds) {
      const reasons = new Map<string, string>();
      if (shareIds.length === 0) {
        return reasons;
      }

      const rows = await getDatabase()
        .select({
          claimShareId: payments.claimShareId,
          rejectedReason: payments.rejectedReason,
        })
        .from(payments)
        .where(
          and(
            inArray(payments.claimShareId, [...shareIds]),
            eq(payments.verificationStatus, 'REJECTED'),
            isNotNull(payments.rejectedReason),
          ),
        )
        .orderBy(desc(payments.createdAt));

      for (const row of rows) {
        if (!row.claimShareId || !row.rejectedReason || reasons.has(row.claimShareId)) {
          continue;
        }
        const trimmed = row.rejectedReason.trim();
        if (trimmed.length > 0) {
          reasons.set(row.claimShareId, trimmed);
        }
      }

      return reasons;
    },

    async runClaimTransaction(fn) {
      return getDatabase().transaction(async (tx) => fn(createDrizzleClaimTxStore(tx)));
    },
  };
}

/**
 * Handles unauthenticated public session reads and idempotent anonymous payment
 * claim submissions scoped strictly to `sessions.public_slug` for `FEAT-03`.
 *
 * Uses a lazy `this.db` getter so importing the singleton is safe during Next.js
 * static builds, and accepts optional DB/clock/store providers for deterministic tests.
 */
export class PublicSessionService {
  private readonly store: PublicSessionStore;

  constructor(
    private readonly dbProvider: () => Database = getDb,
    private readonly nowProvider: () => Date = () => new Date(),
    store?: PublicSessionStore,
  ) {
    this.store = store ?? createDrizzlePublicSessionStore(() => this.db);
  }

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Loads a published or settled session by its unguessable `publicSlug` with
   * strict PII redaction (never exposes player phone, organizer email, `groupId`,
   * or `playerId`). Throws `404 NOT_FOUND` for unknown, draft, or archived sessions.
   */
  async getPublicSessionBySlug(slug: string): Promise<PublicSessionDto> {
    const header = await this.store.findPublishedSessionHeaderBySlug(slug);
    if (!header) {
      throw DomainError.from(NOT_FOUND, 'Session not found');
    }

    const [itemRows, shareRows] = await Promise.all([
      this.store.listExpenseItems(header.id),
      this.store.listRedactedShares(header.id),
    ]);

    const shareIds = shareRows.map((share) => share.id);
    const [pendingClaims, rejectedReasonByShareId] = await Promise.all([
      this.store.listPendingClaimsForShares(shareIds),
      this.store.listLatestRejectedReasonsForShares
        ? this.store.listLatestRejectedReasonsForShares(shareIds)
        : Promise.resolve(new Map<string, string>()),
    ]);
    const pendingClaimByShareId = new Map<string, PublicPendingClaimDto>();
    for (const claim of pendingClaims) {
      pendingClaimByShareId.set(claim.claimShareId, {
        id: claim.id,
        amountPaise: claim.amountPaise,
        mode: claim.mode,
        note: claim.note,
        claimedAt: (claim.claimedAt ?? claim.createdAt).toISOString(),
      });
    }

    const items: PublicExpenseItemDto[] = itemRows.map((item) => ({
      id: item.id,
      category: item.category,
      label: item.label,
      unitCostPaise: item.unitCostPaise,
      quantity: item.quantity,
      lineTotalPaise: item.unitCostPaise * item.quantity,
    }));

    const shares: PublicShareDto[] = [...shareRows]
      .sort((a, b) => a.playerName.localeCompare(b.playerName))
      .map((share) => {
        const pendingClaim = pendingClaimByShareId.get(share.id) ?? null;
        const netDuePaise = computeNetDuePaise({
          sharePaise: share.sharePaise,
          creditAppliedPaise: share.creditAppliedPaise,
          paidPaise: share.paidPaise,
          isOrganizer: share.isOrganizer,
        });
        const status = deriveShareStatus({
          sharePaise: share.sharePaise,
          creditAppliedPaise: share.creditAppliedPaise,
          paidPaise: share.paidPaise,
          isOrganizer: share.isOrganizer,
          hasPendingClaim: pendingClaim !== null,
        });

        const lastRejectedReason =
          status === 'UNPAID' || status === 'PARTIAL'
            ? (rejectedReasonByShareId.get(share.id) ?? null)
            : null;

        return {
          id: share.id,
          playerName: share.playerName,
          isOrganizer: share.isOrganizer,
          isGuest: share.isGuest,
          tier: share.tier,
          sharePaise: share.sharePaise,
          creditAppliedPaise: share.creditAppliedPaise,
          paidPaise: share.paidPaise,
          netDuePaise,
          status,
          pendingClaim,
          lastRejectedReason,
        };
      });

    const recovery = calculateRecoverySummary(
      shares.map((share) => ({
        sharePaise: share.sharePaise,
        creditAppliedPaise: share.creditAppliedPaise,
        paidPaise: share.paidPaise,
        isOrganizer: share.isOrganizer,
        pendingClaimPaise: share.pendingClaim?.amountPaise ?? 0,
      })),
      header.totalPaise,
    );

    const trimmedPayeeName = header.upiPayeeName?.trim();
    const payeeName =
      trimmedPayeeName && trimmedPayeeName.length > 0 ? trimmedPayeeName : header.organizerName;

    return {
      slug: header.slug,
      title: header.title,
      groupName: header.groupName,
      sessionDate: header.sessionDate,
      startTime: header.startTime,
      durationMin: header.durationMin,
      studentWeightBp: header.studentWeightBp,
      status: header.status,
      totalPaise: header.totalPaise,
      publishedAt: header.publishedAt ? header.publishedAt.toISOString() : null,
      settledAt: header.settledAt ? header.settledAt.toISOString() : null,
      payee: {
        upiVpa: header.upiVpa,
        payeeName,
      },
      items,
      shares,
      recovery,
    };
  }

  /**
   * Transactionally submits or updates an anonymous `"I've Paid"` payment claim:
   * - Validates that the session exists and is `PUBLISHED` or `SETTLED` (`404`).
   * - Handles exact `idempotencyKey` retries (`200` idempotent replay on same share,
   *   `409 CONFLICT` if reused for a different share or already processed).
   * - Locks the target `session_shares` row `FOR UPDATE` (`404` if not in session).
   * - Rejects claims on already-`SETTLED` or organizer self-shares (`422`).
   * - Replace-merges an existing `PENDING` claim on the same share (`merged: true`,
   *   `created: false`) or inserts a new `CLAIM`/`PENDING` payment (`merged: false`,
   *   `created: true`), transitioning `session_shares.status` to `PENDING_VERIFICATION`.
   */
  async submitPublicClaim(
    slug: string,
    input: CreatePublicClaimInput,
  ): Promise<SubmitPublicClaimOutcome> {
    return this.store.runClaimTransaction(async (tx) => {
      const session = await tx.findPublishedSessionBySlug(slug);
      if (!session) {
        throw DomainError.from(NOT_FOUND, 'Session not found');
      }

      const existingByKey = await tx.findPaymentByIdempotencyKey(input.idempotencyKey);
      if (existingByKey) {
        if (existingByKey.claimShareId !== input.shareId) {
          throw DomainError.from(
            CONFLICT,
            'Idempotency key has already been used for another share',
          );
        }

        if (existingByKey.verificationStatus !== 'PENDING') {
          throw DomainError.from(CONFLICT, 'This payment claim has already been processed');
        }

        return {
          result: {
            claimId: existingByKey.id,
            shareId: input.shareId,
            amountPaise: existingByKey.amountPaise,
            mode: existingByKey.mode,
            note: existingByKey.note,
            verificationStatus: 'PENDING',
            shareStatus: 'PENDING_VERIFICATION',
            claimedAt: (existingByKey.claimedAt ?? existingByKey.createdAt).toISOString(),
            merged: false,
          },
          created: false,
        };
      }

      const lockedShare = await tx.lockSessionShareForUpdate(session.id, input.shareId);
      if (!lockedShare) {
        throw DomainError.from(NOT_FOUND, 'Attendee share not found in this session');
      }

      const effectiveStatus = deriveShareStatus({
        sharePaise: lockedShare.sharePaise,
        creditAppliedPaise: lockedShare.creditAppliedPaise,
        paidPaise: lockedShare.paidPaise,
        isOrganizer: lockedShare.isOrganizer,
      });

      if (
        lockedShare.isOrganizer ||
        lockedShare.status === 'SETTLED' ||
        effectiveStatus === 'SETTLED'
      ) {
        throw DomainError.from(UNPROCESSABLE_ENTITY, 'This share is already settled');
      }

      const now = this.nowProvider();
      const note = input.note ?? null;
      const existingPending = await tx.findPendingClaimForShare(lockedShare.id);

      if (existingPending) {
        const updated = await tx.updatePendingClaim(existingPending.id, {
          amountPaise: input.amountPaise,
          mode: input.mode,
          note,
          claimedAt: now,
          receivedAt: now,
          idempotencyKey: input.idempotencyKey,
        });

        await tx.markSharePendingVerification(lockedShare.id, now);

        return {
          result: {
            claimId: updated.id,
            shareId: lockedShare.id,
            amountPaise: updated.amountPaise,
            mode: updated.mode,
            note: updated.note,
            verificationStatus: 'PENDING',
            shareStatus: 'PENDING_VERIFICATION',
            claimedAt: (updated.claimedAt ?? now).toISOString(),
            merged: true,
          },
          created: false,
        };
      }

      const inserted = await tx.insertPendingClaim({
        groupId: session.groupId,
        payerPlayerId: lockedShare.playerId,
        claimShareId: lockedShare.id,
        amountPaise: input.amountPaise,
        mode: input.mode,
        note,
        claimedAt: now,
        receivedAt: now,
        idempotencyKey: input.idempotencyKey,
      });

      await tx.markSharePendingVerification(lockedShare.id, now);

      return {
        result: {
          claimId: inserted.id,
          shareId: lockedShare.id,
          amountPaise: inserted.amountPaise,
          mode: inserted.mode,
          note: inserted.note,
          verificationStatus: 'PENDING',
          shareStatus: 'PENDING_VERIFICATION',
          claimedAt: (inserted.claimedAt ?? now).toISOString(),
          merged: false,
        },
        created: true,
      };
    });
  }
}

export const publicSessionService = new PublicSessionService();
