import type { UserRole, UserStatus } from '../enums';
import { AppError, ERROR_CODES } from '../errors';

export const ACTIONS = [
  'users:read',
  'users:create',
  'users:update',
  'users:change_role',
  'users:change_status',
  'users:reset_password',
  'settings:read',
  'settings:update',
  'areas:read',
  'areas:manage',
  'roster:read_all',
  'roster:read_area',
  'roster:read_own',
  'roster:manage',
  'requests:create',
  'requests:review_all',
  'requests:review_area',
  'reports:submit',
  'reports:read_all',
  'reports:read_area',
  'reports:read_own',
  'reports:amend',
  'rooms:manage',
  'rooms:operate',
  'guests:operate',
  'guests:anonymize',
  'payments:record',
  'finance:read',
  'audit:read',
  'desktop:use',
  'cash:operate',
  'cash:read_all',
  'housekeeping:read',
  'housekeeping:manage',
  'email:manage',
] as const;

export type Action = (typeof ACTIONS)[number];

export interface AuthActor {
  userId: string;
  role: UserRole;
  status: UserStatus;
  primaryAreaId: string | null;
  managedAreaIds: string[];
  assignedAreaIds: string[];
  isFrontDesk: boolean;
}

export interface ResourceContext {
  targetUserId?: string;
  areaId?: string | null;
  allowEmployeeAreaRosterView?: boolean;
}

const STEP_UP_ACTIONS = new Set<Action>([
  'users:create',
  'users:change_role',
  'users:change_status',
  'users:reset_password',
  'settings:update',
  'reports:amend',
  'guests:anonymize',
]);

export function requiresStepUp(action: Action): boolean {
  return STEP_UP_ACTIONS.has(action);
}

export function can(actor: AuthActor, action: Action, ctx?: ResourceContext): boolean {
  if (actor.status !== 'ACTIVE') {
    return false;
  }

  if (actor.role === 'OWNER') {
    return true;
  }

  switch (action) {
    case 'users:read':
    case 'users:create':
    case 'users:update':
    case 'users:change_role':
    case 'users:change_status':
    case 'users:reset_password':
    case 'settings:update':
    case 'areas:manage':
    case 'roster:read_all':
    case 'roster:manage':
    case 'requests:review_all':
    case 'reports:read_all':
    case 'reports:amend':
    case 'rooms:manage':
    case 'guests:anonymize':
    case 'finance:read':
    case 'audit:read':
    case 'email:manage':
      return false;

    case 'settings:read':
    case 'areas:read':
    case 'requests:create':
    case 'reports:submit':
    case 'housekeeping:read':
      return true;

    case 'roster:read_own':
    case 'reports:read_own':
      return ctx?.targetUserId === undefined || ctx.targetUserId === actor.userId;

    case 'roster:read_area': {
      if (actor.role === 'MANAGER') {
        if (!ctx?.areaId) {
          return actor.managedAreaIds.length > 0;
        }
        return actor.managedAreaIds.includes(ctx.areaId);
      }
      if (!ctx?.allowEmployeeAreaRosterView) {
        return false;
      }
      if (!ctx.areaId) {
        return actor.assignedAreaIds.length > 0 || actor.primaryAreaId !== null;
      }
      return actor.assignedAreaIds.includes(ctx.areaId) || actor.primaryAreaId === ctx.areaId;
    }

    case 'requests:review_area':
    case 'reports:read_area': {
      if (actor.role !== 'MANAGER') {
        return false;
      }
      if (!ctx?.areaId) {
        return actor.managedAreaIds.length > 0;
      }
      return actor.managedAreaIds.includes(ctx.areaId);
    }

    case 'rooms:operate':
      return actor.role === 'MANAGER' || actor.isFrontDesk;

    case 'guests:operate':
      return actor.role === 'MANAGER' || actor.isFrontDesk;

    case 'payments:record':
      return actor.isFrontDesk;

    case 'desktop:use':
      return actor.role === 'MANAGER' || actor.isFrontDesk;

    case 'cash:operate':
      return actor.role === 'MANAGER' || actor.isFrontDesk;

    case 'cash:read_all':
    case 'housekeeping:manage':
      return actor.role === 'MANAGER';

    default: {
      const _exhaustive: never = action;
      return _exhaustive;
    }
  }
}

export function assertCan(actor: AuthActor, action: Action, ctx?: ResourceContext): void {
  if (!can(actor, action, ctx)) {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'No tenés permisos suficientes para realizar esta acción.',
    );
  }
}
