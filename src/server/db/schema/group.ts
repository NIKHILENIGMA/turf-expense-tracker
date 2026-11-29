import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './user';

export const groups = pgTable(
  'groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    ownerUserId: text('owner_user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    publicSlug: text('public_slug').notNull().unique(),
    defaultStudentWeightBp: integer('default_student_weight_bp').notNull().default(5000),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
  },
  (table) => [
    index('groups_owner_user_id_idx').on(table.ownerUserId),
    check(
      'groups_default_student_weight_bp_check',
      sql`${table.defaultStudentWeightBp} BETWEEN 3000 AND 7000`,
    ),
  ],
);

export type Group = InferSelectModel<typeof groups>;
export type NewGroup = InferInsertModel<typeof groups>;
