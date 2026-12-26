import type {
  PaginatedResult,
  RequestStatus,
  RequestType,
  ShiftRequestDto,
  UnavailableDateRange,
} from '@ghr/shared';
import { AppError, ERROR_CODES, formatShiftLocalTimes, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { shiftRequests, shifts, users, workAreas } from '../schema/tables';

export interface RequestListFilters {
  page: number;
  pageSize: number;
  status?: RequestStatus;
  type?: RequestType;
  areaId?: string;
  requesterId?: string;
  allowedAreaIds?: string[];
  selfUserId?: string;
  includeSelfWithAreas?: boolean;
}

async function hydrateRequests(
  db: DbExecutor,
  rows: (typeof shiftRequests.$inferSelect)[],
  timeZone: string,
): Promise<ShiftRequestDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const userIds = new Set<string>();
  const areaIds = new Set<string>();
  const shiftIds = new Set<string>();

  for (const row of rows) {
    userIds.add(row.requesterId);
    if (row.targetEmployeeId) userIds.add(row.targetEmployeeId);
    if (row.reviewedBy) userIds.add(row.reviewedBy);
    if (row.areaId) areaIds.add(row.areaId);
    if (row.shiftId) shiftIds.add(row.shiftId);
    if (row.targetShiftId) shiftIds.add(row.targetShiftId);
  }

  const [userRows, areaRows, shiftRows] = await Promise.all([
    userIds.size > 0
      ? db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, Array.from(userIds)))
      : Promise.resolve([]),
    areaIds.size > 0
      ? db
          .select({ id: workAreas.id, name: workAreas.name })
          .from(workAreas)
          .where(inArray(workAreas.id, Array.from(areaIds)))
      : Promise.resolve([]),
    shiftIds.size > 0
      ? db
          .select({
            id: shifts.id,
            workDate: shifts.workDate,
            startsAt: shifts.startsAt,
            endsAt: shifts.endsAt,
            areaId: shifts.areaId,
            areaName: workAreas.name,
          })
          .from(shifts)
          .innerJoin(workAreas, eq(shifts.areaId, workAreas.id))
          .where(inArray(shifts.id, Array.from(shiftIds)))
      : Promise.resolve([]),
  ]);

  const userMap = new Map(userRows.map((u) => [u.id, u.fullName]));
  const areaMap = new Map(areaRows.map((a) => [a.id, a.name]));
  const shiftMap = new Map(
    shiftRows.map((s) => {
      const local = formatShiftLocalTimes(s.startsAt, s.endsAt, timeZone);
      return [
        s.id,
        {
          workDate: s.workDate,
          localStartTime: local.startTime,
          localEndTime: local.endTime,
          areaName: s.areaName,
        },
      ];
    }),
  );

  return rows.map((row) => ({
    id: row.id,
    type: row.type,
    status: row.status,
    requesterId: row.requesterId,
    requesterName: userMap.get(row.requesterId) ?? 'Usuario',
    areaId: row.areaId,
    areaName: row.areaId ? (areaMap.get(row.areaId) ?? null) : null,
    shiftId: row.shiftId,
    shiftSummary: row.shiftId ? (shiftMap.get(row.shiftId) ?? null) : null,
    targetEmployeeId: row.targetEmployeeId,
    targetEmployeeName: row.targetEmployeeId
      ? (userMap.get(row.targetEmployeeId) ?? 'Usuario')
      : null,
    targetShiftId: row.targetShiftId,
    targetShiftSummary: row.targetShiftId ? (shiftMap.get(row.targetShiftId) ?? null) : null,
    startDate: row.startDate,
    endDate: row.endDate,
    reason: row.reason,
    reviewedById: row.reviewedBy,
    reviewedByName: row.reviewedBy ? (userMap.get(row.reviewedBy) ?? 'Usuario') : null,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    reviewComment: row.reviewComment,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

export const requestsRepository = {
  async create(
    db: DbExecutor,
    input: {
      requesterId: string;
      areaId: string | null;
      type: RequestType;
      shiftId?: string | null;
      targetEmployeeId?: string | null;
      targetShiftId?: string | null;
      startDate?: string | null;
      endDate?: string | null;
      reason: string;
    },
  ): Promise<typeof shiftRequests.$inferSelect> {
    const [created] = await db
      .insert(shiftRequests)
      .values({
        id: generateUuidV7(),
        requesterId: input.requesterId,
        areaId: input.areaId,
        type: input.type,
        shiftId: input.shiftId ?? null,
        targetEmployeeId: input.targetEmployeeId ?? null,
        targetShiftId: input.targetShiftId ?? null,
        startDate: input.startDate ?? null,
        endDate: input.endDate ?? null,
        reason: input.reason.trim(),
        status: 'PENDING',
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear la solicitud.');
    }
    return created;
  },

  async findById(db: DbExecutor, id: string): Promise<typeof shiftRequests.$inferSelect | null> {
    const [row] = await db.select().from(shiftRequests).where(eq(shiftRequests.id, id)).limit(1);
    return row ?? null;
  },

  async findHydratedById(
    db: DbExecutor,
    id: string,
    timeZone: string,
  ): Promise<ShiftRequestDto | null> {
    const row = await this.findById(db, id);
    if (!row) {
      return null;
    }
    const [hydrated] = await hydrateRequests(db, [row], timeZone);
    return hydrated ?? null;
  },

  async hasPendingShiftRequest(
    db: DbExecutor,
    requesterId: string,
    shiftId: string,
  ): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(shiftRequests)
      .where(
        and(
          eq(shiftRequests.requesterId, requesterId),
          eq(shiftRequests.shiftId, shiftId),
          eq(shiftRequests.status, 'PENDING'),
        ),
      );
    return (row?.value ?? 0) > 0;
  },

  async list(
    db: DbExecutor,
    filters: RequestListFilters,
    timeZone: string,
  ): Promise<PaginatedResult<ShiftRequestDto>> {
    const conditions = [];

    if (filters.status) {
      conditions.push(eq(shiftRequests.status, filters.status));
    }
    if (filters.type) {
      conditions.push(eq(shiftRequests.type, filters.type));
    }
    if (filters.areaId) {
      conditions.push(eq(shiftRequests.areaId, filters.areaId));
    }
    if (filters.requesterId) {
      conditions.push(eq(shiftRequests.requesterId, filters.requesterId));
    }

    if (filters.selfUserId && filters.allowedAreaIds && filters.includeSelfWithAreas) {
      const scopeCond =
        filters.allowedAreaIds.length > 0
          ? or(
              eq(shiftRequests.requesterId, filters.selfUserId),
              eq(shiftRequests.targetEmployeeId, filters.selfUserId),
              inArray(shiftRequests.areaId, filters.allowedAreaIds),
            )
          : or(
              eq(shiftRequests.requesterId, filters.selfUserId),
              eq(shiftRequests.targetEmployeeId, filters.selfUserId),
            );
      if (scopeCond) conditions.push(scopeCond);
    } else if (filters.allowedAreaIds) {
      if (filters.allowedAreaIds.length === 0) {
        return {
          items: [],
          pagination: {
            page: filters.page,
            pageSize: filters.pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }
      conditions.push(inArray(shiftRequests.areaId, filters.allowedAreaIds));
    } else if (filters.selfUserId) {
      const selfCond = or(
        eq(shiftRequests.requesterId, filters.selfUserId),
        eq(shiftRequests.targetEmployeeId, filters.selfUserId),
      );
      if (selfCond) conditions.push(selfCond);
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await db.select({ value: count() }).from(shiftRequests).where(whereClause);
    const totalItems = totalRow?.value ?? 0;
    const offset = (filters.page - 1) * filters.pageSize;

    const rows = await db
      .select()
      .from(shiftRequests)
      .where(whereClause)
      .orderBy(desc(shiftRequests.createdAt))
      .limit(filters.pageSize)
      .offset(offset);

    const items = await hydrateRequests(db, rows, timeZone);

    return {
      items,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / filters.pageSize)),
      },
    };
  },

  async updateStatusWithOcc(
    db: DbExecutor,
    id: string,
    input: {
      status: Exclude<RequestStatus, 'PENDING'>;
      reviewedBy?: string | null;
      reviewedAt?: Date | null;
      reviewComment?: string | null;
      expectedVersion: number;
    },
  ): Promise<typeof shiftRequests.$inferSelect> {
    const [updated] = await db
      .update(shiftRequests)
      .set({
        status: input.status,
        ...(input.reviewedBy !== undefined ? { reviewedBy: input.reviewedBy } : {}),
        ...(input.reviewedAt !== undefined ? { reviewedAt: input.reviewedAt } : {}),
        ...(input.reviewComment !== undefined ? { reviewComment: input.reviewComment } : {}),
        version: sql`${shiftRequests.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(shiftRequests.id, id),
          eq(shiftRequests.version, input.expectedVersion),
          eq(shiftRequests.status, 'PENDING'),
        ),
      )
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Solicitud no encontrada.');
      }
      if (existing.status !== 'PENDING') {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'La solicitud ya fue procesada por otra operación.',
          { currentStatus: existing.status },
        );
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La solicitud fue modificada por otro usuario. Recargá la lista.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async listApprovedUnavailabilityForEmployees(
    db: DbExecutor,
    employeeIds: string[],
    fromDate: string,
    toDate: string,
  ): Promise<Map<string, UnavailableDateRange[]>> {
    const map = new Map<string, UnavailableDateRange[]>();
    if (employeeIds.length === 0) {
      return map;
    }

    const rows = await db
      .select({
        id: shiftRequests.id,
        requesterId: shiftRequests.requesterId,
        startDate: shiftRequests.startDate,
        endDate: shiftRequests.endDate,
        reason: shiftRequests.reason,
      })
      .from(shiftRequests)
      .where(
        and(
          inArray(shiftRequests.requesterId, employeeIds),
          eq(shiftRequests.status, 'APPROVED'),
          inArray(shiftRequests.type, ['LEAVE', 'UNAVAILABILITY']),
          sql`${shiftRequests.startDate} IS NOT NULL`,
          lte(shiftRequests.startDate, toDate),
          gte(sql`coalesce(${shiftRequests.endDate}, ${shiftRequests.startDate})`, fromDate),
        ),
      );

    for (const row of rows) {
      if (!row.startDate) continue;
      const list = map.get(row.requesterId) ?? [];
      list.push({
        id: row.id,
        startDate: row.startDate,
        endDate: row.endDate ?? row.startDate,
        reason: row.reason,
      });
      map.set(row.requesterId, list);
    }

    return map;
  },

  async listUpcomingImportantDatesForEmployee(
    db: DbExecutor,
    employeeId: string,
    fromDate: string,
    toDate: string,
    limit = 10,
  ): Promise<
    {
      id: string;
      type: RequestType;
      startDate: string;
      endDate: string;
      reason: string;
    }[]
  > {
    const rows = await db
      .select({
        id: shiftRequests.id,
        type: shiftRequests.type,
        startDate: shiftRequests.startDate,
        endDate: shiftRequests.endDate,
        reason: shiftRequests.reason,
      })
      .from(shiftRequests)
      .where(
        and(
          eq(shiftRequests.requesterId, employeeId),
          eq(shiftRequests.status, 'APPROVED'),
          inArray(shiftRequests.type, [
            'LEAVE',
            'BIRTHDAY',
            'AVAILABILITY',
            'UNAVAILABILITY',
            'PERSONAL_EVENT',
          ]),
          sql`${shiftRequests.startDate} IS NOT NULL`,
          lte(shiftRequests.startDate, toDate),
          gte(sql`coalesce(${shiftRequests.endDate}, ${shiftRequests.startDate})`, fromDate),
        ),
      )
      .orderBy(asc(shiftRequests.startDate))
      .limit(limit);

    return rows
      .filter((r): r is typeof r & { startDate: string } => r.startDate !== null)
      .map((r) => ({
        id: r.id,
        type: r.type,
        startDate: r.startDate,
        endDate: r.endDate ?? r.startDate,
        reason: r.reason,
      }));
  },
};
