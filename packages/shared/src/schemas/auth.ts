import { z } from 'zod';
import { CLIENT_TYPES, USER_ROLES, USER_STATUSES } from '../enums';
import { emailSchema, uuidSchema } from './common';

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Ingresá tu contraseña.').max(128),
  clientType: z.enum(CLIENT_TYPES).default('WEB'),
  deviceName: z.string().trim().min(1).max(120).optional(),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(20, 'Token de invitación inválido.').max(256),
  password: z.string().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(128),
});
export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const requestPasswordResetSchema = z.object({
  email: emailSchema,
});
export type RequestPasswordResetInput = z.infer<typeof requestPasswordResetSchema>;

export const confirmPasswordResetSchema = z.object({
  token: z.string().trim().min(20, 'Token de recuperación inválido.').max(256),
  password: z.string().min(12, 'La contraseña debe tener al menos 12 caracteres.').max(128),
});
export type ConfirmPasswordResetInput = z.infer<typeof confirmPasswordResetSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().trim().min(20).max(256),
});
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const stepUpSchema = z.object({
  password: z.string().min(1, 'Confirmá tu contraseña actual.').max(128),
});
export type StepUpInput = z.infer<typeof stepUpSchema>;

export const authUserDtoSchema = z.object({
  id: uuidSchema,
  email: z.email(),
  fullName: z.string(),
  phone: z.string().nullable(),
  role: z.enum(USER_ROLES),
  status: z.enum(USER_STATUSES),
  primaryAreaId: uuidSchema.nullable(),
  managedAreaIds: z.array(uuidSchema),
  assignedAreaIds: z.array(uuidSchema),
  isFrontDesk: z.boolean(),
});
export type AuthUserDto = z.infer<typeof authUserDtoSchema>;

export const authMeResponseSchema = z.object({
  user: authUserDtoSchema,
  session: z.object({
    id: uuidSchema,
    clientType: z.enum(CLIENT_TYPES),
    isElevated: z.boolean(),
    elevatedUntil: z.iso.datetime().nullable(),
    idleExpiresAt: z.iso.datetime(),
    absoluteExpiresAt: z.iso.datetime(),
  }),
  csrfToken: z.string().optional(),
});
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;
