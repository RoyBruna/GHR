import type {
  HousekeepingPriority,
  HousekeepingStatus,
  HousekeepingTaskDto,
  HousekeepingTaskStatus,
} from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { housekeepingTasks, rooms, users } from '../schema/tables';

async function resolveUserNames(
  db: DbExecutor,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (uniqueIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(inArray(users.id, uniqueIds));
  return new Map(rows.map((r) => [r.id, r.fullName]));
}

export const housekeepingRepository = {
  async countRoomsByHousekeepingStatus(
    db: DbExecutor,
  ): Promise<Record<HousekeepingStatus, number> & { total: number }> {
    const rows = await db
      .select({
        status: rooms.housekeepingStatus,
        value: count(),
      })
      .from(rooms)
      .where(isNull(rooms.deletedAt))
      .groupBy(rooms.housekeepingStatus);

    const counts: Record<HousekeepingStatus, number> & { total: number } = {
      DIRTY: 0,
      CLEANING: 0,
      CLEAN: 0,
      INSPECTED: 0,
      OUT_OF_ORDER: 0,
      total: 0,
    };

    for (const row of rows) {
      counts[row.status] = row.value;
      counts.total += row.value;
    }
    return counts;
  },

  async findTaskById(
    db: DbExecutor,
    taskId: string,
  ): Promise<typeof housekeepingTasks.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(housekeepingTasks)
      .where(eq(housekeepingTasks.id, taskId))
      .limit(1);
    return row ?? null;
  },

  async findActiveTaskForRoomOnDate(
    db: DbExecutor,
    roomId: string,
    taskDate: string,
  ): Promise<typeof housekeepingTasks.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.roomId, roomId),
          eq(housekeepingTasks.taskDate, taskDate),
          inArray(housekeepingTasks.status, ['PENDING', 'IN_PROGRESS']),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async hydrateTaskById(db: DbExecutor, taskId: string): Promise<HousekeepingTaskDto | null> {
    const rows = await db
      .select({
        task: housekeepingTasks,
        roomNumber: rooms.roomNumber,
        floorOrWing: rooms.floorOrWing,
        roomStatus: rooms.status,
        roomHousekeepingStatus: rooms.housekeepingStatus,
      })
      .from(housekeepingTasks)
      .innerJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .where(eq(housekeepingTasks.id, taskId))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return null;
    }
    const names = await resolveUserNames(db, [row.task.assignedTo, row.task.inspectedBy]);
    return {
      id: row.task.id,
      roomId: row.task.roomId,
      roomNumber: row.roomNumber,
      floorOrWing: row.floorOrWing,
      roomStatus: row.roomStatus,
      roomHousekeepingStatus: row.roomHousekeepingStatus,
      taskDate: row.task.taskDate,
      priority: row.task.priority,
      status: row.task.status,
      assignedTo: row.task.assignedTo,
      assignedToName: row.task.assignedTo ? (names.get(row.task.assignedTo) ?? null) : null,
      inspectedBy: row.task.inspectedBy,
      inspectedByName: row.task.inspectedBy ? (names.get(row.task.inspectedBy) ?? null) : null,
      notes: row.task.notes,
      startedAt: row.task.startedAt?.toISOString() ?? null,
      completedAt: row.task.completedAt?.toISOString() ?? null,
      inspectedAt: row.task.inspectedAt?.toISOString() ?? null,
      version: row.task.version,
      createdAt: row.task.createdAt.toISOString(),
      updatedAt: row.task.updatedAt.toISOString(),
    };
  },

  async listTasks(db: DbExecutor, taskDate: string): Promise<HousekeepingTaskDto[]> {
    const rows = await db
      .select({
        task: housekeepingTasks,
        roomNumber: rooms.roomNumber,
        floorOrWing: rooms.floorOrWing,
        roomStatus: rooms.status,
        roomHousekeepingStatus: rooms.housekeepingStatus,
      })
      .from(housekeepingTasks)
      .innerJoin(rooms, eq(housekeepingTasks.roomId, rooms.id))
      .where(and(eq(housekeepingTasks.taskDate, taskDate), isNull(rooms.deletedAt)))
      .orderBy(desc(housekeepingTasks.priority), asc(rooms.floorOrWing), asc(rooms.roomNumber));

    const userIds: (string | null)[] = [];
    for (const row of rows) {
      userIds.push(row.task.assignedTo, row.task.inspectedBy);
    }
    const names = await resolveUserNames(db, userIds);

    return rows.map((row) => ({
      id: row.task.id,
      roomId: row.task.roomId,
      roomNumber: row.roomNumber,
      floorOrWing: row.floorOrWing,
      roomStatus: row.roomStatus,
      roomHousekeepingStatus: row.roomHousekeepingStatus,
      taskDate: row.task.taskDate,
      priority: row.task.priority,
      status: row.task.status,
      assignedTo: row.task.assignedTo,
      assignedToName: row.task.assignedTo ? (names.get(row.task.assignedTo) ?? null) : null,
      inspectedBy: row.task.inspectedBy,
      inspectedByName: row.task.inspectedBy ? (names.get(row.task.inspectedBy) ?? null) : null,
      notes: row.task.notes,
      startedAt: row.task.startedAt?.toISOString() ?? null,
      completedAt: row.task.completedAt?.toISOString() ?? null,
      inspectedAt: row.task.inspectedAt?.toISOString() ?? null,
      version: row.task.version,
      createdAt: row.task.createdAt.toISOString(),
      updatedAt: row.task.updatedAt.toISOString(),
    }));
  },

  async createTask(
    db: DbExecutor,
    input: {
      roomId: string;
      taskDate: string;
      priority: HousekeepingPriority;
      assignedTo?: string | null;
      notes?: string | null;
    },
  ): Promise<typeof housekeepingTasks.$inferSelect> {
    const [created] = await db
      .insert(housekeepingTasks)
      .values({
        id: generateUuidV7(),
        roomId: input.roomId,
        taskDate: input.taskDate,
        priority: input.priority,
        status: 'PENDING',
        assignedTo: input.assignedTo ?? null,
        notes: input.notes ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear la tarea de limpieza.');
    }
    return created;
  },

  async updateTaskWithOcc(
    db: DbExecutor,
    taskId: string,
    input: {
      status?: HousekeepingTaskStatus;
      priority?: HousekeepingPriority;
      assignedTo?: string | null;
      inspectedBy?: string | null;
      notes?: string | null;
      startedAt?: Date | null;
      completedAt?: Date | null;
      inspectedAt?: Date | null;
      expectedVersion: number;
    },
  ): Promise<typeof housekeepingTasks.$inferSelect> {
    const [updated] = await db
      .update(housekeepingTasks)
      .set({
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.assignedTo !== undefined ? { assignedTo: input.assignedTo } : {}),
        ...(input.inspectedBy !== undefined ? { inspectedBy: input.inspectedBy } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        ...(input.startedAt !== undefined ? { startedAt: input.startedAt } : {}),
        ...(input.completedAt !== undefined ? { completedAt: input.completedAt } : {}),
        ...(input.inspectedAt !== undefined ? { inspectedAt: input.inspectedAt } : {}),
        version: sql`${housekeepingTasks.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(housekeepingTasks.id, taskId), eq(housekeepingTasks.version, input.expectedVersion)),
      )
      .returning();

    if (!updated) {
      const existing = await this.findTaskById(db, taskId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Tarea de housekeeping no encontrada.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La tarea fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },
};
