import { type CoreDeps, createRateLimiter } from '@ghr/core';
import { createDatabase, type DatabaseHandle } from '@ghr/db';
import { getServerEnv } from './env';

interface RuntimeSingleton {
  dbHandle: DatabaseHandle;
  deps: CoreDeps;
}

const globalForRuntime = globalThis as unknown as { __ghrRuntime?: RuntimeSingleton };

export function getCoreDeps(): CoreDeps {
  if (globalForRuntime.__ghrRuntime) {
    return globalForRuntime.__ghrRuntime.deps;
  }

  const env = getServerEnv();
  const dbHandle = createDatabase(env.DATABASE_URL);
  const upstashUrl =
    env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_URL.length > 0
      ? env.UPSTASH_REDIS_REST_URL
      : undefined;
  const upstashToken =
    env.UPSTASH_REDIS_REST_TOKEN && env.UPSTASH_REDIS_REST_TOKEN.length > 0
      ? env.UPSTASH_REDIS_REST_TOKEN
      : undefined;

  const rateLimiter = createRateLimiter(dbHandle.db, {
    upstashUrl,
    upstashToken,
  });

  const deps: CoreDeps = {
    db: dbHandle.db,
    rateLimiter,
  };

  globalForRuntime.__ghrRuntime = { dbHandle, deps };
  return deps;
}
