import 'server-only';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import {
  INTERNAL_SERVER_ERROR,
  NOT_FOUND,
  UNPROCESSABLE_ENTITY,
  VALIDATION_ERROR,
} from '@/constants/errors';
import type { SessionDetailDto } from '@/contracts/sessions';
import type {
  PreviewSplitInput,
  PublishSessionInput,
  SplitPreviewDto,
  SplitPreviewShareDto,
} from '@/contracts/split';
import { deriveShareStatus } from '@/domain/share-status';
import {
  calculateWeightedSplit,
  type SplitAttendeeInput,
  SplitError,
  type SplitTier,
} from '@/domain/split';
import { type Database, getDb } from '@/server/db/client';
import { groups, players, sessionShares, turfSessions } from '@/server/db/schema';
import { DomainError } from '@/server/errors';
import { type SessionService, sessionService } from '@/server/services/sessions.service';
import { generatePublicSlug } from '@/utils/slug';

const PG_UNIQUE_VIOLATION_CODE = '23505';
const MAX_SLUG_ATTEMPTS = 5;

/**
 * Extracts PostgreSQL error metadata (`code`, `constraint`) from a direct `pg` error
 * or a Drizzle-wrapped error via its `cause` chain without using unsafe casts.
 */
function extractPgError(error: unknown): { code?: string; constraint?: string } | null {
  if (typeof error !== 'object' || error === null) {
    return null;
  }

  if ('code' in error && typeof error.code === 'string') {
    const constraint =
      'constraint' in error && typeof error.constraint === 'string' ? error.constraint : undefined;
    return { code: error.code, constraint };
  }

  if ('cause' in error && error.cause !== error) {
    return extractPgError(error.cause);
  }

  return null;
}

/**
 * Returns true when the error is a PostgreSQL `23505` unique violation (e.g. a
 * collision on `sessions.public_slug`).
 */
export function isUniqueSlugViolation(error: unknown): boolean {
  const pgError = extractPgError(error);
  return pgError?.code === PG_UNIQUE_VIOLATION_CODE;
}

/**
 * Maps pure domain `SplitError` instances to `422 UNPROCESSABLE_ENTITY` `DomainError`
 * responses with structured `splitErrorCode` and error details.
 */
export function mapSplitErrorToDomainError(error: SplitError): DomainError {
  return DomainError.from(UNPROCESSABLE_ENTITY, error.message, {
    splitErrorCode: error.code,
    ...(error.details ?? {}),
  });
}

type AttendeeMeta = {
  playerId: string;
  playerName: string;
  isOrganizer: boolean;
  tier: SplitTier;
  customPaise: number | null;
};

/**
 * Handles weighted split dry-run previews and transactional, idempotent session
 * publishing for `FEAT-02`.
 *
 * Uses a lazy `this.db` getter so importing the singleton is safe during Next.js static
 * builds and allows injecting a custom DB provider in tests.
 */
