import {
  authRepository,
  settingsRepository,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import type { ConfirmPasswordResetInput, RequestPasswordResetInput } from '@ghr/shared';
import { AppError, assertCan, ERROR_CODES, validatePasswordPolicy } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { buildInvitationEmail, buildPasswordResetEmail } from '../../email/templates';
import { hashPassword } from '../../security/password';
import { assertRateLimit } from '../../security/rate-limiter';
import { generateOpaqueToken, sha256Hex } from '../../security/tokens';
import { dispatchTrackedEmail } from '../email/email.use-case';
import {
  assertStepUp,
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
  SESSION_POLICY,
} from '../../types';

// Always returns a generic confirmation to prevent account enumeration.
export async function requestPasswordResetUseCase(
  deps: CoreDeps,
  input: RequestPasswordResetInput,
  meta: RequestMeta,
): Promise<{ message: string; generatedForActiveUser: boolean }> {
  const normalizedEmail = input.email.trim().toLowerCase();
  await assertRateLimit(deps.rateLimiter, `pwreset:ip:${meta.ipAddress ?? 'unknown'}`, 5, 900);
  await assertRateLimit(deps.rateLimiter, `pwreset:account:${normalizedEmail}`, 3, 900);

  const pendingEmail = await withSystemContext(
    deps.db,
    async (
      tx,
    ): Promise<{
      to: string;
      fullName: string;
      hotelName: string;
      resetPath: string;
      userId: string;
    } | null> => {
      const found = await usersRepository.findByEmail(tx, normalizedEmail);
      if (found?.user.status === 'ACTIVE') {
        const settings = await settingsRepository.getHotelSettings(tx);
        const rawToken = generateOpaqueToken(32);
        const expiresAt = new Date(Date.now() + SESSION_POLICY.passwordResetTtlMs);
        await authRepository.createAuthToken(tx, {
          userId: found.user.id,
          purpose: 'PASSWORD_RESET',
          tokenHash: sha256Hex(rawToken),
          expiresAt,
          createdIp: meta.ipAddress,
        });
        await recordAudit(tx, {
          actorId: found.user.id,
          actorRole: found.user.role,
          action: 'PASSWORD_RESET_REQUESTED',
          entityType: 'user',
          entityId: found.user.id,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
        });
        return {
          to: found.user.email,
          fullName: found.user.fullName,
          hotelName: settings?.name ?? 'GHR Hotel',
          resetPath: `/reset-password/${rawToken}`,
          userId: found.user.id,
        };
      }
      return null;
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const generatedForActiveUser = pendingEmail !== null;

  if (pendingEmail !== null) {
    const origin = deps.appOrigin ?? 'http://localhost:3000';
    await dispatchTrackedEmail(deps, {
      to: pendingEmail.to,
      rendered: buildPasswordResetEmail({
        hotelName: pendingEmail.hotelName,
        fullName: pendingEmail.fullName,
        actionUrl: `${origin}${pendingEmail.resetPath}`,
        expiresLabel: '1 hora',
      }),
      entityType: 'user',
      entityId: pendingEmail.userId,
    });
  }

  return {
    message:
      'Si el correo está registrado y activo, administración podrá emitir o enviar el enlace de recuperación.',
    generatedForActiveUser,
  };
}

export async function generateOwnerResetLinkUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  targetUserId: string,
  meta: RequestMeta,
): Promise<{ resetPath: string; expiresAt: string }> {
  assertCan(session.actor, 'users:reset_password');
  assertStepUp(session);

  const result = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const target = await usersRepository.findById(tx, targetUserId);
      if (!target) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      if (target.user.status === 'DISABLED') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede generar recuperación para una cuenta desactivada.',
        );
      }

      const purpose = target.user.status === 'INVITED' ? 'INVITATION' : 'PASSWORD_RESET';
      const ttl =
        purpose === 'INVITATION'
          ? SESSION_POLICY.invitationTtlMs
          : SESSION_POLICY.passwordResetTtlMs;
      const rawToken = generateOpaqueToken(32);
      const expiresAt = new Date(Date.now() + ttl);
      const settings = await settingsRepository.getHotelSettings(tx);

      await authRepository.createAuthToken(tx, {
        userId: target.user.id,
        purpose,
        tokenHash: sha256Hex(rawToken),
        expiresAt,
        createdBy: session.actor.userId,
        createdIp: meta.ipAddress,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action:
          purpose === 'INVITATION' ? 'USER_INVITATION_REISSUED' : 'OWNER_GENERATED_PASSWORD_RESET',
        entityType: 'user',
        entityId: target.user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { targetEmail: target.user.email, expiresAt: expiresAt.toISOString() },
      });

      return {
        purpose,
        targetEmail: target.user.email,
        targetName: target.user.fullName,
        hotelName: settings?.name ?? 'GHR Hotel',
        resetPath: purpose === 'INVITATION' ? `/invite/${rawToken}` : `/reset-password/${rawToken}`,
        expiresAt: expiresAt.toISOString(),
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const origin = deps.appOrigin ?? 'http://localhost:3000';
  const rendered =
    result.purpose === 'INVITATION'
      ? buildInvitationEmail({
          hotelName: result.hotelName,
          fullName: result.targetName,
          actionUrl: `${origin}${result.resetPath}`,
          expiresLabel: '48 horas',
        })
      : buildPasswordResetEmail({
          hotelName: result.hotelName,
          fullName: result.targetName,
          actionUrl: `${origin}${result.resetPath}`,
          expiresLabel: '1 hora',
        });
  await dispatchTrackedEmail(deps, {
    to: result.targetEmail,
    rendered,
    entityType: 'user',
    entityId: targetUserId,
  });

  return {
    resetPath: result.resetPath,
    expiresAt: result.expiresAt,
  };
}

export async function confirmPasswordResetUseCase(
  deps: CoreDeps,
  input: ConfirmPasswordResetInput,
  meta: RequestMeta,
): Promise<void> {
  await assertRateLimit(deps.rateLimiter, `pwconfirm:ip:${meta.ipAddress ?? 'unknown'}`, 10, 900);

  await withSystemContext(
    deps.db,
    async (tx) => {
      const now = new Date();
      const tokenRow = await authRepository.findAuthTokenByHash(
        tx,
        sha256Hex(input.token),
        'PASSWORD_RESET',
      );

      if (!tokenRow || tokenRow.usedAt) {
        throw new AppError(
          ERROR_CODES.TOKEN_INVALID,
          'El enlace de recuperación no es válido o ya fue utilizado.',
        );
      }

      if (tokenRow.expiresAt.getTime() <= now.getTime()) {
        throw new AppError(
          ERROR_CODES.TOKEN_EXPIRED,
          'El enlace de recuperación expiró. Solicitá uno nuevo.',
        );
      }

      const found = await usersRepository.findById(tx, tokenRow.userId);
      if (found?.user.status !== 'ACTIVE') {
        throw new AppError(ERROR_CODES.TOKEN_INVALID, 'La cuenta no está activa.');
      }

      const settings = await settingsRepository.getHotelSettings(tx);
      const policy = validatePasswordPolicy(input.password, {
        email: found.user.email,
        fullName: found.user.fullName,
        hotelName: settings?.name,
      });
      if (!policy.valid) {
        throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'La contraseña no cumple la política.', {
          fieldErrors: { password: policy.violations },
        });
      }

      const consumed = await authRepository.consumeAuthToken(tx, tokenRow.id);
      if (!consumed) {
        throw new AppError(ERROR_CODES.TOKEN_INVALID, 'El enlace ya fue utilizado.');
      }

      const passwordHash = await hashPassword(input.password);
      await usersRepository.setNewPassword(tx, found.user.id, passwordHash);
      await authRepository.revokeAllUserSessions(tx, found.user.id, 'PASSWORD_RESET');

      await recordAudit(tx, {
        actorId: found.user.id,
        actorRole: found.user.role,
        action: 'PASSWORD_RESET_COMPLETED',
        entityType: 'user',
        entityId: found.user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
