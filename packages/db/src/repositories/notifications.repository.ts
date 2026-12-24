import type { NotificationDto, NotificationType, PaginatedResult } from '@ghr/shared';
import { generateUuidV7 } from '@ghr/shared';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { notifications } from '../schema/tables';

export interface CreateNotificationInput {
  recipientId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: string;
  entityId?: string | null;
}

export const notificationsRepository = {
  async createMany(db: DbExecutor, items: CreateNotificationInput[]): Promise<void> {
    if (items.length === 0) {
      return;
    }

    const seen = new Set<string>();
    const deduped = items.filter((item) => {
      const key = `${item.recipientId}:${item.type}:${item.entityType}:${item.entityId ?? ''}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });

    if (deduped.length === 0) {
      return;
    }

    await db.insert(notifications).values(
      deduped.map((item) => ({
        id: generateUuidV7(),
        recipientId: item.recipientId,
        type: item.type,
        title: item.title.slice(0, 160),
        body: item.body,
        entityType: item.entityType,
        entityId: item.entityId ?? null,
      })),
    );
  },

  async listForRecipient(
    db: DbExecutor,
    recipientId: string,
    query: { page: number; pageSize: number; unreadOnly?: boolean },
  ): Promise<PaginatedResult<NotificationDto> & { unreadCount: number }> {
    const conditions = [eq(notifications.recipientId, recipientId)];
    if (query.unreadOnly) {
      conditions.push(isNull(notifications.readAt));
    }
    const whereClause = and(...conditions);

    const [totalRow] = await db.select({ value: count() }).from(notifications).where(whereClause);
    const [unreadRow] = await db
      .select({ value: count() })
      .from(notifications)
      .where(and(eq(notifications.recipientId, recipientId), isNull(notifications.readAt)));

    const totalItems = totalRow?.value ?? 0;
    const unreadCount = unreadRow?.value ?? 0;
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select()
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map((r) => ({
        id: r.id,
        type: r.type,
        title: r.title,
        body: r.body,
        entityType: r.entityType,
        entityId: r.entityId,
        readAt: r.readAt ? r.readAt.toISOString() : null,
        createdAt: r.createdAt.toISOString(),
      })),
      unreadCount,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      },
    };
  },

  async markRead(
    db: DbExecutor,
    recipientId: string,
    input: { notificationId?: string; all?: boolean },
  ): Promise<{ updatedCount: number }> {
    const now = new Date();
    const whereClause = input.all
      ? and(eq(notifications.recipientId, recipientId), isNull(notifications.readAt))
      : input.notificationId
        ? and(
            eq(notifications.id, input.notificationId),
            eq(notifications.recipientId, recipientId),
            isNull(notifications.readAt),
          )
        : null;

    if (!whereClause) {
      return { updatedCount: 0 };
    }

    const updated = await db
      .update(notifications)
      .set({ readAt: now })
      .where(whereClause)
      .returning({ id: notifications.id });

    return { updatedCount: updated.length };
  },

  async countUnread(db: DbExecutor, recipientId: string): Promise<number> {
    const [row] = await db
      .select({ value: count() })
      .from(notifications)
      .where(and(eq(notifications.recipientId, recipientId), isNull(notifications.readAt)));
    return row?.value ?? 0;
  },
};
