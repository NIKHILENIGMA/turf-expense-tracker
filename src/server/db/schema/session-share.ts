import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { players, playerTierEnum } from './player';
import { turfSessions } from './turf-session';

export const shareStatusEnum = pgEnum('share_status', [
  'UNPAID',
  'PARTIAL',
  'PENDING_VERIFICATION',
  'SETTLED',
]);

export const sessionShares = pgTable(
  'session_shares',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => turfSessions.id, { onDelete: 'cascade' }),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'restrict' }),
    tier: playerTierEnum('tier').notNull().default('FULL'),
    weightBp: integer('weight_bp').notNull().default(10000),
    customPaise: integer('custom_paise'),
    sharePaise: integer('share_paise').notNull().default(0),
    creditAppliedPaise: integer('credit_applied_paise').notNull().default(0),
    paidPaise: integer('paid_paise').notNull().default(0),
    status: shareStatusEnum('status').notNull().default('UNPAID'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('session_shares_session_player_uidx').on(table.sessionId, table.playerId),
    index('session_shares_player_status_created_idx').on(
      table.playerId,
      table.status,
      table.createdAt,
    ),
    check('session_shares_weight_bp_check', sql`${table.weightBp} BETWEEN 0 AND 10000`),
    check('session_shares_share_paise_non_negative_check', sql`${table.sharePaise} >= 0`),
    check(
      'session_shares_credit_applied_non_negative_check',
      sql`${table.creditAppliedPaise} >= 0`,
    ),
    check('session_shares_paid_paise_non_negative_check', sql`${table.paidPaise} >= 0`),
    check(
      'session_shares_custom_paise_check',
      sql`(${table.tier} <> 'CUSTOM' AND ${table.customPaise} IS NULL) OR (${table.tier} = 'CUSTOM' AND ${table.customPaise} > 0)`,
    ),
  ],
);

export type ShareStatus = (typeof shareStatusEnum.enumValues)[number];
export type SessionShare = InferSelectModel<typeof sessionShares>;
export type NewSessionShare = InferInsertModel<typeof sessionShares>;
