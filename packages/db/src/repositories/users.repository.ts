import type {
  AuthActor,
  ListUsersQuery,
  PaginatedResult,
  UserDto,
  UserRole,
  UserStatus,
} from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, eq, ilike, inArray, isNull, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { userAreaAssignments, users, workAreas } from '../schema/tables';

export interface UserWithAreas {
  user: typeof users.$inferSelect;
  primaryArea: typeof workAreas.$inferSelect | null;
  assignments: {
    areaId: string;
    areaName: string;
    isAreaManager: boolean;
    isFrontDesk: boolean;
  }[];
}

export function buildAuthActor(data: UserWithAreas): AuthActor {
  const managedAreaIds = data.assignments.filter((a) => a.isAreaManager).map((a) => a.areaId);
  const assignedAreaIds = data.assignments.map((a) => a.areaId);
  const isFrontDesk =
    Boolean(data.primaryArea?.isFrontDesk) || data.assignments.some((a) => a.isFrontDesk);

  return {
    userId: data.user.id,
    role: data.user.role,
    status: data.user.status,
    primaryAreaId: data.user.primaryAreaId,
    managedAreaIds,
    assignedAreaIds,
    isFrontDesk,
  };
}

export function mapUserWithAreasToDto(data: UserWithAreas): UserDto {
  const now = Date.now();
  return {
    id: data.user.id,
    email: data.user.email,
    fullName: data.user.fullName,
    phone: data.user.phone,
    role: data.user.role,
    status: data.user.status,
    primaryAreaId: data.user.primaryAreaId,
    primaryAreaName: data.primaryArea?.name ?? null,
    areas: data.assignments,
    isLocked: Boolean(data.user.lockedUntil && data.user.lockedUntil.getTime() > now),
    lastLoginAt: data.user.lastLoginAt ? data.user.lastLoginAt.toISOString() : null,
    version: data.user.version,
    createdAt: data.user.createdAt.toISOString(),
    updatedAt: data.user.updatedAt.toISOString(),
  };
}

async function hydrateUsers(
  db: DbExecutor,
  rows: (typeof users.$inferSelect)[],
): Promise<UserWithAreas[]> {
  if (rows.length === 0) {
    return [];
  }

  const userIds = rows.map((r) => r.id);
  const allAreas = await db.select().from(workAreas);
  const areaMap = new Map(allAreas.map((a) => [a.id, a]));

  const assignmentRows = await db
    .select()
    .from(userAreaAssignments)
    .where(inArray(userAreaAssignments.userId, userIds));

  const assignmentsByUser = new Map<string, UserWithAreas['assignments']>();
  for (const row of assignmentRows) {
    const area = areaMap.get(row.areaId);
    if (!area) continue;
    const list = assignmentsByUser.get(row.userId) ?? [];
    list.push({
      areaId: row.areaId,
      areaName: area.name,
      isAreaManager: row.isAreaManager,
      isFrontDesk: area.isFrontDesk,
    });
    assignmentsByUser.set(row.userId, list);
  }

  return rows.map((user) => ({
    user,
    primaryArea: user.primaryAreaId ? (areaMap.get(user.primaryAreaId) ?? null) : null,
    assignments: assignmentsByUser.get(user.id) ?? [],
  }));
}

