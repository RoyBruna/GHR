import { describe, expect, it } from 'vitest';
import { AppError, assertCan, type AuthActor, can, requiresStepUp } from '../../index';

const AREA_RECEPTION = '01950000-0000-7000-8000-000000000001';
const AREA_HOUSEKEEPING = '01950000-0000-7000-8000-000000000002';
const AREA_KITCHEN = '01950000-0000-7000-8000-000000000003';

const owner: AuthActor = {
  userId: '01950000-0000-7000-8000-000000000010',
  role: 'OWNER',
  status: 'ACTIVE',
  primaryAreaId: null,
  managedAreaIds: [],
  assignedAreaIds: [],
  isFrontDesk: false,
};

const manager: AuthActor = {
  userId: '01950000-0000-7000-8000-000000000011',
  role: 'MANAGER',
  status: 'ACTIVE',
  primaryAreaId: AREA_RECEPTION,
  managedAreaIds: [AREA_RECEPTION, AREA_HOUSEKEEPING],
  assignedAreaIds: [AREA_RECEPTION, AREA_HOUSEKEEPING],
  isFrontDesk: true,
};

const receptionEmployee: AuthActor = {
  userId: '01950000-0000-7000-8000-000000000012',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  primaryAreaId: AREA_RECEPTION,
  managedAreaIds: [],
  assignedAreaIds: [AREA_RECEPTION],
  isFrontDesk: true,
};

const kitchenEmployee: AuthActor = {
  userId: '01950000-0000-7000-8000-000000000013',
  role: 'EMPLOYEE',
  status: 'ACTIVE',
  primaryAreaId: AREA_KITCHEN,
  managedAreaIds: [],
  assignedAreaIds: [AREA_KITCHEN],
  isFrontDesk: false,
};

describe('RBAC domain policy', () => {
  it('grants OWNER full access across administrative and operational actions', () => {
    expect(can(owner, 'users:create')).toBe(true);
    expect(can(owner, 'settings:update')).toBe(true);
    expect(can(owner, 'audit:read')).toBe(true);
    expect(can(owner, 'guests:anonymize')).toBe(true);
  });

  it('denies all actions to non-ACTIVE actors regardless of role', () => {
    const disabledOwner: AuthActor = { ...owner, status: 'DISABLED' };
    expect(can(disabledOwner, 'users:read')).toBe(false);
    expect(can(disabledOwner, 'settings:read')).toBe(false);
  });

  it('scopes MANAGER approvals and reports strictly to managed areas', () => {
    expect(can(manager, 'requests:review_area', { areaId: AREA_RECEPTION })).toBe(true);
    expect(can(manager, 'requests:review_area', { areaId: AREA_HOUSEKEEPING })).toBe(true);
    expect(can(manager, 'requests:review_area', { areaId: AREA_KITCHEN })).toBe(false);
    expect(can(manager, 'users:create')).toBe(false);
    expect(can(manager, 'audit:read')).toBe(false);
  });

  it('restricts EMPLOYEE roster visibility by ownership and hotel area flag', () => {
    expect(can(kitchenEmployee, 'roster:read_own', { targetUserId: kitchenEmployee.userId })).toBe(
      true,
    );
    expect(can(kitchenEmployee, 'roster:read_own', { targetUserId: manager.userId })).toBe(false);
    expect(
      can(kitchenEmployee, 'roster:read_area', {
        areaId: AREA_KITCHEN,
        allowEmployeeAreaRosterView: false,
      }),
    ).toBe(false);
    expect(
      can(kitchenEmployee, 'roster:read_area', {
        areaId: AREA_KITCHEN,
        allowEmployeeAreaRosterView: true,
      }),
    ).toBe(true);
    expect(
      can(kitchenEmployee, 'roster:read_area', {
        areaId: AREA_RECEPTION,
        allowEmployeeAreaRosterView: true,
      }),
    ).toBe(false);
  });

  it('grants front-desk operational permissions only to front-desk employees', () => {
    expect(can(receptionEmployee, 'guests:operate')).toBe(true);
    expect(can(receptionEmployee, 'payments:record')).toBe(true);
    expect(can(receptionEmployee, 'desktop:use')).toBe(true);
    expect(can(receptionEmployee, 'finance:read')).toBe(false);
    expect(can(receptionEmployee, 'guests:anonymize')).toBe(false);

    expect(can(kitchenEmployee, 'guests:operate')).toBe(false);
    expect(can(kitchenEmployee, 'payments:record')).toBe(false);
    expect(can(kitchenEmployee, 'desktop:use')).toBe(false);
  });

  it('flags sensitive mutations as requiring step-up elevation', () => {
    expect(requiresStepUp('users:create')).toBe(true);
    expect(requiresStepUp('users:change_role')).toBe(true);
    expect(requiresStepUp('settings:update')).toBe(true);
    expect(requiresStepUp('reports:submit')).toBe(false);
  });

  it('throws AppError FORBIDDEN from assertCan', () => {
    expect(() => assertCan(kitchenEmployee, 'users:read')).toThrow(AppError);
  });
});
