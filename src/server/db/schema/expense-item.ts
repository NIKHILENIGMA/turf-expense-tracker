import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import { check, index, integer, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { turfSessions } from './turf-session';

export const expenseCategoryEnum = pgEnum('expense_category', ['TURF', 'WATER', 'BALL', 'OTHER']);

export const expenseItems = pgTable(
  'expense_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => turfSessions.id, { onDelete: 'cascade' }),
    category: expenseCategoryEnum('category').notNull(),
    label: text('label').notNull(),
    unitCostPaise: integer('unit_cost_paise').notNull(),
    quantity: integer('quantity').notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('expense_items_session_id_idx').on(table.sessionId),
    check('expense_items_unit_cost_positive_check', sql`${table.unitCostPaise} > 0`),
    check('expense_items_quantity_range_check', sql`${table.quantity} BETWEEN 1 AND 999`),
  ],
);

export type ExpenseCategory = (typeof expenseCategoryEnum.enumValues)[number];
export type ExpenseItem = InferSelectModel<typeof expenseItems>;
export type NewExpenseItem = InferInsertModel<typeof expenseItems>;
