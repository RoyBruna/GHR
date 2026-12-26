import { and, eq, gt } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { idempotencyKeys } from '../schema/tables';

export const idempotencyRepository = {
  async find(
    db: DbExecutor,
    actorId: string,
    key: string,
  ): Promise<typeof idempotencyKeys.$inferSelect | null> {
    const now = new Date();
    const [row] = await db
      .select()
      .from(idempotencyKeys)
      .where(
        and(
          eq(idempotencyKeys.actorId, actorId),
          eq(idempotencyKeys.key, key),
          gt(idempotencyKeys.expiresAt, now),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async save(
    db: DbExecutor,
    input: {
      actorId: string;
      key: string;
      endpoint: string;
      requestHash: string;
      responseStatus: number;
      responseBody: Record<string, unknown>;
      expiresAt: Date;
    },
  ): Promise<void> {
    await db
      .insert(idempotencyKeys)
      .values({
        actorId: input.actorId,
        key: input.key,
        endpoint: input.endpoint,
        requestHash: input.requestHash,
        responseStatus: input.responseStatus,
        responseBody: input.responseBody,
        expiresAt: input.expiresAt,
      })
      .onConflictDoUpdate({
        target: [idempotencyKeys.actorId, idempotencyKeys.key],
        set: {
          endpoint: input.endpoint,
          requestHash: input.requestHash,
          responseStatus: input.responseStatus,
          responseBody: input.responseBody,
          expiresAt: input.expiresAt,
          createdAt: new Date(),
        },
      });
  },
};
