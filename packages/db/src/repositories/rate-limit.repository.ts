import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { rateLimitBuckets } from '../schema/tables';

export interface RateLimitCheckResult {
  allowed: boolean;
  remaining: number;
  resetAt: Date;
}

export const rateLimitRepository = {
  async consume(
    db: DbExecutor,
    bucketKey: string,
    limit: number,
    windowMs: number,
  ): Promise<RateLimitCheckResult> {
    const now = new Date();
    const nextResetAt = new Date(now.getTime() + windowMs);

    const [row] = await db
      .insert(rateLimitBuckets)
      .values({
        bucketKey,
        hits: 1,
        resetAt: nextResetAt,
      })
      .onConflictDoUpdate({
        target: rateLimitBuckets.bucketKey,
        set: {
          hits: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${now.toISOString()}::timestamptz THEN 1 ELSE ${rateLimitBuckets.hits} + 1 END`,
          resetAt: sql`CASE WHEN ${rateLimitBuckets.resetAt} <= ${now.toISOString()}::timestamptz THEN ${nextResetAt.toISOString()}::timestamptz ELSE ${rateLimitBuckets.resetAt} END`,
        },
      })
      .returning();

    const hits = row?.hits ?? 1;
    const resetAt = row?.resetAt ?? nextResetAt;

    return {
      allowed: hits <= limit,
      remaining: Math.max(0, limit - hits),
      resetAt,
    };
  },
};
