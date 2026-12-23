import { z } from 'zod';
import { ROSTER_CONFLICT_CODES } from '../domain/roster';
import { SHIFT_CHANGE_TYPES, SHIFT_STATUSES } from '../enums';
import { expectedVersionSchema, uuidSchema } from './common';

export const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD.');

export const timeOnlySchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'El horario debe tener formato HH:mm.');

export const rosterConflictSchema = z.object({
  code: z.enum(ROSTER_CONFLICT_CODES),
  severity: z.enum(['BLOCKING', 'WARNING']),
  message: z.string(),
  relatedShiftId: uuidSchema.optional(),
  details: z.record(z.string(), z.union([z.number(), z.string()])).optional(),
});

export const listShiftsQuerySchema = z
  .object({
    from: dateOnlySchema,
    to: dateOnlySchema,
    areaId: uuidSchema.optional(),
    employeeId: uuidSchema.optional(),
    status: z.enum(SHIFT_STATUSES).optional(),
    includeCarryover: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional()
      .default(true),
  })
  .refine((data) => data.to >= data.from, {
    error: 'La fecha final debe ser igual o posterior a la fecha inicial.',
    path: ['to'],
  });
export type ListShiftsQuery = z.infer<typeof listShiftsQuerySchema>;

export const createShiftSchema = z.object({
  workDate: dateOnlySchema,
  startTime: timeOnlySchema,
  endTime: timeOnlySchema,
  areaId: uuidSchema,
  employeeId: uuidSchema,
  status: z.enum(SHIFT_STATUSES).default('SCHEDULED'),
  notes: z
    .string()
    .trim()
    .max(500, 'Las notas no pueden superar los 500 caracteres.')
    .nullable()
    .optional(),
  overrideWarnings: z.boolean().default(false),
  overrideReason: z.string().trim().max(250).optional(),
});
export type CreateShiftInput = z.infer<typeof createShiftSchema>;

export const updateShiftSchema = z.object({
  workDate: dateOnlySchema.optional(),
  startTime: timeOnlySchema.optional(),
  endTime: timeOnlySchema.optional(),
  areaId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  status: z.enum(SHIFT_STATUSES).optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  expectedVersion: expectedVersionSchema,
  overrideWarnings: z.boolean().default(false),
  overrideReason: z.string().trim().max(250).optional(),
  changeReason: z.string().trim().max(250).optional(),
});
export type UpdateShiftInput = z.infer<typeof updateShiftSchema>;

export const deleteShiftSchema = z.object({
  expectedVersion: expectedVersionSchema,
  reason: z.string().trim().max(250).optional(),
});
export type DeleteShiftInput = z.infer<typeof deleteShiftSchema>;

export const previewShiftConflictsSchema = z.object({
  shiftId: uuidSchema.optional(),
  workDate: dateOnlySchema,
  startTime: timeOnlySchema,
  endTime: timeOnlySchema,
  employeeId: uuidSchema,
});
export type PreviewShiftConflictsInput = z.infer<typeof previewShiftConflictsSchema>;

export const duplicateRosterWeekSchema = z
  .object({
    sourceWeekStart: dateOnlySchema,
    targetWeekStart: dateOnlySchema,
    areaId: uuidSchema.optional(),
    overrideWarnings: z.boolean().default(false),
    overrideReason: z.string().trim().max(250).optional(),
  })
  .refine((data) => data.sourceWeekStart !== data.targetWeekStart, {
    error: 'La semana destino debe ser distinta a la semana origen.',
    path: ['targetWeekStart'],
  });
export type DuplicateRosterWeekInput = z.infer<typeof duplicateRosterWeekSchema>;

export const exportRosterQuerySchema = z
  .object({
    format: z.enum(['csv', 'pdf']),
    from: dateOnlySchema,
    to: dateOnlySchema,
    areaId: uuidSchema.optional(),
    employeeId: uuidSchema.optional(),
  })
  .refine((data) => data.to >= data.from, {
    error: 'La fecha final debe ser igual o posterior a la fecha inicial.',
    path: ['to'],
  });
export type ExportRosterQuery = z.infer<typeof exportRosterQuerySchema>;

export const shiftDtoSchema = z.object({
  id: uuidSchema,
  workDate: dateOnlySchema,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  localStartTime: timeOnlySchema,
  localEndTime: timeOnlySchema,
  crossesMidnight: z.boolean(),
  durationMinutes: z.number().int(),
  areaId: uuidSchema,
  areaCode: z.string(),
  areaName: z.string(),
  areaColorHex: z.string(),
  employeeId: uuidSchema,
  employeeName: z.string(),
  employeeEmail: z.string(),
  status: z.enum(SHIFT_STATUSES),
  notes: z.string().nullable(),
  isCarryover: z.boolean().optional(),
  version: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type ShiftDto = z.infer<typeof shiftDtoSchema>;

export const shiftHistoryDtoSchema = z.object({
  id: uuidSchema,
  shiftId: uuidSchema,
  shiftVersion: z.number().int(),
  changeType: z.enum(SHIFT_CHANGE_TYPES),
  snapshot: z.object({
    workDate: dateOnlySchema,
    startsAt: z.iso.datetime(),
    endsAt: z.iso.datetime(),
    areaId: uuidSchema,
    areaName: z.string(),
    employeeId: uuidSchema,
    employeeName: z.string(),
    status: z.enum(SHIFT_STATUSES),
    notes: z.string().nullable(),
  }),
  changedById: uuidSchema.nullable(),
  changedByName: z.string().nullable(),
  reason: z.string().nullable(),
  changedAt: z.iso.datetime(),
});
export type ShiftHistoryDto = z.infer<typeof shiftHistoryDtoSchema>;
