import 'server-only';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getServerEnv } from '@/env';
import * as schema from './schema';

export type Database = NodePgDatabase<typeof schema>;

const globalForDb = globalThis as {
  __turfPgPool?: Pool;
  __turfDb?: Database;
};

export function getPool(): Pool {
  if (!globalForDb.__turfPgPool) {
    const { DATABASE_URL } = getServerEnv();
    globalForDb.__turfPgPool = new Pool({
      connectionString: DATABASE_URL,
      max: 10,
    });
  }
  return globalForDb.__turfPgPool;
}

export function getDb(): Database {
  if (!globalForDb.__turfDb) {
    globalForDb.__turfDb = drizzle(getPool(), { schema });
  }
  return globalForDb.__turfDb;
}
