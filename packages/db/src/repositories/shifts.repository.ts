import type { ShiftChangeType, ShiftDto, ShiftHistoryDto, ShiftStatus } from '@ghr/shared';
import {
  AppError,
  ERROR_CODES,
  formatShiftLocalTimes,
  generateUuidV7,
  shiftDateOnly,
} from '@ghr/shared';
import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { shiftHistory, shifts, users, workAreas, type ShiftSnapshotJson } from '../schema/tables';

export interface HydratedShiftRow {
  shift: typeof shifts.$inferSelect;
  area: {
    id: string;
    code: string;
    name: string;
    colorHex: string;
  };
  employee: {
    id: string;
    fullName: string;
    email: string;
  };
}

export function mapHydratedShiftToDto(
  row: HydratedShiftRow,
  timeZone: string,
  options?: { isCarryover?: boolean },
): ShiftDto {
  const local = formatShiftLocalTimes(row.shift.startsAt, row.shift.endsAt, timeZone);
  return {
    id: row.shift.id,
    workDate: row.shift.workDate,
    startsAt: row.shift.startsAt.toISOString(),
    endsAt: row.shift.endsAt.toISOString(),
    localStartTime: local.startTime,
    localEndTime: local.endTime,
    crossesMidnight: local.crossesMidnight,
    durationMinutes: local.durationMinutes,
    areaId: row.area.id,
    areaCode: row.area.code,
    areaName: row.area.name,
    areaColorHex: row.area.colorHex.trim(),
    employeeId: row.employee.id,
    employeeName: row.employee.fullName,
    employeeEmail: row.employee.email,
    status: row.shift.status,
    notes: row.shift.notes,
    ...(options?.isCarryover ? { isCarryover: true } : {}),
    version: row.shift.version,
    createdAt: row.shift.createdAt.toISOString(),
    updatedAt: row.shift.updatedAt.toISOString(),
  };
}

export function buildShiftSnapshot(row: HydratedShiftRow): ShiftSnapshotJson {
  return {
    workDate: row.shift.workDate,
    startsAt: row.shift.startsAt.toISOString(),
    endsAt: row.shift.endsAt.toISOString(),
    areaId: row.area.id,
    areaName: row.area.name,
    employeeId: row.employee.id,
    employeeName: row.employee.fullName,
    status: row.shift.status,
    notes: row.shift.notes,
  };
}

export interface ShiftQueryFilters {
  from: string;
  to: string;
  areaId?: string;
  allowedAreaIds?: string[];
  employeeId?: string;
  status?: ShiftStatus;
  includeCarryover?: boolean;
  rangeStartUtc?: Date;
}

