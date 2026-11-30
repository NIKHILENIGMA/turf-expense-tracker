import 'server-only';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import {
  CONFLICT,
  INTERNAL_SERVER_ERROR,
  NOT_FOUND,
  UNPROCESSABLE_ENTITY,
  VALIDATION_ERROR,
} from '@/constants/errors';
import {
  type CreatePlayerInput,
  normalizeIndianPhone,
  type PlayerDto,
  type UpdatePlayerInput,
} from '@/contracts/players';
import { type Database, getDb } from '@/server/db/client';
import { groups, type Player, players } from '@/server/db/schema';
import { DomainError } from '@/server/errors';
import { type GroupService, groupService } from '@/server/services/groups.service';

const PG_UNIQUE_VIOLATION_CODE = '23505';
const ACTIVE_PHONE_UNIQUE_CONSTRAINT = 'players_active_phone_per_group_uidx';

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
 * Returns true when the error represents a PostgreSQL unique violation on the
 * active player phone index (`players_active_phone_per_group_uidx`).
 */
function isDuplicateActivePhoneError(error: unknown): boolean {
  const pgError = extractPgError(error);
  return (
    pgError?.code === PG_UNIQUE_VIOLATION_CODE &&
    (pgError.constraint === undefined || pgError.constraint === ACTIVE_PHONE_UNIQUE_CONSTRAINT)
  );
}

