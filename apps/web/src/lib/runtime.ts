import path from 'node:path';
import {
  type CoreDeps,
  createEmailProvider,
  createRateLimiter,
  LocalSignedStorageProvider,
  S3R2StorageProvider,
  type StorageProvider,
} from '@ghr/core';
import { createDatabase, type DatabaseHandle } from '@ghr/db';
import { getServerEnv } from './env';

interface RuntimeSingleton {
  dbHandle: DatabaseHandle;
  deps: CoreDeps;
}

const globalForRuntime = globalThis as unknown as { __ghrRuntime?: RuntimeSingleton };

function resolveStorageProvider(env: ReturnType<typeof getServerEnv>): StorageProvider {
  if (env.R2_ENDPOINT && env.R2_ACCESS_KEY_ID && env.R2_SECRET_ACCESS_KEY && env.R2_BUCKET_NAME) {
    return new S3R2StorageProvider({
      endpoint: env.R2_ENDPOINT,
      accessKeyId: env.R2_ACCESS_KEY_ID,
      secretAccessKey: env.R2_SECRET_ACCESS_KEY,
      bucketName: env.R2_BUCKET_NAME,
    });
  }

  const localDir =
    env.LOCAL_STORAGE_DIR && env.LOCAL_STORAGE_DIR.length > 0
      ? path.resolve(process.cwd(), env.LOCAL_STORAGE_DIR)
      : path.resolve(process.cwd(), '.ghr-local-storage');
  return new LocalSignedStorageProvider(localDir, env.AUTH_CSRF_SECRET);
}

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
    storage: resolveStorageProvider(env),
    email: createEmailProvider({
      resendApiKey: env.RESEND_API_KEY,
      emailFrom: env.EMAIL_FROM,
    }),
    appOrigin: env.APP_ORIGIN,
  };

  globalForRuntime.__ghrRuntime = { dbHandle, deps };
  return deps;
}
