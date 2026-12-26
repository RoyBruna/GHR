import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../errors';
import {
  assertCheckInEligibility,
  assertReservationTransition,
  calculateNights,
  canTransitionReservationStatus,
  computeOccupancyPercent,
  computePaymentStatus,
  containsLikelyCardPan,
  generateConfirmationCode,
  normalizeDocumentNumber,
} from '../reservations';

describe('reservations domain rules', () => {
  it('enforces strict reservation status transition matrix', () => {
    expect(canTransitionReservationStatus('RESERVED', 'CHECKED_IN')).toBe(true);
    expect(canTransitionReservationStatus('RESERVED', 'CANCELLED')).toBe(true);
    expect(canTransitionReservationStatus('RESERVED', 'NO_SHOW')).toBe(true);
    expect(canTransitionReservationStatus('CHECKED_IN', 'CHECKED_OUT')).toBe(true);

    expect(canTransitionReservationStatus('RESERVED', 'CHECKED_OUT')).toBe(false);
    expect(canTransitionReservationStatus('CHECKED_IN', 'CANCELLED')).toBe(false);
    expect(canTransitionReservationStatus('CHECKED_OUT', 'CHECKED_IN')).toBe(false);
    expect(canTransitionReservationStatus('CANCELLED', 'RESERVED')).toBe(false);

    expect(() => assertReservationTransition('CHECKED_OUT', 'RESERVED')).toThrow(
      expect.objectContaining({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION }),
    );
  });

  it('computes payment statuses accurately', () => {
    expect(computePaymentStatus(0, 0)).toBe('PAID');
    expect(computePaymentStatus(150000, 0)).toBe('PENDING');
    expect(computePaymentStatus(150000, 50000)).toBe('PARTIAL');
    expect(computePaymentStatus(150000, 150000)).toBe('PAID');
    expect(computePaymentStatus(150000, 180000)).toBe('PAID');
  });

  it('calculates stay nights and rejects invalid ranges', () => {
    expect(calculateNights('2026-12-23', '2026-12-26')).toBe(3);
    expect(calculateNights('2026-12-30', '2027-01-02')).toBe(3);
    expect(() => calculateNights('2026-12-25', '2026-12-25')).toThrow();
    expect(() => calculateNights('2026-12-26', '2026-12-25')).toThrow();
  });

  it('validates check-in eligibility rules', () => {
    expect(() =>
      assertCheckInEligibility({
        guestDocumentNumber: '30.123.456',
        guestAnonymizedAt: null,
        guestsCount: 2,
        roomMaxCapacity: 2,
        roomStatus: 'AVAILABLE',
      }),
    ).not.toThrow();

    expect(() =>
      assertCheckInEligibility({
        guestDocumentNumber: '30.123.456',
        guestAnonymizedAt: null,
        guestsCount: 3,
        roomMaxCapacity: 2,
        roomStatus: 'AVAILABLE',
      }),
    ).toThrow(expect.objectContaining({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION }));

    expect(() =>
      assertCheckInEligibility({
        guestDocumentNumber: 'AB',
        guestAnonymizedAt: null,
        guestsCount: 1,
        roomMaxCapacity: 2,
        roomStatus: 'AVAILABLE',
      }),
    ).toThrow(expect.objectContaining({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION }));

    expect(() =>
      assertCheckInEligibility({
        guestDocumentNumber: '30.123.456',
        guestAnonymizedAt: null,
        guestsCount: 1,
        roomMaxCapacity: 2,
        roomStatus: 'MAINTENANCE',
      }),
    ).toThrow(expect.objectContaining({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION }));

    expect(() =>
      assertCheckInEligibility({
        guestDocumentNumber: 'ANON-12345678',
        guestAnonymizedAt: new Date(),
        guestsCount: 1,
        roomMaxCapacity: 2,
        roomStatus: 'AVAILABLE',
      }),
    ).toThrow(expect.objectContaining({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION }));
  });

  it('detects full card PANs and allows safe short references', () => {
    expect(containsLikelyCardPan('4532 0151 1283 0366')).toBe(true);
    expect(containsLikelyCardPan('4532015112830366')).toBe(true);
    expect(containsLikelyCardPan('4532-0151-1283-0366')).toBe(true);
    expect(containsLikelyCardPan('MP-REF-892341')).toBe(false);
    expect(containsLikelyCardPan('Terminación 0366')).toBe(false);
  });

  it('generates valid confirmation codes, normalizes documents and computes occupancy', () => {
    expect(generateConfirmationCode()).toMatch(/^GHR-[A-HJ-NP-Z2-9]{6}$/);
    expect(normalizeDocumentNumber(' 30.123-456 ab ')).toBe('30123456AB');
    expect(computeOccupancyPercent(26, 130)).toBe(20);
    expect(computeOccupancyPercent(1, 3)).toBe(33.3);
    expect(computeOccupancyPercent(10, 0)).toBe(0);
  });
});
