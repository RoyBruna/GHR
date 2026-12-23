import type {
  DateFormatOption,
  HotelSettingsDto,
  UpdateHotelSettingsInput,
  WorkAreaDto,
} from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { hotelSettings, workAreas } from '../schema/tables';

export function mapHotelSettingsToDto(row: typeof hotelSettings.$inferSelect): HotelSettingsDto {
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    maxGuestCapacity: row.maxGuestCapacity,
    totalRooms: row.totalRooms,
    timezone: row.timezone,
    dateFormat: row.dateFormat as DateFormatOption,
    currencyCode: row.currencyCode.trim(),
    allowEmployeeAreaRosterView: row.allowEmployeeAreaRosterView,
    maxWeeklyHours: row.maxWeeklyHours,
    minRestHoursBetweenShifts: row.minRestHoursBetweenShifts,
    maxConsecutiveWorkDays: row.maxConsecutiveWorkDays,
    guestDataRetentionDays: row.guestDataRetentionDays,
    featureFlags: row.featureFlags,
    version: row.version,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function mapWorkAreaToDto(row: typeof workAreas.$inferSelect): WorkAreaDto {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    colorHex: row.colorHex.trim(),
    isFrontDesk: row.isFrontDesk,
    isActive: row.isActive,
    displayOrder: row.displayOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export const settingsRepository = {
  async getHotelSettings(db: DbExecutor): Promise<typeof hotelSettings.$inferSelect | null> {
    const [row] = await db.select().from(hotelSettings).limit(1);
    return row ?? null;
  },

  async createInitialHotelSettings(
    db: DbExecutor,
    input: {
      name: string;
      address: string;
      maxGuestCapacity: number;
      totalRooms: number;
      timezone?: string;
      currencyCode?: string;
    },
  ): Promise<typeof hotelSettings.$inferSelect> {
    const [created] = await db
      .insert(hotelSettings)
      .values({
        id: generateUuidV7(),
        singletonKey: true,
        name: input.name,
        address: input.address,
        maxGuestCapacity: input.maxGuestCapacity,
        totalRooms: input.totalRooms,
        timezone: input.timezone ?? 'America/Argentina/Buenos_Aires',
        currencyCode: input.currencyCode ?? 'ARS',
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo inicializar la configuración.');
    }
    return created;
  },

  async updateHotelSettings(
    db: DbExecutor,
    id: string,
    input: UpdateHotelSettingsInput,
  ): Promise<typeof hotelSettings.$inferSelect> {
    const [updated] = await db
      .update(hotelSettings)
      .set({
        name: input.name,
        address: input.address,
        maxGuestCapacity: input.maxGuestCapacity,
        totalRooms: input.totalRooms,
        timezone: input.timezone,
        dateFormat: input.dateFormat,
        currencyCode: input.currencyCode,
        allowEmployeeAreaRosterView: input.allowEmployeeAreaRosterView,
        maxWeeklyHours: input.maxWeeklyHours,
        minRestHoursBetweenShifts: input.minRestHoursBetweenShifts,
        maxConsecutiveWorkDays: input.maxConsecutiveWorkDays,
        guestDataRetentionDays: input.guestDataRetentionDays,
        ...(input.featureFlags !== undefined ? { featureFlags: input.featureFlags } : {}),
        version: sql`${hotelSettings.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(hotelSettings.id, id), eq(hotelSettings.version, input.expectedVersion)))
      .returning();

    if (!updated) {
      const current = await this.getHotelSettings(db);
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La configuración fue modificada por otro usuario. Recargá antes de guardar.',
        current ? { currentVersion: current.version } : undefined,
      );
    }
    return updated;
  },

  async listWorkAreas(
    db: DbExecutor,
    includeInactive = true,
  ): Promise<(typeof workAreas.$inferSelect)[]> {
    if (includeInactive) {
      return db.select().from(workAreas).orderBy(asc(workAreas.displayOrder), asc(workAreas.name));
    }
    return db
      .select()
      .from(workAreas)
      .where(eq(workAreas.isActive, true))
      .orderBy(asc(workAreas.displayOrder), asc(workAreas.name));
  },

  async findWorkAreaById(
    db: DbExecutor,
    id: string,
  ): Promise<typeof workAreas.$inferSelect | null> {
    const [row] = await db.select().from(workAreas).where(eq(workAreas.id, id)).limit(1);
    return row ?? null;
  },

  async findWorkAreaByCode(
    db: DbExecutor,
    code: string,
  ): Promise<typeof workAreas.$inferSelect | null> {
    const [row] = await db.select().from(workAreas).where(eq(workAreas.code, code)).limit(1);
    return row ?? null;
  },

  async createWorkArea(
    db: DbExecutor,
    input: {
      code: string;
      name: string;
      colorHex: string;
      isFrontDesk: boolean;
      displayOrder: number;
    },
  ): Promise<typeof workAreas.$inferSelect> {
    const [created] = await db
      .insert(workAreas)
      .values({
        id: generateUuidV7(),
        code: input.code,
        name: input.name,
        colorHex: input.colorHex,
        isFrontDesk: input.isFrontDesk,
        displayOrder: input.displayOrder,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear el área de trabajo.');
    }
    return created;
  },

  async updateWorkArea(
    db: DbExecutor,
    id: string,
    input: {
      name?: string;
      colorHex?: string;
      isFrontDesk?: boolean;
      isActive?: boolean;
      displayOrder?: number;
    },
  ): Promise<typeof workAreas.$inferSelect | null> {
    const [updated] = await db
      .update(workAreas)
      .set({
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.colorHex !== undefined ? { colorHex: input.colorHex } : {}),
        ...(input.isFrontDesk !== undefined ? { isFrontDesk: input.isFrontDesk } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.displayOrder !== undefined ? { displayOrder: input.displayOrder } : {}),
        updatedAt: new Date(),
      })
      .where(eq(workAreas.id, id))
      .returning();

    return updated ?? null;
  },
};