export const usersRepository = {
  async countActiveOwners(db: DbExecutor): Promise<number> {
    const [result] = await db
      .select({ value: count() })
      .from(users)
      .where(and(eq(users.role, 'OWNER'), eq(users.status, 'ACTIVE'), isNull(users.deletedAt)));
    return result?.value ?? 0;
  },

  async countAllUsers(db: DbExecutor): Promise<number> {
    const [result] = await db.select({ value: count() }).from(users);
    return result?.value ?? 0;
  },

  async findByEmail(db: DbExecutor, email: string): Promise<UserWithAreas | null> {
    const normalized = email.trim().toLowerCase();
    const [row] = await db
      .select()
      .from(users)
      .where(and(sql`lower(${users.email}) = ${normalized}`, isNull(users.deletedAt)))
      .limit(1);

    if (!row) {
      return null;
    }
    const [hydrated] = await hydrateUsers(db, [row]);
    return hydrated ?? null;
  },

  async findById(db: DbExecutor, id: string): Promise<UserWithAreas | null> {
    const [row] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, id), isNull(users.deletedAt)))
      .limit(1);

    if (!row) {
      return null;
    }
    const [hydrated] = await hydrateUsers(db, [row]);
    return hydrated ?? null;
  },

  async list(db: DbExecutor, query: ListUsersQuery): Promise<PaginatedResult<UserDto>> {
    const conditions = [isNull(users.deletedAt)];

    if (query.role) {
      conditions.push(eq(users.role, query.role));
    }
    if (query.status) {
      conditions.push(eq(users.status, query.status));
    }
    if (query.areaId) {
      const areaCondition = or(
        eq(users.primaryAreaId, query.areaId),
        sql`EXISTS (SELECT 1 FROM ${userAreaAssignments} uaa WHERE uaa.user_id = ${users.id} AND uaa.area_id = ${query.areaId})`,
      );
      if (areaCondition) {
        conditions.push(areaCondition);
      }
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      const searchCondition = or(ilike(users.fullName, pattern), ilike(users.email, pattern));
      if (searchCondition) {
        conditions.push(searchCondition);
      }
    }

    const whereClause = and(...conditions);

    const [totalRow] = await db.select({ value: count() }).from(users).where(whereClause);
    const totalItems = totalRow?.value ?? 0;
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select()
      .from(users)
      .where(whereClause)
      .orderBy(asc(users.fullName))
      .limit(query.pageSize)
      .offset(offset);

    const hydrated = await hydrateUsers(db, rows);

    return {
      items: hydrated.map(mapUserWithAreasToDto),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      },
    };
  },

  async create(
    db: DbExecutor,
    input: {
      email: string;
      fullName: string;
      phone?: string | null;
      role: UserRole;
      status: UserStatus;
      passwordHash?: string | null;
      primaryAreaId?: string | null;
      areaAssignments?: { areaId: string; isAreaManager: boolean }[];
    },
  ): Promise<UserWithAreas> {
    const id = generateUuidV7();
    const [created] = await db
      .insert(users)
      .values({
        id,
        email: input.email.trim().toLowerCase(),
        fullName: input.fullName.trim(),
        phone: input.phone ?? null,
        role: input.role,
        status: input.status,
        passwordHash: input.passwordHash ?? null,
        primaryAreaId: input.primaryAreaId ?? null,
        passwordChangedAt: input.passwordHash ? new Date() : null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear el usuario.');
    }

    const mergedAssignments = new Map<string, boolean>();
    if (input.primaryAreaId) {
      mergedAssignments.set(input.primaryAreaId, false);
    }
    for (const assignment of input.areaAssignments ?? []) {
      mergedAssignments.set(assignment.areaId, assignment.isAreaManager);
    }

    if (mergedAssignments.size > 0) {
      await db.insert(userAreaAssignments).values(
        Array.from(mergedAssignments.entries()).map(([areaId, isAreaManager]) => ({
          userId: id,
          areaId,
          isAreaManager,
        })),
      );
    }

    const hydrated = await this.findById(db, id);
    if (!hydrated) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar el usuario creado.');
    }
    return hydrated;
  },

  async updateProfile(
    db: DbExecutor,
    id: string,
    input: {
      fullName?: string;
      phone?: string | null;
      primaryAreaId?: string | null;
      areaAssignments?: { areaId: string; isAreaManager: boolean }[];
      expectedVersion: number;
    },
  ): Promise<UserWithAreas> {
    const [updated] = await db
      .update(users)
      .set({
        ...(input.fullName !== undefined ? { fullName: input.fullName.trim() } : {}),
        ...(input.phone !== undefined ? { phone: input.phone } : {}),
        ...(input.primaryAreaId !== undefined ? { primaryAreaId: input.primaryAreaId } : {}),
        version: sql`${users.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(users.id, id), eq(users.version, input.expectedVersion), isNull(users.deletedAt)),
      )
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'El usuario fue modificado por otra operación. Recargá los datos.',
        { currentVersion: existing.user.version },
      );
    }

    if (input.areaAssignments !== undefined) {
      await db.delete(userAreaAssignments).where(eq(userAreaAssignments.userId, id));
      const merged = new Map<string, boolean>();
      if (updated.primaryAreaId) {
        merged.set(updated.primaryAreaId, false);
      }
      for (const a of input.areaAssignments) {
        merged.set(a.areaId, a.isAreaManager);
      }
      if (merged.size > 0) {
        await db.insert(userAreaAssignments).values(
          Array.from(merged.entries()).map(([areaId, isAreaManager]) => ({
            userId: id,
            areaId,
            isAreaManager,
          })),
        );
      }
    }

    const hydrated = await this.findById(db, id);
    if (!hydrated) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
    }
    return hydrated;
  },

  async updateRole(
    db: DbExecutor,
    id: string,
    role: UserRole,
    expectedVersion: number,
  ): Promise<typeof users.$inferSelect> {
    const [updated] = await db
      .update(users)
      .set({
        role,
        version: sql`${users.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, id), eq(users.version, expectedVersion), isNull(users.deletedAt)))
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      throw new AppError(ERROR_CODES.VERSION_CONFLICT, 'Versión desactualizada del usuario.', {
        currentVersion: existing.user.version,
      });
    }
    return updated;
  },

  async updateStatus(
    db: DbExecutor,
    id: string,
    status: 'ACTIVE' | 'DISABLED',
    expectedVersion: number,
  ): Promise<typeof users.$inferSelect> {
    const [updated] = await db
      .update(users)
      .set({
        status,
        ...(status === 'ACTIVE' ? { failedLoginAttempts: 0, lockedUntil: null } : {}),
        version: sql`${users.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(users.id, id), eq(users.version, expectedVersion), isNull(users.deletedAt)))
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Usuario no encontrado.');
      }
      throw new AppError(ERROR_CODES.VERSION_CONFLICT, 'Versión desactualizada del usuario.', {
        currentVersion: existing.user.version,
      });
    }
    return updated;
  },

  async recordFailedLogin(
    db: DbExecutor,
    userId: string,
    attempts: number,
    lockedUntil: Date | null,
  ): Promise<void> {
    await db
      .update(users)
      .set({
        failedLoginAttempts: attempts,
        lockedUntil,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId));
  },

  async recordSuccessfulLogin(db: DbExecutor, userId: string): Promise<void> {
    const now = new Date();
    await db
      .update(users)
      .set({
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: now,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
  },

  async activateWithPassword(db: DbExecutor, userId: string, passwordHash: string): Promise<void> {
    const now = new Date();
    await db
      .update(users)
      .set({
        passwordHash,
        status: 'ACTIVE',
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordChangedAt: now,
        version: sql`${users.version} + 1`,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
  },

  async setNewPassword(db: DbExecutor, userId: string, passwordHash: string): Promise<void> {
    const now = new Date();
    await db
      .update(users)
      .set({
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordChangedAt: now,
        version: sql`${users.version} + 1`,
        updatedAt: now,
      })
      .where(eq(users.id, userId));
  },
};
