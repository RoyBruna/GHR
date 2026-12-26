import {
  authRepository,
  mapUserWithAreasToDto,
  settingsRepository,
  usersRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  ChangeUserRoleInput,
  ChangeUserStatusInput,
  CreateUserInput,
  ListUsersQuery,
  PaginatedResult,
  UpdateUserInput,
  UserDto,
} from '@ghr/shared';
import { AppError, assertCan, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import { buildInvitationEmail } from '../../email/templates';
import { generateOpaqueToken, sha256Hex } from '../../security/tokens';
import { dispatchTrackedEmail } from '../email/email.use-case';
import {
  assertStepUp,
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
  SESSION_POLICY,
} from '../../types';

export async function listUsersUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListUsersQuery,
): Promise<PaginatedResult<UserDto>> {
  assertCan(session.actor, 'users:read');

  return withAuthContext(deps.db, session.actor, (tx) => usersRepository.list(tx, query), {
    enforceAppRole: deps.enforceAppRole,
  });
}

export async function getUserByIdUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  userId: string,
): Promise<UserDto> {
  assertCan(session.actor, 'users:read');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const found = await usersRepository.findById(tx, userId);
      if (!found) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      return mapUserWithAreasToDto(found);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createUserInvitationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateUserInput,
  meta: RequestMeta,
): Promise<{ user: UserDto; invitationPath: string; expiresAt: string }> {
  assertCan(session.actor, 'users:create');
  assertStepUp(session);

  const result = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await usersRepository.findByEmail(tx, input.email);
      if (existing) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'Ya existe una cuenta activa o invitada con ese correo electrónico.',
        );
      }

      if (input.primaryAreaId) {
        const area = await settingsRepository.findWorkAreaById(tx, input.primaryAreaId);
        if (!area) {
          throw new AppError(ERROR_CODES.VALIDATION_ERROR, 'El área principal no existe.');
        }
      }

      const created = await usersRepository.create(tx, {
        email: input.email,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: input.role,
        status: 'INVITED',
        primaryAreaId: input.primaryAreaId ?? null,
        areaAssignments: input.areaAssignments,
      });

      const rawToken = generateOpaqueToken(32);
      const expiresAt = new Date(Date.now() + SESSION_POLICY.invitationTtlMs);
      await authRepository.createAuthToken(tx, {
        userId: created.user.id,
        purpose: 'INVITATION',
        tokenHash: sha256Hex(rawToken),
        expiresAt,
        createdBy: session.actor.userId,
        createdIp: meta.ipAddress,
      });

      const settings = await settingsRepository.getHotelSettings(tx);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'USER_INVITED',
        entityType: 'user',
        entityId: created.user.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          email: created.user.email,
          role: created.user.role,
          primaryAreaId: created.user.primaryAreaId,
        },
      });

      return {
        user: mapUserWithAreasToDto(created),
        invitationPath: `/invite/${rawToken}`,
        expiresAt: expiresAt.toISOString(),
        hotelName: settings?.name ?? 'GHR Hotel',
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const origin = deps.appOrigin ?? 'http://localhost:3000';
  await dispatchTrackedEmail(deps, {
    to: result.user.email,
    rendered: buildInvitationEmail({
      hotelName: result.hotelName,
      fullName: result.user.fullName,
      actionUrl: `${origin}${result.invitationPath}`,
      expiresLabel: '48 horas',
    }),
    entityType: 'user',
    entityId: result.user.id,
  });

  return {
    user: result.user,
    invitationPath: result.invitationPath,
    expiresAt: result.expiresAt,
  };
}

export async function updateUserUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  userId: string,
  input: UpdateUserInput,
  meta: RequestMeta,
): Promise<UserDto> {
  assertCan(session.actor, 'users:update');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const before = await usersRepository.findById(tx, userId);
      if (!before) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }

      const updated = await usersRepository.updateProfile(tx, userId, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'USER_UPDATED',
        entityType: 'user',
        entityId: userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          before: {
            fullName: before.user.fullName,
            primaryAreaId: before.user.primaryAreaId,
          },
          after: {
            fullName: updated.user.fullName,
            primaryAreaId: updated.user.primaryAreaId,
          },
        },
      });

      return mapUserWithAreasToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function changeUserRoleUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  userId: string,
  input: ChangeUserRoleInput,
  meta: RequestMeta,
): Promise<UserDto> {
  assertCan(session.actor, 'users:change_role');
  assertStepUp(session);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const target = await usersRepository.findById(tx, userId);
      if (!target) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }

      if (target.user.role === 'OWNER' && input.role !== 'OWNER') {
        const ownersCount = await usersRepository.countActiveOwners(tx);
        if (ownersCount <= 1) {
          throw new AppError(
            ERROR_CODES.BUSINESS_RULE_VIOLATION,
            'No se puede degradar al último OWNER activo del sistema.',
          );
        }
      }

      await usersRepository.updateRole(tx, userId, input.role, input.expectedVersion);
      await authRepository.revokeAllUserSessions(tx, userId, 'ROLE_CHANGED');

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'USER_ROLE_CHANGED',
        entityType: 'user',
        entityId: userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { previousRole: target.user.role, newRole: input.role },
      });

      const refreshed = await usersRepository.findById(tx, userId);
      if (!refreshed) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      return mapUserWithAreasToDto(refreshed);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function changeUserStatusUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  userId: string,
  input: ChangeUserStatusInput,
  meta: RequestMeta,
): Promise<UserDto> {
  assertCan(session.actor, 'users:change_status');
  assertStepUp(session);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const target = await usersRepository.findById(tx, userId);
      if (!target) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }

      if (target.user.status === 'INVITED' && input.status === 'ACTIVE') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'Una cuenta invitada solo se activa cuando el empleado define su contraseña.',
        );
      }

      if (input.status === 'DISABLED') {
        if (userId === session.actor.userId) {
          throw new AppError(
            ERROR_CODES.BUSINESS_RULE_VIOLATION,
            'No podés desactivar tu propia cuenta.',
          );
        }
        if (target.user.role === 'OWNER') {
          const ownersCount = await usersRepository.countActiveOwners(tx);
          if (ownersCount <= 1) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'No se puede desactivar al último OWNER activo.',
            );
          }
        }
      }

      await usersRepository.updateStatus(tx, userId, input.status, input.expectedVersion);
      if (input.status === 'DISABLED') {
        await authRepository.revokeAllUserSessions(tx, userId, 'USER_DISABLED');
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: input.status === 'DISABLED' ? 'USER_DISABLED' : 'USER_REACTIVATED',
        entityType: 'user',
        entityId: userId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { previousStatus: target.user.status, newStatus: input.status },
      });

      const refreshed = await usersRepository.findById(tx, userId);
      if (!refreshed) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      return mapUserWithAreasToDto(refreshed);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
