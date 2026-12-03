import 'server-only';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import {
  INTERNAL_SERVER_ERROR,
  NOT_FOUND,
  UNPROCESSABLE_ENTITY,
  VALIDATION_ERROR,
} from '@/constants/errors';
import type {
  AttendeeInput,
  CreateSessionInput,
  ExpenseItemDto,
  ExpenseItemInput,
  SessionDetailDto,
  SessionPendingClaimDto,
  SessionShareDto,
  SessionSummaryDto,
  UpdateSessionInput,
} from '@/contracts/sessions';
import { assertPaise } from '@/domain/money';
import { type Database, getDb } from '@/server/db/client';
import {
  expenseItems,
  groups,
  type PlayerTier,
  payments,
  players,
  sessionShares,
  type TurfSession,
  turfSessions,
} from '@/server/db/schema';
import { DomainError } from '@/server/errors';
import { type GroupService, groupService } from '@/server/services/groups.service';

/** Full-share attendee weight in basis points (100% = 10,000 bp). */
export const FULL_WEIGHT_BP = 10_000;

/** Custom-share attendee weight in basis points (fixed paise override, 0 bp). */
export const CUSTOM_WEIGHT_BP = 0;

/**
 * Computes the exact integer-paise line total (`unitCostPaise * quantity`) for a single expense item.
 */
export function calculateExpenseLineTotalPaise(
  item: Pick<ExpenseItemInput, 'unitCostPaise' | 'quantity'>,
): number {
  const unitCost = assertPaise(item.unitCostPaise, 'unitCostPaise');
  if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) {
    throw new RangeError(`quantity must be a positive integer, received: ${item.quantity}`);
  }
  return assertPaise(unitCost * item.quantity, 'lineTotalPaise');
}

/**
 * Computes the exact integer-paise session total (`Σ(unitCostPaise * quantity)`)
 * across all itemized expenses.
 */
export function calculateSessionTotalPaise(
  items: readonly Pick<ExpenseItemInput, 'unitCostPaise' | 'quantity'>[],
): number {
  let total = 0;
  for (const item of items) {
    total = assertPaise(total + calculateExpenseLineTotalPaise(item), 'totalPaise');
  }
  return total;
}

/**
 * Resolves the integer basis-points split weight for an attendee tier in a session.
 */
export function resolveAttendeeWeightBp(tier: PlayerTier, studentWeightBp: number): number {
  switch (tier) {
    case 'FULL':
      return FULL_WEIGHT_BP;
    case 'STUDENT':
      return studentWeightBp;
    case 'CUSTOM':
      return CUSTOM_WEIGHT_BP;
  }
}

type DbTransaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Handles draft turf session lifecycle operations: listing group sessions, creating
 * draft sessions, loading full session details, and transactionally updating draft
 * metadata, itemized expenses, and attendee shares.
 *
 * Uses a lazy `this.db` getter so importing the singleton is safe during Next.js static
 * builds and allows injecting a custom DB provider in tests.
 */
export class SessionService {
  constructor(
    private readonly dbProvider: () => Database = getDb,
    private readonly groups: Pick<GroupService, 'getOwnedGroup'> = groupService,
  ) {}

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Tenant-isolation guard: loads a session only if its parent group is active and
   * owned by `userId`. Throws `404 NOT_FOUND` on mismatch to avoid leaking session IDs.
   */
  async getOwnedSession(userId: string, sessionId: string): Promise<TurfSession> {
    const [row] = await this.db
      .select({ session: turfSessions })
      .from(turfSessions)
      .innerJoin(groups, eq(turfSessions.groupId, groups.id))
      .where(
        and(
          eq(turfSessions.id, sessionId),
          eq(groups.ownerUserId, userId),
          isNull(groups.archivedAt),
        ),
      )
      .limit(1);

    if (!row) {
      throw DomainError.from(NOT_FOUND, 'Session not found');
    }

    return row.session;
  }

