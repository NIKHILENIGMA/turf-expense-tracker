import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, timestamp, uuid } from 'drizzle-orm/pg-core';
import { payments } from './payment';
import { players } from './player';
import { sessionShares } from './session-share';

export const paymentAllocationKindEnum = pgEnum('payment_allocation_kind', ['SHARE', 'CREDIT']);

export const paymentAllocations = pgTable(
  'payment_allocations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    paymentId: uuid('payment_id')
      .notNull()
      .references(() => payments.id, { onDelete: 'restrict' }),
    sessionShareId: uuid('session_share_id').references(() => sessionShares.id, {
      onDelete: 'restrict',
    }),
    beneficiaryPlayerId: uuid('beneficiary_player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'restrict' }),
    allocatedPaise: integer('allocated_paise').notNull(),
    kind: paymentAllocationKindEnum('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payment_allocations_payment_id_idx').on(table.paymentId),
    index('payment_allocations_session_share_id_idx').on(table.sessionShareId),
    check('payment_allocations_allocated_paise_positive_check', sql`${table.allocatedPaise} > 0`),
    check(
      'payment_allocations_kind_share_check',
      sql`(${table.kind} = 'SHARE' AND ${table.sessionShareId} IS NOT NULL) OR (${table.kind} = 'CREDIT' AND ${table.sessionShareId} IS NULL)`,
    ),
  ],
);

export type PaymentAllocationKind = (typeof paymentAllocationKindEnum.enumValues)[number];
export type PaymentAllocation = InferSelectModel<typeof paymentAllocations>;
export type NewPaymentAllocation = InferInsertModel<typeof paymentAllocations>;
