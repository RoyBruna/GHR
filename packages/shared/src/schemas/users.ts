import { z } from 'zod';
import { USER_ROLES, USER_STATUSES } from '../enums';
import { emailSchema, expectedVersionSchema, paginationQuerySchema, uuidSchema } from './common';

export const areaAssignmentInputSchema = z.object({
  areaId: uuidSchema,
  isAreaManager: z.boolean().default(false),
});

export const createUserSchema = z.object({
  email: emailSchema,
  fullName: z
    .string()
    .trim()
    .min(2, 'Ingresá el nombre completo.')
    .max(120, 'El nombre no puede superar los 120 caracteres.'),
  phone: z
    .string()
    .trim()
    .max(32, 'El teléfono no puede superar los 32 caracteres.')
    .optional()
    .nullable(),
  role: z.enum(USER_ROLES),
  primaryAreaId: uuidSchema.nullable().optional(),
  areaAssignments: z.array(areaAssignmentInputSchema).max(20).optional(),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z.string().trim().max(32).nullable().optional(),
  primaryAreaId: uuidSchema.nullable().optional(),
  areaAssignments: z.array(areaAssignmentInputSchema).max(20).optional(),
  expectedVersion: expectedVersionSchema,
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const changeUserRoleSchema = z.object({
  role: z.enum(USER_ROLES),
  expectedVersion: expectedVersionSchema,
});
export type ChangeUserRoleInput = z.infer<typeof changeUserRoleSchema>;

export const changeUserStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'DISABLED'] as const),
  expectedVersion: expectedVersionSchema,
});
export type ChangeUserStatusInput = z.infer<typeof changeUserStatusSchema>;

export const listUsersQuerySchema = paginationQuerySchema.extend({
  role: z.enum(USER_ROLES).optional(),
  status: z.enum(USER_STATUSES).optional(),
  areaId: uuidSchema.optional(),
  search: z.string().trim().max(100).optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const userDtoSchema = z.object({
  id: uuidSchema,
  email: z.email(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
  primaryAreaId: uuidSchema.nullable(),
  primaryAreaName: z.string().nullable(),
  areas: z.array(
    z.object({
      areaId: uuidSchema,
      areaName: z.string(),
      isAreaManager: z.boolean(),
      isFrontDesk: z.boolean(),
    }),
  ),
  isLocked: z.boolean(),
  lastLoginAt: z.iso.datetime().nullable(),
  version: z.number().int(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type UserDto = z.infer<typeof userDtoSchema>;