/** Maps a database `Player` row into the public API `PlayerDto` shape. */
function toPlayerDto(row: Player): PlayerDto {
  return {
    id: row.id,
    groupId: row.groupId,
    name: row.name,
    phone: row.phone,
    defaultTier: row.defaultTier,
    defaultCustomPaise: row.defaultCustomPaise,
    isOrganizer: row.isOrganizer,
    isGuest: row.isGuest,
    creditBalancePaise: row.creditBalancePaise,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Handles multi-tenant group player roster operations (listing, creation, updates,
 * and soft archiving). Uses a lazy `this.db` getter so importing the singleton is safe
 * during Next.js static builds and allows injecting a custom DB provider in tests.
 */
export class PlayerService {
  constructor(
    private readonly dbProvider: () => Database = getDb,
    private readonly groups: Pick<GroupService, 'getOwnedGroup'> = groupService,
  ) {}

  private get db(): Database {
    return this.dbProvider();
  }

  /**
   * Tenant-isolation guard: loads an active (non-archived) player only if their
   * parent group is active and owned by `userId`. Throws `404 NOT_FOUND` on mismatch.
   */
  async getOwnedPlayer(userId: string, playerId: string): Promise<Player> {
    const [row] = await this.db
      .select({ player: players })
      .from(players)
      .innerJoin(groups, eq(players.groupId, groups.id))
      .where(
        and(
          eq(players.id, playerId),
          eq(groups.ownerUserId, userId),
          isNull(players.archivedAt),
          isNull(groups.archivedAt),
        ),
      )
      .limit(1);

    if (!row) {
      throw DomainError.from(NOT_FOUND, 'Player not found');
    }

    return row.player;
  }

  /**
   * Lists all active, non-guest players in a group owned by the organizer,
   * ordered with the organizer first and then alphabetically by name.
   */
  async listGroupPlayers(userId: string, groupId: string): Promise<PlayerDto[]> {
    await this.groups.getOwnedGroup(userId, groupId);

    const rows = await this.db
      .select()
      .from(players)
      .where(
        and(eq(players.groupId, groupId), isNull(players.archivedAt), eq(players.isGuest, false)),
      )
      .orderBy(desc(players.isOrganizer), asc(players.name));

    return rows.map(toPlayerDto);
  }

  /**
   * Adds a new roster player to a group owned by the organizer.
   * Normalizes optional Indian mobile numbers and maps duplicate active phone numbers
   * in the same group to `409 CONFLICT`.
   */
  async createPlayer(
    userId: string,
    groupId: string,
    input: CreatePlayerInput,
  ): Promise<PlayerDto> {
    await this.groups.getOwnedGroup(userId, groupId);

    const normalizedPhone = normalizeIndianPhone(input.phone);
    if (normalizedPhone === undefined) {
      throw DomainError.from(VALIDATION_ERROR, 'Enter a valid 10-digit Indian mobile number');
    }

    const defaultCustomPaise = input.defaultTier === 'CUSTOM' ? input.defaultCustomPaise : null;
    if (
      input.defaultTier === 'CUSTOM' &&
      (defaultCustomPaise === null || defaultCustomPaise <= 0)
    ) {
      throw DomainError.from(
        VALIDATION_ERROR,
        'Custom share amount (in paise) must be greater than 0 when tier is CUSTOM',
      );
    }

    try {
      const [created] = await this.db
        .insert(players)
        .values({
          groupId,
          name: input.name.trim(),
          phone: normalizedPhone,
          defaultTier: input.defaultTier,
          defaultCustomPaise,
          isOrganizer: false,
          isGuest: false,
          creditBalancePaise: 0,
        })
        .returning();

      if (!created) {
        throw DomainError.from(INTERNAL_SERVER_ERROR, 'Failed to create player');
      }

      return toPlayerDto(created);
    } catch (error) {
      if (isDuplicateActivePhoneError(error)) {
        throw DomainError.from(
          CONFLICT,
          'An active player with this phone number already exists in this group',
        );
      }
      throw error;
    }
  }

  /**
   * Partially updates an active player's name, phone, or default split tier/custom amount.
   * Enforces tenant ownership, tier/custom-paise consistency, and per-group phone uniqueness.
   */
  async updatePlayer(
    userId: string,
    playerId: string,
    input: UpdatePlayerInput,
  ): Promise<PlayerDto> {
    const existing = await this.getOwnedPlayer(userId, playerId);

    let nextPhone = existing.phone;
    if (input.phone !== undefined) {
      const normalized = normalizeIndianPhone(input.phone);
      if (normalized === undefined) {
        throw DomainError.from(VALIDATION_ERROR, 'Enter a valid 10-digit Indian mobile number');
      }
      nextPhone = normalized;
    }

    const nextTier = input.defaultTier ?? existing.defaultTier;
    let nextCustomPaise: number | null;
    if (input.defaultTier !== undefined && input.defaultTier !== 'CUSTOM') {
      nextCustomPaise = null;
    } else if (input.defaultCustomPaise !== undefined) {
      nextCustomPaise = input.defaultCustomPaise;
    } else {
      nextCustomPaise = existing.defaultCustomPaise;
    }

    if (nextTier === 'CUSTOM' && (nextCustomPaise === null || nextCustomPaise <= 0)) {
      throw DomainError.from(
        VALIDATION_ERROR,
        'Custom share amount (in paise) must be greater than 0 when tier is CUSTOM',
      );
    }
    if (nextTier !== 'CUSTOM' && nextCustomPaise !== null) {
      throw DomainError.from(
        VALIDATION_ERROR,
        'Custom share amount is only allowed when tier is CUSTOM',
      );
    }

    try {
      const [updated] = await this.db
        .update(players)
        .set({
          name: input.name !== undefined ? input.name.trim() : existing.name,
          phone: nextPhone,
          defaultTier: nextTier,
          defaultCustomPaise: nextCustomPaise,
          updatedAt: new Date(),
        })
        .where(and(eq(players.id, existing.id), isNull(players.archivedAt)))
        .returning();

      if (!updated) {
        throw DomainError.from(NOT_FOUND, 'Player not found');
      }

      return toPlayerDto(updated);
    } catch (error) {
      if (isDuplicateActivePhoneError(error)) {
        throw DomainError.from(
          CONFLICT,
          'An active player with this phone number already exists in this group',
        );
      }
      throw error;
    }
  }

  /**
   * Soft-archives a player by setting `archivedAt = now()` so historical ledger rows
   * remain intact. Rejects archiving the organizer's own player row with `422 UNPROCESSABLE_ENTITY`.
   */
  async archivePlayer(
    userId: string,
    playerId: string,
  ): Promise<{ id: string; archivedAt: string }> {
    const existing = await this.getOwnedPlayer(userId, playerId);

    if (existing.isOrganizer) {
      throw DomainError.from(UNPROCESSABLE_ENTITY, 'Cannot archive the organizer player row');
    }

    const now = new Date();
    const [archived] = await this.db
      .update(players)
      .set({
        archivedAt: now,
        updatedAt: now,
      })
      .where(and(eq(players.id, existing.id), isNull(players.archivedAt)))
      .returning({
        id: players.id,
        archivedAt: players.archivedAt,
      });

    if (!archived) {
      throw DomainError.from(NOT_FOUND, 'Player not found');
    }

    return {
      id: archived.id,
      archivedAt: (archived.archivedAt ?? now).toISOString(),
    };
  }
}

export const playerService = new PlayerService();
