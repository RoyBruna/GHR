import {
  authRepository,
  buildAuthActor,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import { AppError, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { verifyPassword } from '../../security/password';
import { generateOpaqueToken, sha256Hex } from '../../security/tokens';
import {
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
  SESSION_POLICY,
} from '../../types';

type TxOutcome<T> = { ok: true; value: T } | { ok: false; error: AppError };

export async function authenticateSessionUseCase(
  deps: CoreDeps,
  rawToken: string,
): Promise<AuthenticatedSession | null> {
  if (!rawToken || rawToken.length < 20) {
    return null;
  }

  return withSystemContext(
    deps.db,
    async (tx) => {
      const now = new Date();
      const session = await authRepository.findSessionByTokenHash(tx, sha256Hex(rawToken));
      if (!session || session.revokedAt) {
        return null;
      }

      if (
        session.absoluteExpiresAt.getTime() <= now.getTime() ||
        session.idleExpiresAt.getTime() <= now.getTime()
      ) {
        await authRepository.revokeSession(tx, session.id, 'EXPIRED');
        return null;
      }

      const found = await usersRepository.findById(tx, session.userId);
      if (found?.user.status !== 'ACTIVE') {
        await authRepository.revokeSession(tx, session.id, 'USER_INACTIVE');
        return null;
      }

      let idleExpiresAt = session.idleExpiresAt;
      if (
        session.clientType === 'WEB' &&
        now.getTime() - session.lastActivityAt.getTime() >= SESSION_POLICY.activityThrottleMs
      ) {
        const idleMs =
          found.user.role === 'OWNER' ? SESSION_POLICY.webOwnerIdleMs : SESSION_POLICY.webIdleMs;
        idleExpiresAt = new Date(
          Math.min(now.getTime() + idleMs, session.absoluteExpiresAt.getTime()),
        );
        await authRepository.touchSessionActivity(tx, session.id, now, idleExpiresAt);
      }

      const actor = buildAuthActor(found);

      return {
        sessionId: session.id,
        tokenFamilyId: session.tokenFamilyId,
        clientType: session.clientType,
        elevatedAt: session.elevatedAt,
        idleExpiresAt,
        absoluteExpiresAt: session.absoluteExpiresAt,
        actor,
        email: found.user.email,
        fullName: found.user.fullName,
        phone: found.user.phone,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function logoutSessionUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  meta: RequestMeta,
): Promise<void> {
  await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      await authRepository.revokeSession(tx, session.sessionId, 'USER_LOGOUT');
      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'LOGOUT',
        entityType: 'session',
        entityId: session.sessionId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export interface RotatedSessionResult {
  sessionId: string;
  sessionToken: string;
  refreshToken: string | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  elevatedAt: Date | null;
}

export async function refreshDesktopSessionUseCase(
  deps: CoreDeps,
  rawRefreshToken: string,
  meta: RequestMeta,
): Promise<RotatedSessionResult> {
  // Commit session family revocation and security audit before rejecting the request.
  const outcome = await withSystemContext<TxOutcome<RotatedSessionResult>>(
    deps.db,
    async (tx) => {
      const now = new Date();
      const existing = await authRepository.findSessionByRefreshTokenHash(
        tx,
        sha256Hex(rawRefreshToken),
      );

      if (existing?.clientType !== 'DESKTOP') {
        return {
          ok: false,
          error: new AppError(ERROR_CODES.UNAUTHORIZED, 'Sesión inválida o expirada.'),
        };
      }

      // Reuse detection: presenting an already rotated or revoked refresh token invalidates the entire family.
      if (existing.revokedAt) {
        await authRepository.revokeSessionFamily(tx, existing.tokenFamilyId, 'REFRESH_REUSE');
        await recordAudit(tx, {
          actorId: existing.userId,
          action: 'SESSION_REFRESH_REUSE_DETECTED',
          entityType: 'session',
          entityId: existing.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { tokenFamilyId: existing.tokenFamilyId },
        });
        return {
          ok: false,
          error: new AppError(
            ERROR_CODES.UNAUTHORIZED,
            'Se detectó un uso anómalo de la sesión. Volvé a iniciar sesión.',
          ),
        };
      }

      if (existing.absoluteExpiresAt.getTime() <= now.getTime()) {
        await authRepository.revokeSession(tx, existing.id, 'ABSOLUTE_EXPIRED');
        return {
          ok: false,
          error: new AppError(ERROR_CODES.UNAUTHORIZED, 'La sesión alcanzó su duración máxima.'),
        };
      }

      const found = await usersRepository.findById(tx, existing.userId);
      if (found?.user.status !== 'ACTIVE') {
        await authRepository.revokeSessionFamily(tx, existing.tokenFamilyId, 'USER_INACTIVE');
        return {
          ok: false,
          error: new AppError(ERROR_CODES.UNAUTHORIZED, 'La cuenta no se encuentra activa.'),
        };
      }

      await authRepository.revokeSession(tx, existing.id, 'ROTATED');

      const nextAccessToken = generateOpaqueToken(32);
      const nextRefreshToken = generateOpaqueToken(32);
      const idleExpiresAt = new Date(
        Math.min(
          now.getTime() + SESSION_POLICY.desktopAccessIdleMs,
          existing.absoluteExpiresAt.getTime(),
        ),
      );

      const nextSession = await authRepository.createSession(tx, {
        userId: existing.userId,
        tokenFamilyId: existing.tokenFamilyId,
        tokenHash: sha256Hex(nextAccessToken),
        refreshTokenHash: sha256Hex(nextRefreshToken),
        clientType: 'DESKTOP',
        deviceName: existing.deviceName,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        idleExpiresAt,
        absoluteExpiresAt: existing.absoluteExpiresAt,
        elevatedAt: existing.elevatedAt,
      });

      await recordAudit(tx, {
        actorId: found.user.id,
        actorRole: found.user.role,
        action: 'SESSION_REFRESHED',
        entityType: 'session',
        entityId: nextSession.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { previousSessionId: existing.id },
      });

      return {
        ok: true,
        value: {
          sessionId: nextSession.id,
          sessionToken: nextAccessToken,
          refreshToken: nextRefreshToken,
          idleExpiresAt,
          absoluteExpiresAt: existing.absoluteExpiresAt,
          elevatedAt: existing.elevatedAt,
        },
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  if (!outcome.ok) {
    throw outcome.error;
  }
  return outcome.value;
}

export async function elevateSessionUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  password: string,
  meta: RequestMeta,
): Promise<RotatedSessionResult> {
  const outcome = await withSystemContext<TxOutcome<RotatedSessionResult>>(
    deps.db,
    async (tx) => {
      const now = new Date();
      const found = await usersRepository.findById(tx, session.actor.userId);
      if (found?.user.status !== 'ACTIVE' || !found.user.passwordHash) {
        return {
          ok: false,
          error: new AppError(ERROR_CODES.UNAUTHORIZED, 'Sesión inválida.'),
        };
      }

      const ok = await verifyPassword(found.user.passwordHash, password);
      if (!ok) {
        await recordAudit(tx, {
          actorId: session.actor.userId,
          actorRole: session.actor.role,
          action: 'SESSION_ELEVATION_FAILED',
          entityType: 'session',
          entityId: session.sessionId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        return {
          ok: false,
          error: new AppError(
            ERROR_CODES.INVALID_CREDENTIALS,
            'La contraseña actual no es correcta.',
          ),
        };
      }

      // Rotate session token on privilege elevation to mitigate session fixation.
      await authRepository.revokeSession(tx, session.sessionId, 'ELEVATION_ROTATED');

      const nextToken = generateOpaqueToken(32);
      const nextRefresh = session.clientType === 'DESKTOP' ? generateOpaqueToken(32) : null;

      const rotated = await authRepository.createSession(tx, {
        userId: session.actor.userId,
        tokenFamilyId: session.tokenFamilyId,
        tokenHash: sha256Hex(nextToken),
        refreshTokenHash: nextRefresh ? sha256Hex(nextRefresh) : null,
        clientType: session.clientType,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        idleExpiresAt: session.idleExpiresAt,
        absoluteExpiresAt: session.absoluteExpiresAt,
        elevatedAt: now,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SESSION_ELEVATED',
        entityType: 'session',
        entityId: rotated.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { previousSessionId: session.sessionId },
      });

      return {
        ok: true,
        value: {
          sessionId: rotated.id,
          sessionToken: nextToken,
          refreshToken: nextRefresh,
          idleExpiresAt: rotated.idleExpiresAt,
          absoluteExpiresAt: rotated.absoluteExpiresAt,
          elevatedAt: now,
        },
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  if (!outcome.ok) {
    throw outcome.error;
  }
  return outcome.value;
}
