import { type GhrDatabase, rateLimitRepository, withSystemContext } from '@ghr/db';
import { AppError, ERROR_CODES } from '@ghr/shared';
import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';

export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision>;
}

export class PostgresRateLimiter implements RateLimiter {
  constructor(private readonly db: GhrDatabase) {}

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision> {
    const result = await withSystemContext(this.db, (tx) =>
      rateLimitRepository.consume(tx, key, limit, windowSeconds * 1000),
    );
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((result.resetAt.getTime() - Date.now()) / 1000),
    );
    return {
      allowed: result.allowed,
      remaining: result.remaining,
      retryAfterSeconds,
    };
  }
}

export class UpstashRateLimiter implements RateLimiter {
  private readonly redis: Redis;
  private readonly cache = new Map<string, Ratelimit>();

  constructor(url: string, token: string) {
    this.redis = new Redis({ url, token });
  }

  async consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision> {
    const cacheKey = `${limit}:${windowSeconds}`;
    let limiter = this.cache.get(cacheKey);
    if (!limiter) {
      limiter = new Ratelimit({
        redis: this.redis,
        limiter: Ratelimit.slidingWindow(limit, `${windowSeconds} s`),
        prefix: 'ghr:rl',
      });
      this.cache.set(cacheKey, limiter);
    }

    const res = await limiter.limit(key);
    return {
      allowed: res.success,
      remaining: res.remaining,
      retryAfterSeconds: Math.max(1, Math.ceil((res.reset - Date.now()) / 1000)),
    };
  }
}

export class MemoryRateLimiter implements RateLimiter {
  private readonly buckets = new Map<string, { hits: number; resetAt: number }>();

  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitDecision> {
    const now = Date.now();
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      const resetAt = now + windowSeconds * 1000;
      this.buckets.set(key, { hits: 1, resetAt });
      return Promise.resolve({
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: windowSeconds,
      });
    }

    existing.hits += 1;
    return Promise.resolve({
      allowed: existing.hits <= limit,
      remaining: Math.max(0, limit - existing.hits),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    });
  }
}

export function createRateLimiter(
  db: GhrDatabase,
  config?: { upstashUrl?: string; upstashToken?: string },
): RateLimiter {
  if (config?.upstashUrl && config.upstashToken) {
    return new UpstashRateLimiter(config.upstashUrl, config.upstashToken);
  }
  return new PostgresRateLimiter(db);
}

export async function assertRateLimit(
  limiter: RateLimiter,
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const decision = await limiter.consume(key, limit, windowSeconds);
  if (!decision.allowed) {
    throw new AppError(
      ERROR_CODES.RATE_LIMITED,
      'Demasiados intentos en poco tiempo. Esperá unos minutos antes de reintentar.',
      { retryAfterSeconds: decision.retryAfterSeconds },
    );
  }
}