export const shiftsRepository = {
  async findById(db: DbExecutor, id: string): Promise<HydratedShiftRow | null> {
    const [row] = await db
      .select({
        shift: shifts,
        area: {
          id: workAreas.id,
          code: workAreas.code,
          name: workAreas.name,
          colorHex: workAreas.colorHex,
        },
        employee: {
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        },
      })
      .from(shifts)
      .innerJoin(workAreas, eq(shifts.areaId, workAreas.id))
      .innerJoin(users, eq(shifts.employeeId, users.id))
      .where(and(eq(shifts.id, id), isNull(shifts.deletedAt)))
      .limit(1);

    return row ?? null;
  },

  async findByIdIncludingDeleted(
    db: DbExecutor,
    id: string,
  ): Promise<typeof shifts.$inferSelect | null> {
    const [row] = await db.select().from(shifts).where(eq(shifts.id, id)).limit(1);
    return row ?? null;
  },

  async listByRange(db: DbExecutor, filters: ShiftQueryFilters): Promise<HydratedShiftRow[]> {
    const conditions = [isNull(shifts.deletedAt)];

    if (filters.includeCarryover && filters.rangeStartUtc) {
      const prevDate = shiftDateOnly(filters.from, -1);
      const dateOrCarryover = or(
        and(gte(shifts.workDate, filters.from), lte(shifts.workDate, filters.to)),
        and(
          eq(shifts.workDate, prevDate),
          sql`${shifts.endsAt} > ${filters.rangeStartUtc.toISOString()}::timestamptz`,
        ),
      );
      if (dateOrCarryover) {
        conditions.push(dateOrCarryover);
      }
    } else {
      conditions.push(gte(shifts.workDate, filters.from), lte(shifts.workDate, filters.to));
    }

    if (filters.areaId) {
      conditions.push(eq(shifts.areaId, filters.areaId));
    }
    if (filters.allowedAreaIds) {
      if (filters.allowedAreaIds.length === 0) {
        return [];
      }
      conditions.push(inArray(shifts.areaId, filters.allowedAreaIds));
    }
    if (filters.employeeId) {
      conditions.push(eq(shifts.employeeId, filters.employeeId));
    }
    if (filters.status) {
      conditions.push(eq(shifts.status, filters.status));
    }

    return db
      .select({
        shift: shifts,
        area: {
          id: workAreas.id,
          code: workAreas.code,
          name: workAreas.name,
          colorHex: workAreas.colorHex,
        },
        employee: {
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        },
      })
      .from(shifts)
      .innerJoin(workAreas, eq(shifts.areaId, workAreas.id))
      .innerJoin(users, eq(shifts.employeeId, users.id))
      .where(and(...conditions))
      .orderBy(asc(shifts.workDate), asc(shifts.startsAt), asc(users.fullName));
  },

  async listActiveForEmployeeWindow(
    db: DbExecutor,
    employeeIds: string[],
    fromDate: string,
    toDate: string,
  ): Promise<(typeof shifts.$inferSelect)[]> {
    if (employeeIds.length === 0) {
      return [];
    }
    return db
      .select()
      .from(shifts)
      .where(
        and(
          isNull(shifts.deletedAt),
          inArray(shifts.employeeId, employeeIds),
          gte(shifts.workDate, fromDate),
          lte(shifts.workDate, toDate),
        ),
      )
      .orderBy(asc(shifts.startsAt));
  },

  async create(
    db: DbExecutor,
    input: {
      workDate: string;
      startsAt: Date;
      endsAt: Date;
      areaId: string;
      employeeId: string;
      status: ShiftStatus;
      notes: string | null;
      actorId: string;
      reason?: string | null;
    },
  ): Promise<HydratedShiftRow> {
    const id = generateUuidV7();
    const [created] = await db
      .insert(shifts)
      .values({
        id,
        workDate: input.workDate,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        areaId: input.areaId,
        employeeId: input.employeeId,
        status: input.status,
        notes: input.notes,
        createdBy: input.actorId,
        updatedBy: input.actorId,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear el turno.');
    }

    const hydrated = await this.findById(db, created.id);
    if (!hydrated) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar el turno creado.');
    }

    await this.appendHistory(db, {
      shiftId: created.id,
      shiftVersion: created.version,
      changeType: 'CREATED',
      snapshot: buildShiftSnapshot(hydrated),
      changedBy: input.actorId,
      reason: input.reason ?? null,
    });

    return hydrated;
  },

  async update(
    db: DbExecutor,
    id: string,
    input: {
      workDate: string;
      startsAt: Date;
      endsAt: Date;
      areaId: string;
      employeeId: string;
      status: ShiftStatus;
      notes: string | null;
      expectedVersion: number;
      actorId: string;
      changeType: ShiftChangeType;
      reason?: string | null;
    },
  ): Promise<HydratedShiftRow> {
    const [updated] = await db
      .update(shifts)
      .set({
        workDate: input.workDate,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        areaId: input.areaId,
        employeeId: input.employeeId,
        status: input.status,
        notes: input.notes,
        updatedBy: input.actorId,
        version: sql`${shifts.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(shifts.id, id), eq(shifts.version, input.expectedVersion), isNull(shifts.deletedAt)),
      )
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'El turno fue modificado por otro administrador. Recargá el roster antes de guardar.',
        { currentVersion: existing.shift.version },
      );
    }

    const hydrated = await this.findById(db, updated.id);
    if (!hydrated) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
    }

    await this.appendHistory(db, {
      shiftId: updated.id,
      shiftVersion: updated.version,
      changeType: input.changeType,
      snapshot: buildShiftSnapshot(hydrated),
      changedBy: input.actorId,
      reason: input.reason ?? null,
    });

    return hydrated;
  },

  async softDelete(
    db: DbExecutor,
    id: string,
    input: {
      expectedVersion: number;
      actorId: string;
      reason?: string | null;
    },
  ): Promise<HydratedShiftRow> {
    const before = await this.findById(db, id);
    if (!before) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
    }

    const now = new Date();
    const [deleted] = await db
      .update(shifts)
      .set({
        deletedAt: now,
        updatedBy: input.actorId,
        version: sql`${shifts.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(eq(shifts.id, id), eq(shifts.version, input.expectedVersion), isNull(shifts.deletedAt)),
      )
      .returning();

    if (!deleted) {
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'El turno fue modificado por otra operación. Recargá el roster antes de eliminar.',
        { currentVersion: before.shift.version },
      );
    }

    await this.appendHistory(db, {
      shiftId: deleted.id,
      shiftVersion: deleted.version,
      changeType: 'DELETED',
      snapshot: buildShiftSnapshot(before),
      changedBy: input.actorId,
      reason: input.reason ?? null,
    });

    return before;
  },

  async appendHistory(
    db: DbExecutor,
    input: {
      shiftId: string;
      shiftVersion: number;
      changeType: ShiftChangeType;
      snapshot: ShiftSnapshotJson;
      changedBy: string | null;
      reason: string | null;
    },
  ): Promise<void> {
    await db.insert(shiftHistory).values({
      id: generateUuidV7(),
      shiftId: input.shiftId,
      shiftVersion: input.shiftVersion,
      changeType: input.changeType,
      snapshot: input.snapshot,
      changedBy: input.changedBy,
      reason: input.reason,
    });
  },

  async getHistory(db: DbExecutor, shiftId: string): Promise<ShiftHistoryDto[]> {
    const rows = await db
      .select({
        history: shiftHistory,
        actorName: users.fullName,
      })
      .from(shiftHistory)
      .leftJoin(users, eq(shiftHistory.changedBy, users.id))
      .where(eq(shiftHistory.shiftId, shiftId))
      .orderBy(desc(shiftHistory.shiftVersion), desc(shiftHistory.changedAt));

    return rows.map((row) => ({
      id: row.history.id,
      shiftId: row.history.shiftId,
      shiftVersion: row.history.shiftVersion,
      changeType: row.history.changeType,
      snapshot: row.history.snapshot,
      changedById: row.history.changedBy,
      changedByName: row.actorName ?? null,
      reason: row.history.reason,
      changedAt: row.history.changedAt.toISOString(),
    }));
  },

  async listAssignableEmployees(
    db: DbExecutor,
  ): Promise<{ id: string; fullName: string; email: string; primaryAreaId: string | null }[]> {
    return db
      .select({
        id: users.id,
        fullName: users.fullName,
        email: users.email,
        primaryAreaId: users.primaryAreaId,
      })
      .from(users)
      .where(and(eq(users.status, 'ACTIVE'), isNull(users.deletedAt)))
      .orderBy(asc(users.fullName));
  },

  async listForWorkedHoursRange(
    db: DbExecutor,
    filters: {
      rangeStartUtc: Date;
      rangeEndUtc: Date;
      areaId?: string;
      employeeId?: string;
    },
  ): Promise<HydratedShiftRow[]> {
    const conditions = [
      isNull(shifts.deletedAt),
      lt(shifts.startsAt, filters.rangeEndUtc),
      gt(shifts.endsAt, filters.rangeStartUtc),
    ];
    if (filters.areaId) {
      conditions.push(eq(shifts.areaId, filters.areaId));
    }
    if (filters.employeeId) {
      conditions.push(eq(shifts.employeeId, filters.employeeId));
    }

    return db
      .select({
        shift: shifts,
        area: {
          id: workAreas.id,
          code: workAreas.code,
          name: workAreas.name,
          colorHex: workAreas.colorHex,
        },
        employee: {
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        },
      })
      .from(shifts)
      .innerJoin(workAreas, eq(shifts.areaId, workAreas.id))
      .innerJoin(users, eq(shifts.employeeId, users.id))
      .where(and(...conditions))
      .orderBy(asc(users.fullName), asc(shifts.startsAt));
  },

  async findNextOrActiveShiftForEmployee(
    db: DbExecutor,
    employeeId: string,
    now: Date,
  ): Promise<HydratedShiftRow | null> {
    const [row] = await db
      .select({
        shift: shifts,
        area: {
          id: workAreas.id,
          code: workAreas.code,
          name: workAreas.name,
          colorHex: workAreas.colorHex,
        },
        employee: {
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        },
      })
      .from(shifts)
      .innerJoin(workAreas, eq(shifts.areaId, workAreas.id))
      .innerJoin(users, eq(shifts.employeeId, users.id))
      .where(
        and(isNull(shifts.deletedAt), eq(shifts.employeeId, employeeId), gt(shifts.endsAt, now)),
      )
      .orderBy(asc(shifts.startsAt))
      .limit(1);

    return row ?? null;
  },
};
