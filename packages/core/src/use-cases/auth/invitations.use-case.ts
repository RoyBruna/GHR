import { authRepository, settingsRepository, usersRepository, withSystemContext } from '@ghr/db';
import type { AcceptInvitationInput } from '@ghr/shared';
import { AppError, ERROR_CODES, validatePasswordPolicy } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { hashPassword } from '../../security/password';
import { assertRateLimit } from '../../security/rate-limiter';
import { sha256Hex } from '../../security/tokens';
import type { CoreDeps, RequestMeta } from '../../types';

export async function acceptInvitationUseCase(
  deps: CoreDeps,
  input: AcceptInvitationInput,
  meta: RequestMeta,
): Promise<{ userId: string; email: string }> {
  await assertRateLimit(deps.rateLimiter, `invite:ip:${meta.ipAddress ?? 'unknown'}`, 10, 900);

  return withSystemContext(
    deps.db,
    async (tx) => {
      const now = new Date();
      const tokenRow = await authRepository.findAuthTokenByHash(
        tx,
        sha256Hex(input.token),
        'INVITATION',
      );

      if (!tokenRow || tokenRow.usedAt) {
        throw new AppError(
          ERROR_CODES.TOKEN_INVALID,
          'El enlace de invitación no es válido o ya fue utilizado.',
        );
      }

      if (tokenRow.expiresAt.getTime() <= now.getTime()) {
        throw new AppError(
          ERROR_CODES.TOKEN_EXPIRED,
          'El enlace de invitación expiró. Solicitá uno nuevo a administración.',
        );
      }

      const found = await usersRepository.findById(tx, tokenRow.userId);
      if (found?.user.status !== 'INVITED') {
        throw new AppError(
          ERROR_CODES.TOKEN_INVALID,
          'La cuenta ya fue activada o no está habilitada.',
        );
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
      await usersRepository.activateWithPassword(tx, found.user.id, passwordHash);

      await recordAudit(tx, {
        actorId: found.user.id,
        actorRole: found.user.role,
        action: 'USER_INVITATION_ACCEPTED',
        entityType: 'user',
        entityId: found.user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      return { userId: found.user.id, email: found.user.email };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
