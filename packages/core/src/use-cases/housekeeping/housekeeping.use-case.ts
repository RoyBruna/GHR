import {
  housekeepingRepository,
  mapRoomToDto,
  roomsRepository,
  settingsRepository,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import type {
  CreateHousekeepingTaskInput,
  HousekeepingBoardDto,
  HousekeepingTaskDto,
  ListHousekeepingQuery,
  RoomDto,
  UpdateHousekeepingTaskInput,
  UpdateRoomHousekeepingInput,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  assertHousekeepingStatusTransition,
  assertHousekeepingTaskTransition,
  ERROR_CODES,
  getTodayDateOnlyInTimeZone,
  taskStatusToRoomHousekeepingStatus,
} from '@ghr/shared';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

async function isHousekeepingMemberOrElevated(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<boolean> {
  if (
    session.actor.role === 'OWNER' ||
    session.actor.role === 'MANAGER' ||
    session.actor.isFrontDesk
  ) {
    return true;
  }

  return withSystemContext(
    deps.db,
    async (tx) => {
      const area = await settingsRepository.findWorkAreaByCode(tx, 'HOUSEKEEPING');
      if (!area) {
        return false;
      }
      return (
        session.actor.primaryAreaId === area.id || session.actor.assignedAreaIds.includes(area.id)
      );
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

async function assertCanOperateHousekeeping(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<void> {
  assertCan(session.actor, 'housekeeping:read');
  const allowed = await isHousekeepingMemberOrElevated(deps, session);
  if (!allowed) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'Solo recepción, housekeeping, jefes de turno o el propietario pueden acceder a limpieza.',
    );
  }
}

export async function getHousekeepingBoardUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListHousekeepingQuery,
): Promise<HousekeepingBoardDto> {
  await assertCanOperateHousekeeping(deps, session);

  const staffOptions = await withSystemContext(
    deps.db,
    async (tx) => {
      const hkArea = await settingsRepository.findWorkAreaByCode(tx, 'HOUSEKEEPING');
      const usersPage = await usersRepository.list(tx, {
        page: 1,
        pageSize: 100,
        status: 'ACTIVE',
        ...(hkArea ? { areaId: hkArea.id } : {}),
      });
      return usersPage.items.map((u) => ({
        id: u.id,
        fullName: u.fullName,
        role: u.role,
      }));
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const targetDate = query.date ?? getTodayDateOnlyInTimeZone(timezone);

      const [counts, rooms, tasks] = await Promise.all([
        housekeepingRepository.countRoomsByHousekeepingStatus(tx),
        roomsRepository.list(tx),
        housekeepingRepository.listTasks(tx, targetDate),
      ]);

      const filteredRooms = query.status
        ? rooms.filter((r) => r.housekeepingStatus === query.status)
        : rooms;

      return {
        date: targetDate,
        counts,
        rooms: filteredRooms,
        tasks,
        staffOptions,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateRoomHousekeepingStatusUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  roomId: string,
  input: UpdateRoomHousekeepingInput,
  meta: RequestMeta,
): Promise<RoomDto> {
  await assertCanOperateHousekeeping(deps, session);

  if (input.housekeepingStatus === 'OUT_OF_ORDER' || input.housekeepingStatus === 'INSPECTED') {
    assertCan(session.actor, 'housekeeping:manage');
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await roomsRepository.findById(tx, roomId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }

      assertHousekeepingStatusTransition(existing.housekeepingStatus, input.housekeepingStatus);

      const updated = await roomsRepository.updateHousekeepingStatus(
        tx,
        roomId,
        input.housekeepingStatus,
        {
          expectedVersion: input.expectedVersion,
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
        },
      );

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROOM_HOUSEKEEPING_CHANGED',
        entityType: 'room',
        entityId: updated.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          roomNumber: updated.roomNumber,
          from: existing.housekeepingStatus,
          to: input.housekeepingStatus,
        },
      });

      return mapRoomToDto(updated);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createHousekeepingTaskUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateHousekeepingTaskInput,
  meta: RequestMeta,
): Promise<HousekeepingTaskDto> {
  assertCan(session.actor, 'housekeeping:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const room = await roomsRepository.findById(tx, input.roomId);
      if (!room) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }

      const active = await housekeepingRepository.findActiveTaskForRoomOnDate(
        tx,
        input.roomId,
        input.taskDate,
      );
      if (active) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'Ya existe una tarea de limpieza activa para esta habitación en esa fecha.',
        );
      }

      const created = await housekeepingRepository.createTask(tx, {
        roomId: input.roomId,
        taskDate: input.taskDate,
        priority: input.priority,
        assignedTo: input.assignedTo ?? null,
        notes: input.notes ?? null,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'HOUSEKEEPING_TASK_CREATED',
        entityType: 'housekeeping_task',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          roomNumber: room.roomNumber,
          taskDate: input.taskDate,
          priority: input.priority,
          assignedTo: input.assignedTo ?? null,
        },
      });

      const hydrated = await housekeepingRepository.hydrateTaskById(tx, created.id);
      if (!hydrated) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la tarea creada.');
      }
      return hydrated;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateHousekeepingTaskUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  taskId: string,
  input: UpdateHousekeepingTaskInput,
  meta: RequestMeta,
): Promise<HousekeepingTaskDto> {
  await assertCanOperateHousekeeping(deps, session);

  if (input.status === 'INSPECTED') {
    assertCan(session.actor, 'housekeeping:manage');
  }
  if (input.assignedTo !== undefined || input.priority !== undefined) {
    assertCan(session.actor, 'housekeeping:manage');
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await housekeepingRepository.findTaskById(tx, taskId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Tarea de housekeeping no encontrada.');
      }

      const now = new Date();
      let startedAt: Date | null | undefined;
      let completedAt: Date | null | undefined;
      let inspectedAt: Date | null | undefined;
      let inspectedBy: string | null | undefined;

      if (input.status) {
        assertHousekeepingTaskTransition(existing.status, input.status);
        if (input.status === 'IN_PROGRESS' && !existing.startedAt) {
          startedAt = now;
        }
        if (input.status === 'COMPLETED' && !existing.completedAt) {
          completedAt = now;
        }
        if (input.status === 'INSPECTED') {
          inspectedAt = now;
          inspectedBy = session.actor.userId;
        }
      }

      await housekeepingRepository.updateTaskWithOcc(tx, taskId, {
        status: input.status,
        priority: input.priority,
        assignedTo: input.assignedTo,
        inspectedBy,
        notes: input.notes,
        startedAt,
        completedAt,
        inspectedAt,
        expectedVersion: input.expectedVersion,
      });

      if (input.status) {
        const room = await roomsRepository.findById(tx, existing.roomId);
        if (room && room.housekeepingStatus !== 'OUT_OF_ORDER') {
          const nextRoomStatus = taskStatusToRoomHousekeepingStatus(input.status);
          if (room.housekeepingStatus !== nextRoomStatus) {
            await roomsRepository.updateHousekeepingStatus(tx, room.id, nextRoomStatus);
          }
        }
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'HOUSEKEEPING_TASK_UPDATED',
        entityType: 'housekeeping_task',
        entityId: taskId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          status: input.status ?? existing.status,
          assignedTo: input.assignedTo !== undefined ? input.assignedTo : existing.assignedTo,
        },
      });

      const hydrated = await housekeepingRepository.hydrateTaskById(tx, taskId);
      if (!hydrated) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la tarea actualizada.');
      }
      return hydrated;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