  /**
   * Lists all sessions for an organizer-owned group along with each session's attendee
   * count, ordered most recent session date first.
   */
  async listGroupSessions(userId: string, groupId: string): Promise<SessionSummaryDto[]> {
    await this.groups.getOwnedGroup(userId, groupId);

    const rows = await this.db
      .select({
        id: turfSessions.id,
        groupId: turfSessions.groupId,
        title: turfSessions.title,
        sessionDate: turfSessions.sessionDate,
        startTime: turfSessions.startTime,
        durationMin: turfSessions.durationMin,
        studentWeightBp: turfSessions.studentWeightBp,
        status: turfSessions.status,
        publicSlug: turfSessions.publicSlug,
        totalPaise: turfSessions.totalPaise,
        createdAt: turfSessions.createdAt,
        attendeeCount: sql<number>`count(${sessionShares.id})::int`,
      })
      .from(turfSessions)
      .leftJoin(sessionShares, eq(sessionShares.sessionId, turfSessions.id))
      .where(eq(turfSessions.groupId, groupId))
      .groupBy(turfSessions.id)
      .orderBy(desc(turfSessions.sessionDate), desc(turfSessions.createdAt));

    return rows.map((row) => ({
      id: row.id,
      groupId: row.groupId,
      title: row.title,
      sessionDate: row.sessionDate,
      startTime: row.startTime,
      durationMin: row.durationMin,
      studentWeightBp: row.studentWeightBp,
      status: row.status,
      publicSlug: row.publicSlug,
      totalPaise: row.totalPaise,
      attendeeCount: row.attendeeCount,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Creates a new `DRAFT` turf session inside a transaction with optional initial
   * itemized expenses and attendees. Computes `totalPaise` server-side and marks the
   * organizer's own attendee share as `SETTLED`.
   */
  async createDraftSession(
    userId: string,
    groupId: string,
    input: CreateSessionInput,
  ): Promise<SessionDetailDto> {
    const group = await this.groups.getOwnedGroup(userId, groupId);
    const studentWeightBp = input.studentWeightBp ?? group.defaultStudentWeightBp;
    const totalPaise = calculateSessionTotalPaise(input.expenseItems);

    const sessionId = await this.db.transaction(async (tx) => {
      const [created] = await tx
        .insert(turfSessions)
        .values({
          groupId,
          title: input.title.trim(),
          sessionDate: input.sessionDate,
          startTime: input.startTime,
          durationMin: input.durationMin,
          studentWeightBp,
          status: 'DRAFT',
          totalPaise,
        })
        .returning({ id: turfSessions.id });

      if (!created) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to create draft session');
      }

      if (input.expenseItems.length > 0) {
        await tx.insert(expenseItems).values(
          input.expenseItems.map((item) => ({
            sessionId: created.id,
            category: item.category,
            label: item.label.trim(),
            unitCostPaise: item.unitCostPaise,
            quantity: item.quantity,
          })),
        );
      }

      if (input.attendees.length > 0) {
        await this.insertDraftAttendees(tx, groupId, created.id, studentWeightBp, input.attendees);
      }

      return created.id;
    });

    return this.getSessionDetail(userId, sessionId);
  }

  /**
   * Loads a single organizer-owned session with all itemized expenses (including computed
   * `lineTotalPaise`) and attendee share rows (organizer first, then alphabetical by name).
   */
  async getSessionDetail(userId: string, sessionId: string): Promise<SessionDetailDto> {
    const session = await this.getOwnedSession(userId, sessionId);

    const [itemRows, shareRows] = await Promise.all([
      this.db
        .select()
        .from(expenseItems)
        .where(eq(expenseItems.sessionId, session.id))
        .orderBy(asc(expenseItems.createdAt), asc(expenseItems.id)),
      this.db
        .select({
          id: sessionShares.id,
          playerId: sessionShares.playerId,
          playerName: players.name,
          isOrganizer: players.isOrganizer,
          tier: sessionShares.tier,
          weightBp: sessionShares.weightBp,
          customPaise: sessionShares.customPaise,
          sharePaise: sessionShares.sharePaise,
          creditAppliedPaise: sessionShares.creditAppliedPaise,
          paidPaise: sessionShares.paidPaise,
          status: sessionShares.status,
        })
        .from(sessionShares)
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(eq(sessionShares.sessionId, session.id))
        .orderBy(desc(players.isOrganizer), asc(players.name)),
    ]);

    const mappedItems: ExpenseItemDto[] = itemRows.map((item) => ({
      id: item.id,
      category: item.category,
      label: item.label,
      unitCostPaise: item.unitCostPaise,
      quantity: item.quantity,
      lineTotalPaise: calculateExpenseLineTotalPaise(item),
    }));

    const pendingClaimByShareId = new Map<string, SessionPendingClaimDto>();
    const rejectedReasonByShareId = new Map<string, string>();
    if (shareRows.length > 0) {
      const shareIds = shareRows.map((share) => share.id);
      const [pendingRows, rejectedRows] = await Promise.all([
        this.db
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
              inArray(payments.claimShareId, shareIds),
              eq(payments.verificationStatus, 'PENDING'),
            ),
          ),
        this.db
          .select({
            claimShareId: payments.claimShareId,
            rejectedReason: payments.rejectedReason,
          })
          .from(payments)
          .where(
            and(
              inArray(payments.claimShareId, shareIds),
              eq(payments.verificationStatus, 'REJECTED'),
              isNotNull(payments.rejectedReason),
            ),
          )
          .orderBy(desc(payments.createdAt)),
      ]);

      for (const claim of pendingRows) {
        if (!claim.claimShareId) {
          continue;
        }
        pendingClaimByShareId.set(claim.claimShareId, {
          id: claim.id,
          amountPaise: claim.amountPaise,
          mode: claim.mode,
          note: claim.note,
          claimedAt: (claim.claimedAt ?? claim.createdAt).toISOString(),
        });
      }

      for (const row of rejectedRows) {
        if (
          !row.claimShareId ||
          !row.rejectedReason ||
          rejectedReasonByShareId.has(row.claimShareId)
        ) {
          continue;
        }
        const trimmed = row.rejectedReason.trim();
        if (trimmed.length > 0) {
          rejectedReasonByShareId.set(row.claimShareId, trimmed);
        }
      }
    }

    const mappedShares: SessionShareDto[] = shareRows.map((share) => ({
      id: share.id,
      playerId: share.playerId,
      playerName: share.playerName,
      isOrganizer: share.isOrganizer,
      tier: share.tier,
      weightBp: share.weightBp,
      customPaise: share.customPaise,
      sharePaise: share.sharePaise,
      creditAppliedPaise: share.creditAppliedPaise,
      paidPaise: share.paidPaise,
      status: share.status,
      pendingClaim: pendingClaimByShareId.get(share.id) ?? null,
      lastRejectedReason:
        share.status === 'UNPAID' || share.status === 'PARTIAL'
          ? (rejectedReasonByShareId.get(share.id) ?? null)
          : null,
    }));

    return {
      id: session.id,
      groupId: session.groupId,
      title: session.title,
      sessionDate: session.sessionDate,
      startTime: session.startTime,
      durationMin: session.durationMin,
      studentWeightBp: session.studentWeightBp,
      status: session.status,
      publicSlug: session.publicSlug,
      totalPaise: session.totalPaise,
      createdAt: session.createdAt.toISOString(),
      expenseItems: mappedItems,
      shares: mappedShares,
    };
  }

  /**
   * Transactionally updates a `DRAFT` session's metadata and optionally replaces its
   * `expense_items` and/or attendee `session_shares`. Always recomputes `totalPaise`
   * server-side when items change and rejects edits to non-draft sessions with `422`.
   */
  async updateDraftSession(
    userId: string,
    sessionId: string,
    input: UpdateSessionInput,
  ): Promise<SessionDetailDto> {
    const existing = await this.getOwnedSession(userId, sessionId);

    if (existing.status !== 'DRAFT') {
      throw DomainError.from(UNPROCESSABLE_ENTITY, 'Only draft sessions can be edited');
    }

    const nextStudentWeightBp = input.studentWeightBp ?? existing.studentWeightBp;
    const nextTotalPaise =
      input.expenseItems !== undefined
        ? calculateSessionTotalPaise(input.expenseItems)
        : existing.totalPaise;

    await this.db.transaction(async (tx) => {
      const now = new Date();

      if (input.expenseItems !== undefined) {
        await tx.delete(expenseItems).where(eq(expenseItems.sessionId, existing.id));

        if (input.expenseItems.length > 0) {
          await tx.insert(expenseItems).values(
            input.expenseItems.map((item) => ({
              sessionId: existing.id,
              category: item.category,
              label: item.label.trim(),
              unitCostPaise: item.unitCostPaise,
              quantity: item.quantity,
            })),
          );
        }
      }

      if (input.attendees !== undefined) {
        await tx.delete(sessionShares).where(eq(sessionShares.sessionId, existing.id));

        if (input.attendees.length > 0) {
          await this.insertDraftAttendees(
            tx,
            existing.groupId,
            existing.id,
            nextStudentWeightBp,
            input.attendees,
          );
        }
      } else if (nextStudentWeightBp !== existing.studentWeightBp) {
        await tx
          .update(sessionShares)
          .set({
            weightBp: nextStudentWeightBp,
            updatedAt: now,
          })
          .where(and(eq(sessionShares.sessionId, existing.id), eq(sessionShares.tier, 'STUDENT')));
      }

      const [updated] = await tx
        .update(turfSessions)
        .set({
          title: input.title !== undefined ? input.title.trim() : existing.title,
          sessionDate: input.sessionDate ?? existing.sessionDate,
          startTime: input.startTime ?? existing.startTime,
          durationMin: input.durationMin ?? existing.durationMin,
          studentWeightBp: nextStudentWeightBp,
          totalPaise: nextTotalPaise,
          updatedAt: now,
        })
        .where(and(eq(turfSessions.id, existing.id), eq(turfSessions.status, 'DRAFT')))
        .returning({ id: turfSessions.id });

      if (!updated) {
        throw DomainError.from(UNPROCESSABLE_ENTITY, 'Only draft sessions can be edited');
      }
    });

    return this.getSessionDetail(userId, existing.id);
  }

  /**
   * Validates that all attendee IDs are unique active players belonging to `groupId`,
   * carries over custom defaults when needed, resolves split weights, and inserts draft
   * `session_shares` rows (marking the organizer's self-share as `SETTLED`).
   */
  private async insertDraftAttendees(
    tx: DbTransaction,
    groupId: string,
    sessionId: string,
    studentWeightBp: number,
    attendees: readonly AttendeeInput[],
  ): Promise<void> {
    const playerIds = attendees.map((attendee) => attendee.playerId);
    if (new Set(playerIds).size !== playerIds.length) {
      throw DomainError.from(
        VALIDATION_ERROR,
        'Duplicate players are not allowed in the same session',
      );
    }

    const rosterRows = await tx
      .select({
        id: players.id,
        isOrganizer: players.isOrganizer,
        defaultCustomPaise: players.defaultCustomPaise,
      })
      .from(players)
      .where(
        and(
          eq(players.groupId, groupId),
          inArray(players.id, playerIds),
          isNull(players.archivedAt),
        ),
      );

    if (rosterRows.length !== playerIds.length) {
      throw DomainError.from(
        VALIDATION_ERROR,
        'One or more selected attendees do not belong to this group',
      );
    }

    const rosterById = new Map(rosterRows.map((row) => [row.id, row]));
    const now = new Date();

    const shareValues = attendees.map((attendee) => {
      const player = rosterById.get(attendee.playerId);
      if (!player) {
        throw DomainError.from(
          VALIDATION_ERROR,
          'One or more selected attendees do not belong to this group',
        );
      }

      const customPaise =
        attendee.tier === 'CUSTOM' ? (attendee.customPaise ?? player.defaultCustomPaise) : null;

      if (attendee.tier === 'CUSTOM' && (customPaise === null || customPaise <= 0)) {
        throw DomainError.from(
          VALIDATION_ERROR,
          'Custom amount (in paise) must be greater than 0 when tier is CUSTOM',
        );
      }

      return {
        sessionId,
        playerId: attendee.playerId,
        tier: attendee.tier,
        weightBp: resolveAttendeeWeightBp(attendee.tier, studentWeightBp),
        customPaise,
        sharePaise: 0,
        creditAppliedPaise: 0,
        paidPaise: 0,
        status: player.isOrganizer ? ('SETTLED' as const) : ('UNPAID' as const),
        settledAt: player.isOrganizer ? now : null,
      };
    });

    await tx.insert(sessionShares).values(shareValues);
  }
}

export const sessionService = new SessionService();
