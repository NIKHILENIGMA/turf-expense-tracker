import { type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import { boolean, check, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    upiVpa: text('upi_vpa'),
    upiPayeeName: text('upi_payee_name'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'user_upi_vpa_format_check',
      sql`${table.upiVpa} IS NULL OR ${table.upiVpa} ~ '^[A-Za-z0-9._-]{2,255}@[a-zA-Z]{2,64}$'`,
    ),
  ],
);

export type User = InferSelectModel<typeof user>;
export type NewUser = InferInsertModel<typeof user>;
