import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { groups } from './group';

export const playerTierEnum = pgEnum('player_tier', ['FULL', 'STUDENT', 'CUSTOM']);

export const players = pgTable(
  'players',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    phone: text('phone'),
    defaultTier: playerTierEnum('default_tier').notNull().default('FULL'),
    defaultCustomPaise: integer('default_custom_paise'),
    isOrganizer: boolean('is_organizer').notNull().default(false),
    isGuest: boolean('is_guest').notNull().default(false),
    broughtByPlayerId: uuid('brought_by_player_id').references((): AnyPgColumn => players.id, {
      onDelete: 'set null',
    }),
    creditBalancePaise: integer('credit_balance_paise').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    index('players_group_guest_name_idx').on(table.groupId, table.isGuest, table.name),
    uniqueIndex('players_one_organizer_per_group_uidx')
      .on(table.groupId)
      .where(sql`${table.isOrganizer} = true`),
    uniqueIndex('players_active_phone_per_group_uidx')
      .on(table.groupId, table.phone)
      .where(sql`${table.phone} IS NOT NULL AND ${table.archivedAt} IS NULL`),
    check('players_credit_balance_non_negative_check', sql`${table.creditBalancePaise} >= 0`),
    check(
      'players_custom_tier_paise_check',
      sql`(${table.defaultTier} <> 'CUSTOM' AND ${table.defaultCustomPaise} IS NULL) OR (${table.defaultTier} = 'CUSTOM' AND ${table.defaultCustomPaise} > 0)`,
    ),
  ],
);

export type PlayerTier = (typeof playerTierEnum.enumValues)[number];
export type Player = InferSelectModel<typeof players>;
export type NewPlayer = InferInsertModel<typeof players>;
