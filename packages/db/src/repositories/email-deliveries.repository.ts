import type { EmailDeliveryDto, EmailDeliveryStatus } from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { desc } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { emailDeliveries } from '../schema/tables';

export const emailDeliveriesRepository = {
  async create(
    db: DbExecutor,
    input: {
      recipientEmail: string;
      template: string;
      subject: string;
      status: EmailDeliveryStatus;
      provider: string;
      providerMessageId?: string | null;
      errorMessage?: string | null;
      entityType?: string | null;
      entityId?: string | null;
    },
  ): Promise<EmailDeliveryDto> {
    const [created] = await db
      .insert(emailDeliveries)
      .values({
        id: generateUuidV7(),
        recipientEmail: input.recipientEmail.trim().toLowerCase(),
        template: input.template,
        subject: input.subject.slice(0, 200),
        status: input.status,
        provider: input.provider,
        providerMessageId: input.providerMessageId ?? null,
        errorMessage: input.errorMessage ? input.errorMessage.slice(0, 500) : null,
        entityType: input.entityType ?? null,
        entityId: input.entityId ?? null,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar el envío de email.');
    }

    return {
      id: created.id,
      recipientEmail: created.recipientEmail,
      template: created.template,
      subject: created.subject,
      status: created.status,
      provider: created.provider,
      providerMessageId: created.providerMessageId,
      errorMessage: created.errorMessage,
      entityType: created.entityType,
      entityId: created.entityId,
      createdAt: created.createdAt.toISOString(),
    };
  },

  async listRecent(db: DbExecutor, limit = 20): Promise<EmailDeliveryDto[]> {
    const rows = await db
      .select()
      .from(emailDeliveries)
      .orderBy(desc(emailDeliveries.createdAt))
      .limit(Math.min(Math.max(limit, 1), 100));

    return rows.map((row) => ({
      id: row.id,
      recipientEmail: row.recipientEmail,
      template: row.template,
      subject: row.subject,
      status: row.status,
      provider: row.provider,
      providerMessageId: row.providerMessageId,
      errorMessage: row.errorMessage,
      entityType: row.entityType,
      entityId: row.entityId,
      createdAt: row.createdAt.toISOString(),
    }));
  },
};
