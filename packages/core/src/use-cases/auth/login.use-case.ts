import { authRepository, buildAuthActor, usersRepository, withSystemContext } from '@ghr/db';
import type { AuthUserDto, LoginInput } from '@ghr/shared';
import { AppError, can, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { verifyDummyPassword, verifyPassword } from '../../security/password';
import { assertRateLimit } from '../../security/rate-limiter';
import { generateOpaqueToken, sha256Hex } from '../../security/tokens';
import { type CoreDeps, type RequestMeta, SESSION_POLICY } from '../../types';

const GENERIC_AUTH_FAILURE_MESSAGE = 'Credenciales inválidas o cuenta bloqueada temporalmente.';

function computeLockoutUntil(failedAttempts: number, now: Date): Date | null {
  if (failedAttempts >= 10) {
    return new Date(now.getTime() + 60 * 60 * 1000);
  }
  if (failedAttempts >= 8) {
    return new Date(now.getTime() + 30 * 60 * 1000);
  }
  if (failedAttempts >= 5) {
    return new Date(now.getTime() + 15 * 60 * 1000);
  }
  return null;
}

export interface LoginResult {
  sessionId: string;
  sessionToken: string;
  refreshToken: string | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  elevatedAt: Date;
  user: AuthUserDto;
}

type TxOutcome<T> = { ok: true; value: T } | { ok: false; error: AppError };

export async function loginUseCase(
  deps: CoreDeps,
  input: LoginInput,
  meta: RequestMeta,
): Promise<LoginResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const ipKey = meta.ipAddress ?? 'unknown';

  await assertRateLimit(deps.rateLimiter, `login:ip:${ipKey}`, 10, 900);
  await assertRateLimit(deps.rateLimiter, `login:account:${normalizedEmail}`, 5, 900);

  // Return errors from the transaction instead of throwing so lockout counters and audit records commit.
  const outcome = await withSystemContext<TxOutcome<LoginResult>>(
    deps.db,
    async (tx) => {
      const now = new Date();
      const found = await usersRepository.findByEmail(tx, normalizedEmail);

      if (found?.user.status !== 'ACTIVE' || !found.user.passwordHash) {
        await verifyDummyPassword(input.password);
        await recordAudit(tx, {
          actorId: found?.user.id ?? null,
          actorRole: found?.user.role ?? null,
          action: 'LOGIN_FAILED',
          entityType: 'session',
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { reason: 'unknown_or_inactive', clientType: input.clientType },
        });
        return {
          ok: false,
          error: new AppError(ERROR_CODES.INVALID_CREDENTIALS, GENERIC_AUTH_FAILURE_MESSAGE),
        };
      }

      if (found.user.lockedUntil && found.user.lockedUntil.getTime() > now.getTime()) {
        await verifyDummyPassword(input.password);
        await recordAudit(tx, {
          actorId: found.user.id,
          actorRole: found.user.role,
          action: 'LOGIN_BLOCKED_LOCKOUT',
          entityType: 'user',
          entityId: found.user.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { lockedUntil: found.user.lockedUntil.toISOString() },
        });
        return {
          ok: false,
          error: new AppError(ERROR_CODES.INVALID_CREDENTIALS, GENERIC_AUTH_FAILURE_MESSAGE),
        };
      }

      const validPassword = await verifyPassword(found.user.passwordHash, input.password);
      if (!validPassword) {
        const nextAttempts = found.user.failedLoginAttempts + 1;
        const lockedUntil = computeLockoutUntil(nextAttempts, now);
        await usersRepository.recordFailedLogin(tx, found.user.id, nextAttempts, lockedUntil);
        await recordAudit(tx, {
          actorId: found.user.id,
          actorRole: found.user.role,
          action: lockedUntil ? 'ACCOUNT_LOCKED' : 'LOGIN_FAILED',
          entityType: 'user',
          entityId: found.user.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            attempts: nextAttempts,
            lockedUntil: lockedUntil ? lockedUntil.toISOString() : null,
            clientType: input.clientType,
          },
        });
        return {
          ok: false,
          error: new AppError(ERROR_CODES.INVALID_CREDENTIALS, GENERIC_AUTH_FAILURE_MESSAGE),
        };
      }

      const actor = buildAuthActor(found);
      if (input.clientType === 'DESKTOP' && !can(actor, 'desktop:use')) {
        await recordAudit(tx, {
          actorId: found.user.id,
          actorRole: found.user.role,
          action: 'DESKTOP_LOGIN_DENIED',
          entityType: 'session',
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { role: found.user.role },
        });
        return {
          ok: false,
          error: new AppError(
            ERROR_CODES.FORBIDDEN,
            'Tu perfil no tiene autorización para iniciar sesión en la aplicación de recepción.',
          ),
        };
      }

      const sessionToken = generateOpaqueToken(32);
      const refreshToken = input.clientType === 'DESKTOP' ? generateOpaqueToken(32) : null;

      const idleMs =
        input.clientType === 'DESKTOP'
          ? SESSION_POLICY.desktopAccessIdleMs
          : found.user.role === 'OWNER'
            ? SESSION_POLICY.webOwnerIdleMs
            : SESSION_POLICY.webIdleMs;

      const absoluteMs =
        input.clientType === 'DESKTOP'
          ? SESSION_POLICY.desktopAbsoluteMs
          : SESSION_POLICY.webAbsoluteMs;

      const idleExpiresAt = new Date(now.getTime() + idleMs);
      const absoluteExpiresAt = new Date(now.getTime() + absoluteMs);

      const session = await authRepository.createSession(tx, {
        userId: found.user.id,
        tokenHash: sha256Hex(sessionToken),
        refreshTokenHash: refreshToken ? sha256Hex(refreshToken) : null,
        clientType: input.clientType,
        deviceName: input.deviceName ?? null,
        userAgent: meta.userAgent,
        ipAddress: meta.ipAddress,
        idleExpiresAt,
        absoluteExpiresAt,
        elevatedAt: now,
      });

      await usersRepository.recordSuccessfulLogin(tx, found.user.id);

      await recordAudit(tx, {
        actorId: found.user.id,
        actorRole: found.user.role,
        action: 'LOGIN_SUCCESS',
        entityType: 'session',
        entityId: session.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          clientType: input.clientType,
          deviceName: input.deviceName ?? null,
        },
      });

      return {
        ok: true,
        value: {
          sessionId: session.id,
          sessionToken,
          refreshToken,
          idleExpiresAt,
          absoluteExpiresAt,
          elevatedAt: now,
          user: {
            id: found.user.id,
            email: found.user.email,
            fullName: found.user.fullName,
            phone: found.user.phone,
            role: found.user.role,
            status: found.user.status,
            primaryAreaId: actor.primaryAreaId,
            managedAreaIds: actor.managedAreaIds,
            assignedAreaIds: actor.assignedAreaIds,
            isFrontDesk: actor.isFrontDesk,
          },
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
