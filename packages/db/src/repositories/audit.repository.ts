import type {
  AuditFilterOptionsDto,
  AuditLogEntryDto,
  ExportAuditLogsQuery,
  ListAuditLogsQuery,
  PaginatedResult,
  UserRole,
} from '@ghr/shared';
import { generateUuidV7 } from '@ghr/shared';
import { and, count, desc, eq, gte, ilike, isNotNull, lt, or } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { auditLog, users } from '../schema/tables';
import { sanitizeIpAddress } from '../utils/ip';

export interface AuditRecordInput {
  actorId?: string | null;
  actorRole?: UserRole | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  requestId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

function buildAuditConditions(
  query: ExportAuditLogsQuery,
  bounds?: { fromUtc?: Date; toUtc?: Date },
) {
  const conditions = [];
  if (query.actorId) {
    conditions.push(eq(auditLog.actorId, query.actorId));
  }
  if (query.action) {
    conditions.push(eq(auditLog.action, query.action));
  }
  if (query.entityType) {
    conditions.push(eq(auditLog.entityType, query.entityType));
  }
  if (query.requestId) {
    conditions.push(eq(auditLog.requestId, query.requestId));
  }
  if (bounds?.fromUtc) {
    conditions.push(gte(auditLog.createdAt, bounds.fromUtc));
  }
  if (bounds?.toUtc) {
    conditions.push(lt(auditLog.createdAt, bounds.toUtc));
  }
  if (query.search) {
    const pattern = `%${query.search}%`;
    const searchCond = or(
      ilike(auditLog.action, pattern),
      ilike(auditLog.entityType, pattern),
      ilike(users.fullName, pattern),
      ilike(users.email, pattern),
    );
    if (searchCond) {
      conditions.push(searchCond);
    }
  }
  return conditions.length > 0 ? and(...conditions) : undefined;
}

function mapAuditRow(row: {
  entry: typeof auditLog.$inferSelect;
  actorName: string | null;
  actorEmail: string | null;
}): AuditLogEntryDto {
  return {
    id: row.entry.id,
    actorId: row.entry.actorId,
    actorName: row.actorName,
    actorEmail: row.actorEmail,
    actorRole: row.entry.actorRole,
    action: row.entry.action,
    entityType: row.entry.entityType,
    entityId: row.entry.entityId,
    requestId: row.entry.requestId,
    ipAddress: row.entry.ipAddress,
    userAgent: row.entry.userAgent,
    metadata: row.entry.metadata,
    createdAt: row.entry.createdAt.toISOString(),
  };
}

export const auditRepository = {
  async append(db: DbExecutor, input: AuditRecordInput): Promise<void> {
    await db.insert(auditLog).values({
      id: generateUuidV7(),
      actorId: input.actorId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      requestId: input.requestId,
      ipAddress: sanitizeIpAddress(input.ipAddress),
      userAgent: input.userAgent ?? null,
      metadata: input.metadata ?? {},
    });
  },

  async listRecent(db: DbExecutor, limit = 50): Promise<(typeof auditLog.$inferSelect)[]> {
    return db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(limit);
  },

  async list(
    db: DbExecutor,
    query: ListAuditLogsQuery,
    bounds?: { fromUtc?: Date; toUtc?: Date },
  ): Promise<PaginatedResult<AuditLogEntryDto>> {
    const whereClause = buildAuditConditions(query, bounds);

    const [totalRow] = await db
      .select({ value: count() })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.actorId, users.id))
      .where(whereClause);

    const totalItems = totalRow?.value ?? 0;
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select({
        entry: auditLog,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.actorId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLog.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map(mapAuditRow),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      },
    };
  },

  async listForExport(
    db: DbExecutor,
    query: ExportAuditLogsQuery,
    bounds?: { fromUtc?: Date; toUtc?: Date },
    limit = 5000,
  ): Promise<AuditLogEntryDto[]> {
    const whereClause = buildAuditConditions(query, bounds);

    const rows = await db
      .select({
        entry: auditLog,
        actorName: users.fullName,
        actorEmail: users.email,
      })
      .from(auditLog)
      .leftJoin(users, eq(auditLog.actorId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLog.createdAt))
      .limit(limit);

    return rows.map(mapAuditRow);
  },

  async listFilterOptions(db: DbExecutor): Promise<AuditFilterOptionsDto> {
    const [actionRows, entityRows, actorRows] = await Promise.all([
      db.selectDistinct({ action: auditLog.action }).from(auditLog).orderBy(auditLog.action),
      db
        .selectDistinct({ entityType: auditLog.entityType })
        .from(auditLog)
        .orderBy(auditLog.entityType),
      db
        .selectDistinct({
          id: users.id,
          fullName: users.fullName,
          email: users.email,
        })
        .from(auditLog)
        .innerJoin(users, eq(auditLog.actorId, users.id))
        .where(isNotNull(auditLog.actorId))
        .orderBy(users.fullName),
    ]);

    return {
      actions: actionRows.map((r) => r.action),
      entityTypes: entityRows.map((r) => r.entityType),
      actors: actorRows,
    };
  },
};
