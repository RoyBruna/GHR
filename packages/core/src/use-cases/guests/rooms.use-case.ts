import {
  mapRoomToDto,
  reservationsRepository,
  roomsRepository,
  settingsRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  CreateRoomInput,
  ListRoomsQuery,
  RoomDto,
  UpdateRoomInput,
  UpdateRoomStatusInput,
} from '@ghr/shared';
import { AppError, assertCan, can, ERROR_CODES } from '@ghr/shared';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

export async function listRoomsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query?: ListRoomsQuery,
): Promise<RoomDto[]> {
  if (!can(session.actor, 'rooms:operate') && !can(session.actor, 'rooms:manage')) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'No tenés permisos suficientes para consultar habitaciones.',
    );
  }

  return withAuthContext(deps.db, session.actor, async (tx) => roomsRepository.list(tx, query), {
    enforceAppRole: deps.enforceAppRole,
  });
}

export async function createRoomUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateRoomInput,
  meta: RequestMeta,
): Promise<RoomDto> {
  assertCan(session.actor, 'rooms:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await roomsRepository.findByNumber(tx, input.roomNumber);
      if (existing) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          `Ya existe una habitación con el número ${input.roomNumber}.`,
        );
      }

      const settings = await settingsRepository.getHotelSettings(tx);
      const activeCount = await roomsRepository.countActive(tx);
      if (settings && activeCount >= settings.totalRooms) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          `No se pueden cargar más de ${settings.totalRooms} habitaciones según la configuración del hotel.`,
        );
      }

      const created = await roomsRepository.create(tx, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROOM_CREATED',
        entityType: 'room',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          roomNumber: created.roomNumber,
          floorOrWing: created.floorOrWing,
          roomType: created.roomType,
          maxCapacity: created.maxCapacity,
          status: created.status,
        },
      });

      return mapRoomToDto(created);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateRoomUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  roomId: string,
  input: UpdateRoomInput,
  meta: RequestMeta,
): Promise<RoomDto> {
  assertCan(session.actor, 'rooms:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const before = await roomsRepository.findById(tx, roomId);
      if (!before) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }

      if (input.roomNumber && input.roomNumber.trim() !== before.roomNumber) {
        const duplicate = await roomsRepository.findByNumber(tx, input.roomNumber);
        if (duplicate) {
          throw new AppError(
            ERROR_CODES.CONFLICT,
            `Ya existe una habitación con el número ${input.roomNumber}.`,
          );
        }
      }

      const updated = await roomsRepository.update(tx, roomId, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROOM_UPDATED',
        entityType: 'room',
        entityId: roomId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          before: {
            roomNumber: before.roomNumber,
            floorOrWing: before.floorOrWing,
            roomType: before.roomType,
            maxCapacity: before.maxCapacity,
          },
          after: {
            roomNumber: updated.roomNumber,
            floorOrWing: updated.floorOrWing,
            roomType: updated.roomType,
            maxCapacity: updated.maxCapacity,
          },
        },
      });

      return mapRoomToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateRoomStatusUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  roomId: string,
  input: UpdateRoomStatusInput,
  meta: RequestMeta,
): Promise<RoomDto> {
  assertCan(session.actor, 'rooms:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const before = await roomsRepository.findById(tx, roomId);
      if (!before) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }

      if (input.status === 'AVAILABLE' || input.status === 'MAINTENANCE') {
        const hasCheckedIn = await reservationsRepository.hasActiveCheckedInForRoom(tx, roomId);
        if (hasCheckedIn) {
          throw new AppError(
            ERROR_CODES.BUSINESS_RULE_VIOLATION,
            'La habitación tiene una estadía activa (check-in). Realizá el check-out antes de cambiar su estado.',
          );
        }
      }

      const updated = await roomsRepository.updateStatus(tx, roomId, input.status, {
        expectedVersion: input.expectedVersion,
        notes: input.notes,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROOM_STATUS_CHANGED',
        entityType: 'room',
        entityId: roomId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          roomNumber: updated.roomNumber,
          fromStatus: before.status,
          toStatus: updated.status,
        },
      });

      return mapRoomToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function deleteRoomUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  roomId: string,
  meta: RequestMeta,
): Promise<void> {
  assertCan(session.actor, 'rooms:manage');

  await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await roomsRepository.findById(tx, roomId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }

      const hasActive = await reservationsRepository.hasActiveForRoom(tx, roomId);
      if (hasActive) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede eliminar una habitación con reservas vigentes o huéspedes alojados.',
        );
      }

      await roomsRepository.softDelete(tx, roomId);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROOM_DELETED',
        entityType: 'room',
        entityId: roomId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { roomNumber: existing.roomNumber },
      });
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
