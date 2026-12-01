import 'server-only';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { INTERNAL_SERVER_ERROR, NOT_FOUND } from '@/constants/errors';
import type { CreateGroupInput, GroupSummaryDto } from '@/contracts/groups';
import type { OrganizerProfileDto, UpdateMeInput } from '@/contracts/me';
import { type Database, getDb } from '@/server/db/client';
import { type Group, groups, players, user } from '@/server/db/schema';
import { DomainError } from '@/server/errors';
import { generatePublicSlug } from '@/utils/slug';

/**
 * Handles organizer profile onboarding/updates and multi-tenant group lifecycle operations.
 * Uses a lazy `this.db` getter so importing the singleton is safe during Next.js static builds
 * and allows injecting a custom DB provider in tests.
 */
export class GroupService {
  constructor(private readonly dbProvider: () => Database = getDb) {}

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Updates the authenticated organizer's display name and UPI payout details
   * (called during mandatory `/onboarding` and later profile edits).
   */
  async updateOrganizerProfile(userId: string, input: UpdateMeInput): Promise<OrganizerProfileDto> {
    const [updated] = await this.db
      .update(user)
      .set({
        name: input.name,
        upiVpa: input.upiVpa,
        upiPayeeName: input.upiPayeeName,
        updatedAt: new Date(),
      })
      .where(eq(user.id, userId))
      .returning({
        id: user.id,
        email: user.email,
        name: user.name,
        upiVpa: user.upiVpa,
        upiPayeeName: user.upiPayeeName,
      });

    if (!updated) {
      throw DomainError.from(NOT_FOUND, 'Organizer account not found');
    }

    return updated;
  }

  /**
   * Tenant-isolation guard: loads an active group only if it is owned by `userId`.
   * Throws `404 NOT_FOUND` on mismatch so cross-organizer group IDs are never leaked.
   */
  async getOwnedGroup(userId: string, groupId: string): Promise<Group> {
    const [group] = await this.db
      .select()
      .from(groups)
      .where(and(eq(groups.id, groupId), eq(groups.ownerUserId, userId), isNull(groups.archivedAt)))
      .limit(1);

    if (!group) {
      throw DomainError.from(NOT_FOUND, 'Group not found');
    }

    return group;
  }

  /**
   * Lists all active (non-archived) groups owned by the organizer along with
   * each group's active non-guest roster count, ordered newest first.
   */
  async listOrganizerGroups(userId: string): Promise<GroupSummaryDto[]> {
    const rows = await this.db
      .select({
        id: groups.id,
        name: groups.name,
        publicSlug: groups.publicSlug,
        defaultStudentWeightBp: groups.defaultStudentWeightBp,
        createdAt: groups.createdAt,
        playerCount: sql<number>`count(${players.id})::int`,
      })
      .from(groups)
      .leftJoin(
        players,
        and(eq(players.groupId, groups.id), isNull(players.archivedAt), eq(players.isGuest, false)),
      )
      .where(and(eq(groups.ownerUserId, userId), isNull(groups.archivedAt)))
      .groupBy(groups.id)
      .orderBy(desc(groups.createdAt));

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      publicSlug: row.publicSlug,
      defaultStudentWeightBp: row.defaultStudentWeightBp,
      playerCount: row.playerCount,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /**
   * Creates a new turf group and atomically inserts the organizer's own `isOrganizer = true`
   * player record in the same transaction so their self-share can be auto-settled in sessions.
   */
  async createGroup(
    userId: string,
    organizerName: string,
    input: CreateGroupInput,
  ): Promise<GroupSummaryDto> {
    const displayName = organizerName.trim() || 'Organizer';

    const created = await this.db.transaction(async (tx) => {
      const [group] = await tx
        .insert(groups)
        .values({
          ownerUserId: userId,
          name: input.name,
          publicSlug: generatePublicSlug(),
          defaultStudentWeightBp: input.defaultStudentWeightBp,
        })
        .returning();

      if (!group) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to create group');
      }

      await tx.insert(players).values({
        groupId: group.id,
        name: displayName,
        defaultTier: 'FULL',
        isOrganizer: true,
        isGuest: false,
        creditBalancePaise: 0,
      });

      return group;
    });

    return {
      id: created.id,
      name: created.name,
      publicSlug: created.publicSlug,
      defaultStudentWeightBp: created.defaultStudentWeightBp,
      playerCount: 1,
      createdAt: created.createdAt.toISOString(),
    };
  }
}

export const groupService = new GroupService();
