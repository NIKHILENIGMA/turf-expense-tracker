import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/env';
import { getDb } from '@/server/db/client';

export async function GET() {
  try {
    const env = getServerEnv();
    const db = getDb();
    await db.execute(sql`select 1`);

    return NextResponse.json(
      {
        data: {
          status: 'ok',
          database: 'connected',
          version: env.APP_VERSION,
          timestamp: new Date().toISOString(),
        },
      },
      { status: 200 },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Database health check failed';
    return NextResponse.json(
      {
        error: {
          code: 'HEALTH_CHECK_FAILED',
          message,
        },
      },
      { status: 503 },
    );
  }
}
