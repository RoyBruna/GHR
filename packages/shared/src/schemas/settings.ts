import { z } from 'zod';
import { DATE_FORMATS } from '../enums';
import {
  currencyCodeSchema,
  expectedVersionSchema,
  hexColorSchema,
  ianaTimeZoneSchema,
  uuidSchema,
} from './common';

export const featureFlagsSchema = z.record(z.string().min(1).max(64), z.boolean());
export type FeatureFlags = z.infer<typeof featureFlagsSchema>;

export const updateHotelSettingsSchema = z.object({
  name: z.string().trim().min(2, 'Ingresá el nombre del establecimiento.').max(120),
  address: z.string().trim().min(3, 'Ingresá la dirección.').max(300),
  maxGuestCapacity: z.number().int().min(1).max(2000),
  totalRooms: z.number().int().min(1).max(1000),
  timezone: ianaTimeZoneSchema,
  dateFormat: z.enum(DATE_FORMATS),
  currencyCode: currencyCodeSchema,
  allowEmployeeAreaRosterView: z.boolean(),
  maxWeeklyHours: z.number().int().min(20).max(80),
  minRestHoursBetweenShifts: z.number().int().min(6).max(24),
  maxConsecutiveWorkDays: z.number().int().min(1).max(14),
  guestDataRetentionDays: z.number().int().min(30).max(3650),
  featureFlags: featureFlagsSchema.optional(),
  expectedVersion: expectedVersionSchema,
});
export type UpdateHotelSettingsInput = z.infer<typeof updateHotelSettingsSchema>;

export const hotelSettingsDtoSchema = z.object({
  id: uuidSchema,
  name: z.string(),
  address: z.string(),
  maxGuestCapacity: z.number().int(),
  totalRooms: z.number().int(),
  timezone: z.string(),
  dateFormat: z.enum(DATE_FORMATS),
  currencyCode: z.string(),
  allowEmployeeAreaRosterView: z.boolean(),
  maxWeeklyHours: z.number().int(),
  minRestHoursBetweenShifts: z.number().int(),
  maxConsecutiveWorkDays: z.number().int(),
  guestDataRetentionDays: z.number().int(),
  featureFlags: featureFlagsSchema,
  version: z.number().int(),
  updatedAt: z.iso.datetime(),
});
export type HotelSettingsDto = z.infer<typeof hotelSettingsDtoSchema>;

export const createWorkAreaSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_]{2,32}$/, 'El código debe usar letras mayúsculas, números o guión bajo.'),
  name: z.string().trim().min(2).max(80),
  colorHex: hexColorSchema.default('#1E3A5F'),
  isFrontDesk: z.boolean().default(false),
  displayOrder: z.number().int().min(0).max(100).default(0),
});
export type CreateWorkAreaInput = z.infer<typeof createWorkAreaSchema>;

export const updateWorkAreaSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  colorHex: hexColorSchema.optional(),
  isFrontDesk: z.boolean().optional(),
  isActive: z.boolean().optional(),
  displayOrder: z.number().int().min(0).max(100).optional(),
});
export type UpdateWorkAreaInput = z.infer<typeof updateWorkAreaSchema>;

export const workAreaDtoSchema = z.object({
  id: uuidSchema,
  code: z.string(),
  name: z.string(),
  colorHex: z.string(),
  isFrontDesk: z.boolean(),
  isActive: z.boolean(),
  displayOrder: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type WorkAreaDto = z.infer<typeof workAreaDtoSchema>;
