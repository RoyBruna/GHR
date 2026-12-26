import { describe, expect, it } from 'vitest';
import {
  canTransitionRequestStatus,
  createShiftRequestSchema,
  isShiftMutationRequestType,
  isUnavailabilityRequestType,
  markNotificationsReadSchema,
  reviewShiftRequestSchema,
} from '../../index';

const SHIFT_A = '01950000-0000-7000-8000-000000000001';
const SHIFT_B = '01950000-0000-7000-8000-000000000002';
const EMP_B = '01950000-0000-7000-8000-000000000010';

describe('Shift request domain helpers', () => {
  it('classifies shift-mutation and unavailability types accurately', () => {
    expect(isShiftMutationRequestType('SHIFT_SWAP')).toBe(true);
    expect(isShiftMutationRequestType('SHIFT_COVER')).toBe(true);
    expect(isShiftMutationRequestType('LEAVE')).toBe(false);

    expect(isUnavailabilityRequestType('LEAVE')).toBe(true);
    expect(isUnavailabilityRequestType('UNAVAILABILITY')).toBe(true);
    expect(isUnavailabilityRequestType('BIRTHDAY')).toBe(false);
    expect(isUnavailabilityRequestType('AVAILABILITY')).toBe(false);
  });

  it('allows transitions strictly from PENDING', () => {
    expect(canTransitionRequestStatus('PENDING', 'APPROVED')).toBe(true);
    expect(canTransitionRequestStatus('PENDING', 'REJECTED')).toBe(true);
    expect(canTransitionRequestStatus('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransitionRequestStatus('APPROVED', 'REJECTED')).toBe(false);
    expect(canTransitionRequestStatus('REJECTED', 'APPROVED')).toBe(false);
    expect(canTransitionRequestStatus('CANCELLED', 'APPROVED')).toBe(false);
  });
});

describe('Shift request Zod validation', () => {
  it('validates SHIFT_SWAP requiring distinct source and target shifts', () => {
    const valid = createShiftRequestSchema.safeParse({
      type: 'SHIFT_SWAP',
      shiftId: SHIFT_A,
      targetEmployeeId: EMP_B,
      targetShiftId: SHIFT_B,
      reason: 'Turno médico programado por la mañana.',
    });
    expect(valid.success).toBe(true);

    const sameShift = createShiftRequestSchema.safeParse({
      type: 'SHIFT_SWAP',
      shiftId: SHIFT_A,
      targetEmployeeId: EMP_B,
      targetShiftId: SHIFT_A,
      reason: 'Intercambio inválido.',
    });
    expect(sameShift.success).toBe(false);

    const missingTargetShift = createShiftRequestSchema.safeParse({
      type: 'SHIFT_SWAP',
      shiftId: SHIFT_A,
      targetEmployeeId: EMP_B,
      reason: 'Falta turno destino.',
    });
    expect(missingTargetShift.success).toBe(false);
  });

  it('validates SHIFT_COVER and date-based request types', () => {
    expect(
      createShiftRequestSchema.safeParse({
        type: 'SHIFT_COVER',
        shiftId: SHIFT_A,
        targetEmployeeId: EMP_B,
        reason: 'Necesito cobertura por examen universitario.',
      }).success,
    ).toBe(true);

    expect(
      createShiftRequestSchema.safeParse({
        type: 'SHIFT_COVER',
        shiftId: SHIFT_A,
        reason: 'Sin colega asignado.',
      }).success,
    ).toBe(false);

    expect(
      createShiftRequestSchema.safeParse({
        type: 'LEAVE',
        startDate: '2026-08-10',
        endDate: '2026-08-12',
        reason: 'Licencia por trámite personal.',
      }).success,
    ).toBe(true);

    expect(
      createShiftRequestSchema.safeParse({
        type: 'UNAVAILABILITY',
        startDate: '2026-08-15',
        endDate: '2026-08-10',
        reason: 'Rango invertido.',
      }).success,
    ).toBe(false);

    expect(
      createShiftRequestSchema.safeParse({
        type: 'BIRTHDAY',
        reason: 'Falta la fecha de inicio.',
      }).success,
    ).toBe(false);
  });

  it('requires comment >= 5 chars when rejecting a request', () => {
    expect(
      reviewShiftRequestSchema.safeParse({
        decision: 'APPROVE',
        expectedVersion: 1,
      }).success,
    ).toBe(true);

    expect(
      reviewShiftRequestSchema.safeParse({
        decision: 'REJECT',
        comment: 'No',
        expectedVersion: 1,
      }).success,
    ).toBe(false);

    expect(
      reviewShiftRequestSchema.safeParse({
        decision: 'REJECT',
        comment: 'Sin cobertura disponible ese día.',
        expectedVersion: 1,
      }).success,
    ).toBe(true);
  });

  it('validates markNotificationsReadSchema', () => {
    expect(markNotificationsReadSchema.safeParse({}).success).toBe(false);
    expect(markNotificationsReadSchema.safeParse({ all: true }).success).toBe(true);
    expect(markNotificationsReadSchema.safeParse({ notificationId: SHIFT_A }).success).toBe(true);
  });
});
