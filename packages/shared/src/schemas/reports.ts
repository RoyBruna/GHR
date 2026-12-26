import { z } from 'zod';
import { ALLOWED_IMAGE_MIME_TYPES, REPORT_ATTACHMENT_MAX_BYTES } from '../domain/reports';
import { paginationQuerySchema, uuidSchema } from './common';
import { dateOnlySchema } from './roster';

export const checklistTemplateItemInputSchema = z.object({
  id: uuidSchema.optional(),
  label: z
    .string()
    .trim()
    .min(2, 'Cada ítem debe tener al menos 2 caracteres.')
    .max(200, 'Cada ítem no puede superar los 200 caracteres.'),
  isRequired: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(500),
});
export type ChecklistTemplateItemInputDto = z.infer<typeof checklistTemplateItemInputSchema>;

export const upsertChecklistTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Ingresá el nombre de la plantilla.')
    .max(120, 'El nombre no puede superar los 120 caracteres.'),
  description: z.string().trim().max(300).nullable().optional(),
  items: z
    .array(checklistTemplateItemInputSchema)
    .min(1, 'La plantilla debe incluir al menos un ítem.')
    .max(50, 'La plantilla admite como máximo 50 ítems.'),
});
export type UpsertChecklistTemplateInput = z.infer<typeof upsertChecklistTemplateSchema>;

export const checklistTemplateItemDtoSchema = z.object({
  id: uuidSchema,
  label: z.string(),
  isRequired: z.boolean(),
  sortOrder: z.number().int(),
  isActive: z.boolean(),
});

export const checklistTemplateDtoSchema = z.object({
  id: uuidSchema,
  areaId: uuidSchema,
  areaCode: z.string(),
  areaName: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  version: z.number().int(),
  items: z.array(checklistTemplateItemDtoSchema),
  updatedAt: z.iso.datetime(),
});
export type ChecklistTemplateDto = z.infer<typeof checklistTemplateDtoSchema>;

export const checklistSnapshotItemDtoSchema = z.object({
  itemId: uuidSchema,
  label: z.string(),
  isRequired: z.boolean(),
  checked: z.boolean(),
  note: z.string().nullable(),
});

export const submitShiftReportSchema = z.object({
  shiftId: uuidSchema,
  checklistResponses: z
    .array(
      z.object({
        itemId: uuidSchema,
        checked: z.boolean(),
        note: z.string().trim().max(300).nullable().optional(),
      }),
    )
    .max(50)
    .default([]),
  summary: z
    .string()
    .trim()
    .min(5, 'Ingresá un resumen de tareas de al menos 5 caracteres.')
    .max(2000, 'El resumen no puede superar los 2000 caracteres.'),
  observations: z.string().trim().max(2000).nullable().optional(),
  requiresFollowUp: z.boolean().default(false),
});
export type SubmitShiftReportInput = z.infer<typeof submitShiftReportSchema>;

export const resolveReportFollowUpSchema = z.object({
  resolutionNote: z
    .string()
    .trim()
    .min(5, 'Ingresá una nota de resolución de al menos 5 caracteres.')
    .max(1000, 'La nota no puede superar los 1000 caracteres.'),
});
export type ResolveReportFollowUpInput = z.infer<typeof resolveReportFollowUpSchema>;

export const amendShiftReportChangesSchema = z
  .object({
    summary: z.string().trim().min(5).max(2000).optional(),
    observations: z.string().trim().max(2000).nullable().optional(),
    requiresFollowUp: z.boolean().optional(),
    checklistNotes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (data) =>
      data.summary !== undefined ||
      data.observations !== undefined ||
      data.requiresFollowUp !== undefined ||
      data.checklistNotes !== undefined,
    { error: 'Indicá al menos un campo a corregir en la enmienda.' },
  );

export const amendShiftReportSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(10, 'El motivo de la enmienda debe tener al menos 10 caracteres.')
    .max(500, 'El motivo no puede superar los 500 caracteres.'),
  changes: amendShiftReportChangesSchema,
});
export type AmendShiftReportInput = z.infer<typeof amendShiftReportSchema>;

export const listShiftReportsQuerySchema = paginationQuerySchema.extend({
  from: dateOnlySchema.optional(),
  to: dateOnlySchema.optional(),
  areaId: uuidSchema.optional(),
  employeeId: uuidSchema.optional(),
  requiresFollowUp: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
  unresolvedOnly: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .optional(),
});
export type ListShiftReportsQuery = z.infer<typeof listShiftReportsQuerySchema>;

export const shiftReportAttachmentDtoSchema = z.object({
  id: uuidSchema,
  reportId: uuidSchema,
  originalFilename: z.string(),
  mimeType: z.enum(ALLOWED_IMAGE_MIME_TYPES),
  sizeBytes: z.number().int().min(1).max(REPORT_ATTACHMENT_MAX_BYTES),
  createdAt: z.iso.datetime(),
});
export type ShiftReportAttachmentDto = z.infer<typeof shiftReportAttachmentDtoSchema>;

export const shiftReportAmendmentDtoSchema = z.object({
  id: uuidSchema,
  reportId: uuidSchema,
  amendedById: uuidSchema.nullable(),
  amendedByName: z.string().nullable(),
  reason: z.string(),
  changes: z.record(z.string(), z.unknown()),
  createdAt: z.iso.datetime(),
});
export type ShiftReportAmendmentDto = z.infer<typeof shiftReportAmendmentDtoSchema>;

export const shiftReportDtoSchema = z.object({
  id: uuidSchema,
  shiftId: uuidSchema,
  workDate: dateOnlySchema,
  localStartTime: z.string(),
  localEndTime: z.string(),
  crossesMidnight: z.boolean(),
  employeeId: uuidSchema,
  employeeName: z.string(),
  areaId: uuidSchema,
  areaName: z.string(),
  areaColorHex: z.string(),
  templateId: uuidSchema.nullable(),
  checklistCompletedCount: z.number().int(),
  checklistTotalCount: z.number().int(),
  summary: z.string(),
  observations: z.string().nullable(),
  requiresFollowUp: z.boolean(),
  followUpResolvedAt: z.iso.datetime().nullable(),
  followUpResolvedByName: z.string().nullable(),
  followUpResolutionNote: z.string().nullable(),
  isAmended: z.boolean(),
  attachmentCount: z.number().int(),
  submittedAt: z.iso.datetime(),
});
export type ShiftReportDto = z.infer<typeof shiftReportDtoSchema>;

export const shiftReportDetailDtoSchema = shiftReportDtoSchema.extend({
  checklistSnapshot: z.array(checklistSnapshotItemDtoSchema),
  attachments: z.array(shiftReportAttachmentDtoSchema),
  amendments: z.array(shiftReportAmendmentDtoSchema),
});
export type ShiftReportDetailDto = z.infer<typeof shiftReportDetailDtoSchema>;
