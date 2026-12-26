import type { HousekeepingStatus, HousekeepingTaskStatus } from '../enums';
import { AppError, ERROR_CODES } from '../errors';

const ALLOWED_ROOM_TRANSITIONS: Record<HousekeepingStatus, readonly HousekeepingStatus[]> = {
  DIRTY: ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_ORDER'],
  CLEANING: ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_ORDER'],
  CLEAN: ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_ORDER'],
  INSPECTED: ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_ORDER'],
  OUT_OF_ORDER: ['DIRTY', 'CLEAN', 'OUT_OF_ORDER'],
};

const ALLOWED_TASK_TRANSITIONS: Record<HousekeepingTaskStatus, readonly HousekeepingTaskStatus[]> =
  {
    PENDING: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'INSPECTED'],
    IN_PROGRESS: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'INSPECTED'],
    COMPLETED: ['PENDING', 'IN_PROGRESS', 'COMPLETED', 'INSPECTED'],
    INSPECTED: ['INSPECTED', 'PENDING'],
  };

export function assertHousekeepingStatusTransition(
  from: HousekeepingStatus,
  to: HousekeepingStatus,
): void {
  if (!ALLOWED_ROOM_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      `Transición de limpieza inválida de ${from} a ${to}.`,
    );
  }
}

export function assertHousekeepingTaskTransition(
  from: HousekeepingTaskStatus,
  to: HousekeepingTaskStatus,
): void {
  if (!ALLOWED_TASK_TRANSITIONS[from].includes(to)) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      `Transición de tarea inválida de ${from} a ${to}.`,
    );
  }
}

export function taskStatusToRoomHousekeepingStatus(
  taskStatus: HousekeepingTaskStatus,
): HousekeepingStatus {
  switch (taskStatus) {
    case 'PENDING':
      return 'DIRTY';
    case 'IN_PROGRESS':
      return 'CLEANING';
    case 'COMPLETED':
      return 'CLEAN';
    case 'INSPECTED':
      return 'INSPECTED';
  }
}

export function assertRoomCleanForCheckIn(
  housekeepingStatus: HousekeepingStatus,
  allowDirtyOverride = false,
): void {
  if (housekeepingStatus === 'OUT_OF_ORDER') {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'La habitación está fuera de servicio (housekeeping) y no permite check-in.',
    );
  }
  if (
    (housekeepingStatus === 'DIRTY' || housekeepingStatus === 'CLEANING') &&
    !allowDirtyOverride
  ) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'La habitación aún no está limpia. Completá housekeeping o usá autorización de gerencia.',
    );
  }
}
