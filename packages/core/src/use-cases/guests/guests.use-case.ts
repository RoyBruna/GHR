import { guestsRepository, mapGuestToDto, reservationsRepository, withAuthContext } from '@ghr/db';
import type {
  AnonymizeGuestInput,
  CreateGuestInput,
  GuestDto,
  ListGuestsQuery,
  PaginatedResult,
  UpdateGuestInput,
} from '@ghr/shared';
import { AppError, assertCan, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import {
  assertStepUp,
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
} from '../../types';

export async function listGuestsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListGuestsQuery,
): Promise<PaginatedResult<GuestDto>> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(deps.db, session.actor, async (tx) => guestsRepository.list(tx, query), {
    enforceAppRole: deps.enforceAppRole,
  });
}

export async function getGuestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  guestId: string,
): Promise<GuestDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const guest = await guestsRepository.findById(tx, guestId);
      if (!guest) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
      }
      return mapGuestToDto(guest);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createGuestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateGuestInput,
  meta: RequestMeta,
): Promise<GuestDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const created = await guestsRepository.create(tx, {
        fullName: input.fullName,
        documentType: input.documentType,
        documentNumber: input.documentNumber,
        nationality: input.nationality,
        email: input.email ?? null,
        phone: input.phone ?? null,
        notes: input.notes ?? null,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'GUEST_CREATED',
        entityType: 'guest',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          documentType: created.documentType,
          nationality: created.nationality.trim(),
        },
      });

      return mapGuestToDto(created);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateGuestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  guestId: string,
  input: UpdateGuestInput,
  meta: RequestMeta,
): Promise<GuestDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await guestsRepository.findById(tx, guestId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
      }
      if (existing.anonymizedAt) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede modificar un registro de huésped anonimizado.',
        );
      }

      const updated = await guestsRepository.update(tx, guestId, {
        fullName: input.fullName,
        documentType: input.documentType,
        documentNumber: input.documentNumber,
        nationality: input.nationality,
        email: input.email,
        phone: input.phone,
        notes: input.notes,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'GUEST_UPDATED',
        entityType: 'guest',
        entityId: guestId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          updatedFields: Object.keys(input),
          nationality: updated.nationality.trim(),
        },
      });

      return mapGuestToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function deleteGuestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  guestId: string,
  meta: RequestMeta,
): Promise<void> {
  if (session.actor.role !== 'OWNER') {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'Solo el propietario puede eliminar registros de huéspedes.',
    );
  }

  await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await guestsRepository.findById(tx, guestId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
      }

      const hasActive = await reservationsRepository.hasActiveForGuest(tx, guestId);
      if (hasActive) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede eliminar un huésped con reservas vigentes o check-in activo.',
        );
      }

      await guestsRepository.softDelete(tx, guestId);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'GUEST_DELETED',
        entityType: 'guest',
        entityId: guestId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function anonymizeGuestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  guestId: string,
  input: AnonymizeGuestInput,
  meta: RequestMeta,
): Promise<GuestDto> {
  assertCan(session.actor, 'guests:anonymize');
  assertStepUp(session);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await guestsRepository.findById(tx, guestId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
      }
      if (existing.anonymizedAt) {
        throw new AppError(ERROR_CODES.CONFLICT, 'Este huésped ya fue anonimizado.');
      }

      const hasCheckedIn = await reservationsRepository.hasActiveCheckedInForGuest(tx, guestId);
      if (hasCheckedIn) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede anonimizar un huésped con estadía activa (check-in).',
        );
      }

      const anonymized = await guestsRepository.anonymize(tx, guestId);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'GUEST_ANONYMIZED',
        entityType: 'guest',
        entityId: guestId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          reason: input.reason,
          preservedNationality: anonymized.nationality.trim(),
        },
      });

      return mapGuestToDto(anonymized);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
