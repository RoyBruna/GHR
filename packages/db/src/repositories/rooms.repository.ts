import type {
  HousekeepingStatus,
  ListRoomsQuery,
  RoomDto,
  RoomStatus,
  RoomType,
} from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, eq, ilike, isNull, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { rooms } from '../schema/tables';

export function mapRoomToDto(row: typeof rooms.$inferSelect): RoomDto {
  return {
    id: row.id,
    roomNumber: row.roomNumber,
    floorOrWing: row.floorOrWing,
    roomType: row.roomType,
    maxCapacity: row.maxCapacity,
    status: row.status,
    housekeepingStatus: row.housekeepingStatus,
    notes: row.notes,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const roomsRepository = {
  async list(db: DbExecutor, query?: ListRoomsQuery): Promise<RoomDto[]> {
    const conditions = [isNull(rooms.deletedAt)];

    if (query?.status) {
      conditions.push(eq(rooms.status, query.status));
    }
    if (query?.roomType) {
      conditions.push(eq(rooms.roomType, query.roomType));
    }
    if (query?.floorOrWing) {
      conditions.push(eq(rooms.floorOrWing, query.floorOrWing));
    }
    if (query?.search) {
      const pattern = `%${query.search}%`;
      const cond = or(ilike(rooms.roomNumber, pattern), ilike(rooms.floorOrWing, pattern));
      if (cond) {
        conditions.push(cond);
      }
    }

    const rows = await db
      .select()
      .from(rooms)
      .where(and(...conditions))
      .orderBy(asc(rooms.floorOrWing), asc(rooms.roomNumber));

    return rows.map(mapRoomToDto);
  },

  async findById(db: DbExecutor, id: string): Promise<typeof rooms.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(rooms)
      .where(and(eq(rooms.id, id), isNull(rooms.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async findByNumber(
    db: DbExecutor,
    roomNumber: string,
  ): Promise<typeof rooms.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(rooms)
      .where(and(eq(rooms.roomNumber, roomNumber.trim()), isNull(rooms.deletedAt)))
      .limit(1);
    return row ?? null;
  },

  async countActive(db: DbExecutor): Promise<number> {
    const [row] = await db.select({ value: count() }).from(rooms).where(isNull(rooms.deletedAt));
    return row?.value ?? 0;
  },

  async countByStatus(db: DbExecutor): Promise<Record<RoomStatus, number> & { total: number }> {
    const rows = await db
      .select({
        status: rooms.status,
        value: count(),
      })
      .from(rooms)
      .where(isNull(rooms.deletedAt))
      .groupBy(rooms.status);

    const counts: Record<RoomStatus, number> & { total: number } = {
      AVAILABLE: 0,
      OCCUPIED: 0,
      MAINTENANCE: 0,
      RESERVED: 0,
      total: 0,
    };

    for (const row of rows) {
      counts[row.status] = row.value;
      counts.total += row.value;
    }

    return counts;
  },

  async create(
    db: DbExecutor,
    input: {
      roomNumber: string;
      floorOrWing: string;
      roomType: RoomType;
      maxCapacity: number;
      status: RoomStatus;
      notes?: string | null;
    },
  ): Promise<typeof rooms.$inferSelect> {
    const [created] = await db
      .insert(rooms)
      .values({
        id: generateUuidV7(),
        roomNumber: input.roomNumber.trim(),
        floorOrWing: input.floorOrWing.trim(),
        roomType: input.roomType,
        maxCapacity: input.maxCapacity,
        status: input.status,
        notes: input.notes ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear la habitación.');
    }
    return created;
  },

  async update(
    db: DbExecutor,
    id: string,
    input: {
      roomNumber?: string;
      floorOrWing?: string;
      roomType?: RoomType;
      maxCapacity?: number;
      notes?: string | null;
      expectedVersion: number;
    },
  ): Promise<typeof rooms.$inferSelect> {
    const [updated] = await db
      .update(rooms)
      .set({
        ...(input.roomNumber !== undefined ? { roomNumber: input.roomNumber.trim() } : {}),
        ...(input.floorOrWing !== undefined ? { floorOrWing: input.floorOrWing.trim() } : {}),
        ...(input.roomType !== undefined ? { roomType: input.roomType } : {}),
        ...(input.maxCapacity !== undefined ? { maxCapacity: input.maxCapacity } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        version: sql`${rooms.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(rooms.id, id), eq(rooms.version, input.expectedVersion), isNull(rooms.deletedAt)),
      )
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La habitación fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async updateStatus(
    db: DbExecutor,
    id: string,
    status: RoomStatus,
    options?: { expectedVersion?: number; notes?: string | null },
  ): Promise<typeof rooms.$inferSelect> {
    const conditions = [eq(rooms.id, id), isNull(rooms.deletedAt)];
    if (options?.expectedVersion !== undefined) {
      conditions.push(eq(rooms.version, options.expectedVersion));
    }

    const [updated] = await db
      .update(rooms)
      .set({
        status,
        ...(options?.notes !== undefined ? { notes: options.notes } : {}),
        version: sql`${rooms.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La habitación fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async updateHousekeepingStatus(
    db: DbExecutor,
    id: string,
    housekeepingStatus: HousekeepingStatus,
    options?: { expectedVersion?: number; notes?: string | null },
  ): Promise<typeof rooms.$inferSelect> {
    const conditions = [eq(rooms.id, id), isNull(rooms.deletedAt)];
    if (options?.expectedVersion !== undefined) {
      conditions.push(eq(rooms.version, options.expectedVersion));
    }

    const [updated] = await db
      .update(rooms)
      .set({
        housekeepingStatus,
        ...(options?.notes !== undefined ? { notes: options.notes } : {}),
        version: sql`${rooms.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(...conditions))
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La habitación fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async softDelete(db: DbExecutor, id: string): Promise<void> {
    const now = new Date();
    await db
      .update(rooms)
      .set({
        deletedAt: now,
        version: sql`${rooms.version} + 1`,
        updatedAt: now,
      })
      .where(and(eq(rooms.id, id), isNull(rooms.deletedAt)));
  },
};
