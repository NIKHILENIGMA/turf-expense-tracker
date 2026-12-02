import { desc, type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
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
import { players } from './player';
import { sessionShares } from './session-share';
import { user } from './user';

export const paymentModeEnum = pgEnum('payment_mode', ['UPI', 'CASH']);

export const paymentSourceEnum = pgEnum('payment_source', ['CLAIM', 'ORGANIZER', 'REVERSAL']);

export const paymentVerificationStatusEnum = pgEnum('payment_verification_status', [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'REVERSED',
]);

export const payments = pgTable(
  'payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    payerPlayerId: uuid('payer_player_id')
      .notNull()
      .references(() => players.id, { onDelete: 'restrict' }),
    claimShareId: uuid('claim_share_id').references(() => sessionShares.id, {
      onDelete: 'set null',
    }),
    amountPaise: integer('amount_paise').notNull(),
    mode: paymentModeEnum('mode').notNull(),
    source: paymentSourceEnum('source').notNull(),
    verificationStatus: paymentVerificationStatusEnum('verification_status').notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: text('approved_by').references(() => user.id, { onDelete: 'set null' }),
    rejectedReason: text('rejected_reason'),
    note: text('note'),
    idempotencyKey: text('idempotency_key'),
    reversesPaymentId: uuid('reverses_payment_id').references((): AnyPgColumn => payments.id, {
      onDelete: 'restrict',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('payments_group_status_created_idx').on(
      table.groupId,
      table.verificationStatus,
      table.createdAt,
    ),
    index('payments_payer_received_desc_idx').on(table.payerPlayerId, desc(table.receivedAt)),
    uniqueIndex('payments_pending_claim_share_uidx')
      .on(table.claimShareId)
      .where(sql`${table.verificationStatus} = 'PENDING' AND ${table.claimShareId} IS NOT NULL`),
    uniqueIndex('payments_idempotency_key_uidx')
      .on(table.idempotencyKey)
      .where(sql`${table.idempotencyKey} IS NOT NULL`),
    check('payments_amount_paise_positive_check', sql`${table.amountPaise} > 0`),
    check(
      'payments_reverses_payment_id_check',
      sql`(${table.source} = 'REVERSAL' AND ${table.reversesPaymentId} IS NOT NULL) OR (${table.source} <> 'REVERSAL' AND ${table.reversesPaymentId} IS NULL)`,
    ),
  ],
);

export type PaymentMode = (typeof paymentModeEnum.enumValues)[number];
export type PaymentSource = (typeof paymentSourceEnum.enumValues)[number];
export type PaymentVerificationStatus = (typeof paymentVerificationStatusEnum.enumValues)[number];
export type Payment = InferSelectModel<typeof payments>;
export type NewPayment = InferInsertModel<typeof payments>;