export class SessionSplitService {
  constructor(
    private readonly dbProvider: () => Database = getDb,
    private readonly sessions: Pick<
      SessionService,
      'getOwnedSession' | 'getSessionDetail'
    > = sessionService,
  ) {}

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Performs a read-only, tenant-checked dry-run weighted split calculation for an
   * organizer-owned session. Uses persisted draft `totalPaise`, `studentWeightBp`, and
   * attendee shares unless overridden in `input`. Never writes to the database.
   */
  async previewSplit(
    userId: string,
    sessionId: string,
    input: PreviewSplitInput = {},
  ): Promise<SplitPreviewDto> {
    const session = await this.sessions.getOwnedSession(userId, sessionId);

    const studentWeightBp = input.studentWeightBp ?? session.studentWeightBp;
    const totalPaise = input.totalPaise ?? session.totalPaise;

    let attendeesMeta: AttendeeMeta[];

    if (input.attendees !== undefined) {
      if (input.attendees.length === 0) {
        attendeesMeta = [];
      } else {
        const playerIds = input.attendees.map((a) => a.playerId);
        const rosterRows = await this.db
          .select({
            id: players.id,
            name: players.name,
            isOrganizer: players.isOrganizer,
            defaultCustomPaise: players.defaultCustomPaise,
          })
          .from(players)
          .where(
            and(
              eq(players.groupId, session.groupId),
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
        attendeesMeta = input.attendees.map((attendee) => {
          const player = rosterById.get(attendee.playerId);
          if (!player) {
            throw DomainError.from(
              VALIDATION_ERROR,
              'One or more selected attendees do not belong to this group',
            );
          }
          const customPaise =
            attendee.tier === 'CUSTOM' ? (attendee.customPaise ?? player.defaultCustomPaise) : null;
          return {
            playerId: attendee.playerId,
            playerName: player.name,
            isOrganizer: player.isOrganizer,
            tier: attendee.tier,
            customPaise,
          };
        });
      }
    } else {
      const persistedRows = await this.db
        .select({
          playerId: sessionShares.playerId,
          playerName: players.name,
          isOrganizer: players.isOrganizer,
          tier: sessionShares.tier,
          customPaise: sessionShares.customPaise,
        })
        .from(sessionShares)
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(eq(sessionShares.sessionId, session.id))
        .orderBy(desc(players.isOrganizer), asc(players.name));

      attendeesMeta = persistedRows;
    }

    const splitInputs: SplitAttendeeInput[] = attendeesMeta.map((row) => ({
      playerId: row.playerId,
      tier: row.tier,
      customPaise: row.customPaise,
    }));

    let splitResult: ReturnType<typeof calculateWeightedSplit>;
    try {
      splitResult = calculateWeightedSplit({
        totalPaise,
        studentWeightBp,
        attendees: splitInputs,
      });
    } catch (error) {
      if (error instanceof SplitError) {
        throw mapSplitErrorToDomainError(error);
      }
      throw error;
    }

    const metaById = new Map(attendeesMeta.map((row) => [row.playerId, row]));

    const shares: SplitPreviewShareDto[] = splitResult.shares
      .map((share) => {
        const meta = metaById.get(share.playerId);
        const isOrganizer = meta?.isOrganizer ?? false;
        const playerName = meta?.playerName ?? '';
        const resultingStatus = deriveShareStatus({
          sharePaise: share.sharePaise,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer,
        });

        return {
          playerId: share.playerId,
          playerName,
          isOrganizer,
          tier: share.tier,
          weightBp: share.weightBp,
          customPaise: share.customPaise,
          sharePaise: share.sharePaise,
          resultingStatus,
        };
      })
      .sort((a, b) => {
        if (a.isOrganizer !== b.isOrganizer) {
          return a.isOrganizer ? -1 : 1;
        }
        return a.playerName.localeCompare(b.playerName);
      });

    return {
      totalPaise: splitResult.totalPaise,
      customTotalPaise: splitResult.customTotalPaise,
      weightedPoolPaise: splitResult.weightedPoolPaise,
      allocatedTotalPaise: splitResult.allocatedTotalPaise,
      unrecoveredPaise: splitResult.unrecoveredPaise,
      studentWeightBp: splitResult.studentWeightBp,
      remainderRecipientTier: splitResult.remainderRecipientTier,
      canPublish: splitResult.unrecoveredPaise === 0,
      warnings: splitResult.warnings,
      shares,
    };
  }

  /**
   * Transactionally publishes a `DRAFT` session under a `FOR UPDATE` row lock:
   * - Idempotent: if the session is already `PUBLISHED` or `SETTLED`, returns its
   *   existing `SessionDetailDto` without modifying rows.
   * - Validates `totalPaise > 0`, `>= 1` attendee, `CUSTOM <= total`, and requires
   *   `allowUnrecoveredGap: true` when all-`CUSTOM` shares leave an unrecovered gap.
   * - Persists exact integer `sharePaise`, `weightBp`, `creditAppliedPaise = 0`
   *   (hook point for `FEAT-05`), and derived `status`/`settledAt` on every share.
   * - Generates a unique 10-char `publicSlug` with PostgreSQL `23505` savepoint retry.
   * - Marks the session `SETTLED` immediately if every share is already `SETTLED`
   *   (e.g. organizer-only session), otherwise `PUBLISHED`.
   */
  async publishSession(
    userId: string,
    sessionId: string,
    input: PublishSessionInput = { allowUnrecoveredGap: false },
  ): Promise<SessionDetailDto> {
    await this.db.transaction(async (tx) => {
      const [lockedRow] = await tx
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
        .for('update', { of: turfSessions })
        .limit(1);

      if (!lockedRow) {
        throw DomainError.from(NOT_FOUND, 'Session not found');
      }

      const session = lockedRow.session;

      // Idempotent publish: return existing published/settled state without mutation.
      if (session.status === 'PUBLISHED' || session.status === 'SETTLED') {
        return;
      }

      const shareRows = await tx
        .select({
          id: sessionShares.id,
          playerId: sessionShares.playerId,
          tier: sessionShares.tier,
          customPaise: sessionShares.customPaise,
          isOrganizer: players.isOrganizer,
        })
        .from(sessionShares)
        .innerJoin(players, eq(sessionShares.playerId, players.id))
        .where(eq(sessionShares.sessionId, session.id));

      let splitResult: ReturnType<typeof calculateWeightedSplit>;
      try {
        splitResult = calculateWeightedSplit({
          totalPaise: session.totalPaise,
          studentWeightBp: session.studentWeightBp,
          attendees: shareRows.map((row) => ({
            playerId: row.playerId,
            tier: row.tier,
            customPaise: row.customPaise,
          })),
        });
      } catch (error) {
        if (error instanceof SplitError) {
          throw mapSplitErrorToDomainError(error);
        }
        throw error;
      }

      if (splitResult.unrecoveredPaise > 0 && !input.allowUnrecoveredGap) {
        throw DomainError.from(
          UNPROCESSABLE_ENTITY,
          splitResult.warnings[0]?.message ??
            'Fixed custom shares leave an unrecovered gap. Confirm to publish anyway.',
          { unrecoveredPaise: splitResult.unrecoveredPaise },
        );
      }

      const shareRowByPlayerId = new Map(shareRows.map((row) => [row.playerId, row]));
      const now = new Date();
      let allSharesSettled = true;

      for (const computed of splitResult.shares) {
        const shareRow = shareRowByPlayerId.get(computed.playerId);
        if (!shareRow) {
          continue;
        }

        const nextStatus = deriveShareStatus({
          sharePaise: computed.sharePaise,
          creditAppliedPaise: 0,
          paidPaise: 0,
          isOrganizer: shareRow.isOrganizer,
        });

        if (nextStatus !== 'SETTLED') {
          allSharesSettled = false;
        }

        await tx
          .update(sessionShares)
          .set({
            weightBp: computed.weightBp,
            sharePaise: computed.sharePaise,
            creditAppliedPaise: 0,
            status: nextStatus,
            settledAt: nextStatus === 'SETTLED' ? now : null,
            updatedAt: now,
          })
          .where(eq(sessionShares.id, shareRow.id));
      }

      const nextSessionStatus = allSharesSettled ? 'SETTLED' : 'PUBLISHED';
      const sessionSettledAt = allSharesSettled ? now : null;

      let published = false;
      for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt += 1) {
        const candidateSlug = generatePublicSlug();
        try {
          await tx.transaction(async (savepoint) => {
            await savepoint
              .update(turfSessions)
              .set({
                status: nextSessionStatus,
                publicSlug: candidateSlug,
                publishedAt: now,
                settledAt: sessionSettledAt,
                updatedAt: now,
              })
              .where(and(eq(turfSessions.id, session.id), eq(turfSessions.status, 'DRAFT')));
          });
          published = true;
          break;
        } catch (error) {
          if (isUniqueSlugViolation(error) && attempt < MAX_SLUG_ATTEMPTS - 1) {
            continue;
          }
          throw error;
        }
      }

      if (!published) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to generate unique session link');
      }
    });

    return this.sessions.getSessionDetail(userId, sessionId);
  }
}

export const sessionSplitService = new SessionSplitService();
