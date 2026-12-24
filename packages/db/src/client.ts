import { Pool as NeonPool } from '@neondatabase/serverless';
import { sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index';

export type GhrSchema = typeof schema;
export type GhrDatabase = PgDatabase<PgQueryResultHKT, GhrSchema>;
export type GhrTransaction = Parameters<Parameters<GhrDatabase['transaction']>[0]>[0];
export type DbExecutor = GhrDatabase | GhrTransaction;

export interface DatabaseHandle {
  db: GhrDatabase;
  close: () => Promise<void>;
}

const POOL_CONFIG = {
  max: 10,
  idleTimeoutMillis: 20_000,
  connectionTimeoutMillis: 10_000,
} as const;

function isNeonUrl(connectionString: string): boolean {
  try {
    const parsed = new URL(connectionString);
    return parsed.hostname.endsWith('.neon.tech') || parsed.hostname.includes('neon');
  } catch {
    return false;
  }
}

export function createDatabase(connectionString: string): DatabaseHandle {
  if (isNeonUrl(connectionString)) {
    // Rely on runtime native WebSocket (Node >= 22 / Edge) instead of bundling `ws`,
    // which triggers Webpack optional-addon failures (`bufferUtil.mask is not a function`).
    const pool = new NeonPool({ connectionString, ...POOL_CONFIG });
    pool.on('error', (err: Error) => {
      console.error('[ghr/db] Idle Neon pool client error:', err.message);
    });
    const db = drizzleNeon(pool, { schema }) as unknown as GhrDatabase;
    return {
      db,
      close: () => pool.end(),
    };
  }

  const pool = new pg.Pool({ connectionString, ...POOL_CONFIG });
  pool.on('error', (err: Error) => {
    console.error('[ghr/db] Idle Postgres pool client error:', err.message);
  });
  const db = drizzlePg(pool, { schema }) as unknown as GhrDatabase;
  return {
    db,
    close: () => pool.end(),
  };
}

export async function pingDatabase(db: GhrDatabase): Promise<void> {
  await db.execute(sql`SELECT 1`);
}
