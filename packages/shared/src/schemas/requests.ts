import { z } from 'zod';
import { isShiftMutationRequestType } from '../domain/requests';
import { REQUEST_STATUSES, REQUEST_TYPES } from '../enums';
import { expectedVersionSchema, paginationQuerySchema, uuidSchema } from './common';
import { dateOnlySchema } from './roster';

export const createShiftRequestSchema = z
  .object({
    type: z.enum(REQUEST_TYPES),
    shiftId: uuidSchema.nullable().optional(),
    targetEmployeeId: uuidSchema.nullable().optional(),
    targetShiftId: uuidSchema.nullable().optional(),
    startDate: dateOnlySchema.nullable().optional(),
    endDate: dateOnlySchema.nullable().optional(),
    reason: z
      .string()
      .trim()
      .min(5, 'Ingresá un motivo de al menos 5 caracteres.')
      .max(600, 'El motivo no puede superar los 600 caracteres.'),
  })
  .superRefine((data, ctx) => {
    if (data.type === 'SHIFT_SWAP') {
      if (!data.shiftId) {
        ctx.addIssue({
          code: 'custom',
          path: ['shiftId'],
          message: 'Seleccioná el turno que querés intercambiar.',
        });
      }
      if (!data.targetEmployeeId) {
        ctx.addIssue({
          code: 'custom',
          path: ['targetEmployeeId'],
          message: 'Seleccioná el colega para el intercambio.',
        });
      }
      if (!data.targetShiftId) {
        ctx.addIssue({
          code: 'custom',
          path: ['targetShiftId'],
          message: 'Seleccioná el turno del colega a intercambiar.',
        });
      }
      if (data.shiftId && data.targetShiftId && data.shiftId === data.targetShiftId) {
        ctx.addIssue({
          code: 'custom',
          path: ['targetShiftId'],
          message: 'El turno destino no puede ser el mismo que el turno origen.',
        });
      }
      return;
    }

    if (data.type === 'SHIFT_COVER') {
      if (!data.shiftId) {
        ctx.addIssue({
          code: 'custom',
          path: ['shiftId'],
          message: 'Seleccioná el turno que necesita cobertura.',
        });
      }
      if (!data.targetEmployeeId) {
        ctx.addIssue({
          code: 'custom',
          path: ['targetEmployeeId'],
          message: 'Seleccioná el empleado que cubrirá el turno.',
        });
      }
      return;
    }

    if (!isShiftMutationRequestType(data.type)) {
      if (!data.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['startDate'],
          message: 'Indicá la fecha de inicio.',
        });
      }
      if (data.startDate && data.endDate && data.endDate < data.startDate) {
        ctx.addIssue({
          code: 'custom',
          path: ['endDate'],
          message: 'La fecha de fin debe ser igual o posterior a la fecha de inicio.',
        });
      }
    }
  });
export type CreateShiftRequestInput = z.infer<typeof createShiftRequestSchema>;

export const reviewShiftRequestSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REJECT']),
    comment: z.string().trim().max(500).nullable().optional(),
    expectedVersion: expectedVersionSchema,
    overrideWarnings: z.boolean().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECT') {
      const len = data.comment?.trim().length ?? 0;
      if (len < 5) {
        ctx.addIssue({
          code: 'custom',
          path: ['comment'],
          message:
            'El comentario es obligatorio para rechazar una solicitud (mínimo 5 caracteres).',
        });
      }
    }
  });
export type ReviewShiftRequestInput = z.infer<typeof reviewShiftRequestSchema>;

export const cancelShiftRequestSchema = z.object({
  expectedVersion: expectedVersionSchema,
});
export type CancelShiftRequestInput = z.infer<typeof cancelShiftRequestSchema>;

export const listShiftRequestsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(REQUEST_STATUSES).optional(),
  type: z.enum(REQUEST_TYPES).optional(),
  areaId: uuidSchema.optional(),
  requesterId: uuidSchema.optional(),
  scope: z.enum(['all', 'mine', 'inbox']).default('all'),
});
export type ListShiftRequestsQuery = z.infer<typeof listShiftRequestsQuerySchema>;

export const shiftRequestSummarySchema = z.object({
  workDate: dateOnlySchema,
  localStartTime: z.string(),
  localEndTime: z.string(),
  areaName: z.string(),
});

export const shiftRequestDtoSchema = z.object({
  id: uuidSchema,
  type: z.enum(REQUEST_TYPES),
  status: z.enum(REQUEST_STATUSES),
  requesterId: uuidSchema,
  requesterName: z.string(),
  areaId: uuidSchema.nullable(),
  areaName: z.string().nullable(),
  shiftId: uuidSchema.nullable(),
  shiftSummary: shiftRequestSummarySchema.nullable(),
  targetEmployeeId: uuidSchema.nullable(),
  targetEmployeeName: z.string().nullable(),
  targetShiftId: uuidSchema.nullable(),
  targetShiftSummary: shiftRequestSummarySchema.nullable(),
  startDate: dateOnlySchema.nullable(),
  endDate: dateOnlySchema.nullable(),
  reason: z.string(),
  reviewedById: uuidSchema.nullable(),
  reviewedByName: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  reviewComment: z.string().nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ShiftRequestDto = z.infer<typeof shiftRequestDtoSchema>;
