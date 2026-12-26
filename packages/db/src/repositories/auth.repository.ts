import type { AuthTokenPurpose, ClientType } from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { authTokens, sessions } from '../schema/tables';
import { sanitizeIpAddress } from '../utils/ip';

export const authRepository = {
  async createSession(
    db: DbExecutor,
    input: {
      userId: string;
      tokenFamilyId?: string;
      tokenHash: string;
      refreshTokenHash?: string | null;
      clientType: ClientType;
      deviceName?: string | null;
      userAgent?: string | null;
      ipAddress?: string | null;
      idleExpiresAt: Date;
      absoluteExpiresAt: Date;
      elevatedAt?: Date | null;
    },
  ): Promise<typeof sessions.$inferSelect> {
    const [created] = await db
      .insert(sessions)
      .values({
        id: generateUuidV7(),
        userId: input.userId,
        tokenFamilyId: input.tokenFamilyId ?? generateUuidV7(),
        tokenHash: input.tokenHash,
        refreshTokenHash: input.refreshTokenHash ?? null,
        clientType: input.clientType,
        deviceName: input.deviceName ?? null,
        userAgent: input.userAgent ?? null,
        ipAddress: sanitizeIpAddress(input.ipAddress),
        idleExpiresAt: input.idleExpiresAt,
        absoluteExpiresAt: input.absoluteExpiresAt,
        elevatedAt: input.elevatedAt ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear la sesión.');
    }
    return created;
  },

  async findSessionByTokenHash(
    db: DbExecutor,
    tokenHash: string,
  ): Promise<typeof sessions.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    return row ?? null;
  },

  async findSessionByRefreshTokenHash(
    db: DbExecutor,
    refreshTokenHash: string,
  ): Promise<typeof sessions.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.refreshTokenHash, refreshTokenHash))
      .limit(1);
    return row ?? null;
  },

  async touchSessionActivity(
    db: DbExecutor,
    sessionId: string,
    lastActivityAt: Date,
    idleExpiresAt: Date,
  ): Promise<void> {
    await db
      .update(sessions)
      .set({ lastActivityAt, idleExpiresAt })
      .where(eq(sessions.id, sessionId));
  },

  async revokeSession(db: DbExecutor, sessionId: string, reason: string): Promise<void> {
    await db
      .update(sessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
  },

  async revokeSessionFamily(db: DbExecutor, tokenFamilyId: string, reason: string): Promise<void> {
    await db
      .update(sessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(sessions.tokenFamilyId, tokenFamilyId), isNull(sessions.revokedAt)));
  },

  async revokeAllUserSessions(db: DbExecutor, userId: string, reason: string): Promise<void> {
    await db
      .update(sessions)
      .set({ revokedAt: new Date(), revokeReason: reason })
      .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
  },

  async createAuthToken(
    db: DbExecutor,
    input: {
      userId: string;
      purpose: AuthTokenPurpose;
      tokenHash: string;
      expiresAt: Date;
      createdBy?: string | null;
      createdIp?: string | null;
    },
  ): Promise<typeof authTokens.$inferSelect> {
    // Invalidate prior unused tokens of the same purpose to keep a single active link per user.
    await db
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(
        and(
          eq(authTokens.userId, input.userId),
          eq(authTokens.purpose, input.purpose),
          isNull(authTokens.usedAt),
        ),
      );

    const [created] = await db
      .insert(authTokens)
      .values({
        id: generateUuidV7(),
        userId: input.userId,
        purpose: input.purpose,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        createdBy: input.createdBy ?? null,
        createdIp: sanitizeIpAddress(input.createdIp),
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo emitir el token.');
    }
    return created;
  },

  async findAuthTokenByHash(
    db: DbExecutor,
    tokenHash: string,
    purpose: AuthTokenPurpose,
  ): Promise<typeof authTokens.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(authTokens)
      .where(and(eq(authTokens.tokenHash, tokenHash), eq(authTokens.purpose, purpose)))
      .limit(1);
    return row ?? null;
  },

  async consumeAuthToken(db: DbExecutor, tokenId: string): Promise<boolean> {
    const [consumed] = await db
      .update(authTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(authTokens.id, tokenId), isNull(authTokens.usedAt)))
      .returning();
    return Boolean(consumed);
  },
};
