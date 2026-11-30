import { desc, type InferInsertModel, type InferSelectModel, sql } from 'drizzle-orm';
import {
  check,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  time,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';
import { groups } from './group';

export const sessionStatusEnum = pgEnum('session_status', ['DRAFT', 'PUBLISHED', 'SETTLED']);

export const turfSessions = pgTable(
  'sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    sessionDate: date('session_date').notNull(),
    startTime: time('start_time').notNull(),
    durationMin: integer('duration_min').notNull().default(120),
    studentWeightBp: integer('student_weight_bp').notNull().default(5000),
    status: sessionStatusEnum('status').notNull().default('DRAFT'),
    publicSlug: text('public_slug').unique(),
    totalPaise: integer('total_paise').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    settledAt: timestamp('settled_at', { withTimezone: true }),
  },
  (table) => [
    index('sessions_group_date_desc_idx').on(table.groupId, desc(table.sessionDate)),
    check('sessions_duration_min_check', sql`${table.durationMin} BETWEEN 30 AND 480`),
    check('sessions_student_weight_bp_check', sql`${table.studentWeightBp} BETWEEN 3000 AND 7000`),
    check('sessions_total_paise_non_negative_check', sql`${table.totalPaise} >= 0`),
  ],
);

export type SessionStatus = (typeof sessionStatusEnum.enumValues)[number];
export type TurfSession = InferSelectModel<typeof turfSessions>;
export type NewTurfSession = InferInsertModel<typeof turfSessions>;
