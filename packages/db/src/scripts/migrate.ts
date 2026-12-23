import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool as NeonPool } from '@neondatabase/serverless';
import { drizzle as drizzleNeon } from 'drizzle-orm/neon-serverless';
import { migrate as migrateNeon } from 'drizzle-orm/neon-serverless/migrator';
import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { loadRootEnv } from './load-env';

loadRootEnv();

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../migrations');

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL_MIGRATIONS ?? process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL_MIGRATIONS or DATABASE_URL must be set.');
  }

  const parsed = new URL(url);
  const isNeon = parsed.hostname.endsWith('.neon.tech') || parsed.hostname.includes('neon');

  if (isNeon) {
    const pool = new NeonPool({ connectionString: url });
    pool.on('error', (err: Error) => {
      console.error('[ghr/db] Idle pool error during migration:', err.message);
    });
    try {
      const db = drizzleNeon(pool);
      await migrateNeon(db, { migrationsFolder });
    } finally {
      await pool.end();
    }
  } else {
    const pool = new pg.Pool({ connectionString: url });
    pool.on('error', (err: Error) => {
      console.error('[ghr/db] Idle pool error during migration:', err.message);
    });
    try {
      const db = drizzlePg(pool);
      await migratePg(db, { migrationsFolder });
    } finally {
      await pool.end();
    }
  }

  console.log('Migrations applied successfully.');
}

main().catch((error: unknown) => {
  console.error('Migration failed:', error);
  process.exit(1);
});
