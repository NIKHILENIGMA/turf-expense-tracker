import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { payments } from './payment';
import { players } from './player';
import { sessionShares } from './session-share';
import { user } from './user';

export const creditTransactionReasonEnum = pgEnum('credit_transaction_reason', [
  'SURPLUS',
  'APPLIED',
  'REVERSAL',
  'RECALC',
]);

export const creditTransactions = pgTable(
  'credit_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    playerId: uuid('player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'restrict' }),
    deltaPaise: integer('delta_paise').notNull(),
    reason: creditTransactionReasonEnum('reason').notNull(),
    paymentId: uuid('payment_id').references(() => payments.id, { onDelete: 'restrict' }),
    sessionShareId: uuid('session_share_id').references(() => sessionShares.id, {
      onDelete: 'restrict',
    }),
    createdBy: text('created_by').references(() => user.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('credit_transactions_player_created_idx').on(table.playerId, table.createdAt),
    check('credit_transactions_delta_non_zero_check', sql`${table.deltaPaise} <> 0`),
    check(
      'credit_transactions_reason_consistency_check',
      sql`(${table.reason} = 'SURPLUS' AND ${table.deltaPaise} > 0 AND ${table.paymentId} IS NOT NULL) OR (${table.reason} = 'APPLIED' AND ${table.deltaPaise} < 0 AND ${table.sessionShareId} IS NOT NULL) OR (${table.reason} = 'REVERSAL' AND ${table.paymentId} IS NOT NULL) OR (${table.reason} = 'RECALC')`,
    ),
  ],
);

export type CreditTransactionReason = (typeof creditTransactionReasonEnum.enumValues)[number];
export type CreditTransaction = InferSelectModel<typeof creditTransactions>;
export type NewCreditTransaction = InferInsertModel<typeof creditTransactions>;
