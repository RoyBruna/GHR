import { z } from 'zod';
import { NOTIFICATION_TYPES } from '../enums';
import { paginationQuerySchema, uuidSchema } from './common';

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional()
    .default(false),
});
export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;

export const markNotificationsReadSchema = z
  .object({
    notificationId: uuidSchema.optional(),
    all: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.notificationId) || data.all === true, {
    error: 'Indicá una notificación o marcá todas como leídas.',
  });
export type MarkNotificationsReadInput = z.infer<typeof markNotificationsReadSchema>;

export const notificationDtoSchema = z.object({
  id: uuidSchema,
  type: z.enum(NOTIFICATION_TYPES),
  title: z.string(),
  body: z.string(),
  entityType: z.string(),
  entityId: uuidSchema.nullable(),
  readAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type NotificationDto = z.infer<typeof notificationDtoSchema>;
