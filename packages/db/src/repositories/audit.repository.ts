import type { UserRole } from '@ghr/shared';
import { generateUuidV7 } from '@ghr/shared';
import { desc } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { auditLog } from '../schema/tables';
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
};
