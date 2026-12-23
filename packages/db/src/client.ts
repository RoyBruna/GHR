import { neonConfig, Pool as NeonPool } from '@neondatabase/serverless';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import ws from 'ws';
import * as schema from './schema/index';

export type GhrSchema = typeof schema;
export type GhrDatabase = PgDatabase<PgQueryResultHKT, GhrSchema>;
export type GhrTransaction = Parameters<Parameters<GhrDatabase['transaction']>[0]>[0];
export type DbExecutor = GhrDatabase | GhrTransaction;

export interface DatabaseHandle {
  db: GhrDatabase;
  close: () => Promise<void>;
}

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
    // WebSocket pool is required so SET LOCAL RLS variables remain scoped inside a single transaction.
    neonConfig.webSocketConstructor = ws;
    const pool = new NeonPool({ connectionString });
    const db = drizzleNeon(pool, { schema }) as unknown as GhrDatabase;
    return {
      db,
      close: () => pool.end(),
    };
  }

  const pool = new pg.Pool({ connectionString });
  const db = drizzlePg(pool, { schema }) as unknown as GhrDatabase;
  return {
    db,
    close: () => pool.end(),
  };
}
