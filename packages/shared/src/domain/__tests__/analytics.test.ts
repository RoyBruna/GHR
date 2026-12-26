import { describe, expect, it } from 'vitest';
import { ERROR_CODES } from '../../errors';
import {
  aggregateWorkedHours,
  assertExportDateRange,
  computeDailyOccupancySeries,
  splitShiftDayNightMinutes,
} from '../analytics';

const TZ = 'America/Argentina/Buenos_Aires';

describe('analytics domain calculations', () => {
  it('validates operational export date ranges up to 90 days', () => {
    expect(assertExportDateRange('2026-12-01', '2026-12-31')).toBe(31);
    expect(assertExportDateRange('2026-12-01', '2026-12-01')).toBe(1);
    expect(() => assertExportDateRange('2026-12-10', '2026-12-01')).toThrow(
      expect.objectContaining({ code: ERROR_CODES.VALIDATION_ERROR }),
    );
    expect(() => assertExportDateRange('2026-01-01', '2026-05-01')).toThrow(
      expect.objectContaining({ code: ERROR_CODES.VALIDATION_ERROR }),
    );
  });

  it('splits overnight and mixed shifts accurately into day and night minutes', () => {
    const overnight = splitShiftDayNightMinutes({
      startsAt: new Date('2026-12-24T01:00:00.000Z'), // 22:00 ART on 2026-12-23
      endsAt: new Date('2026-12-24T09:00:00.000Z'), // 06:00 ART on 2026-12-24
      timeZone: TZ,
    });
    expect(overnight).toEqual({ totalMinutes: 480, dayMinutes: 0, nightMinutes: 480 });

    const mixed = splitShiftDayNightMinutes({
      startsAt: new Date('2026-12-23T21:00:00.000Z'), // 18:00 ART
      endsAt: new Date('2026-12-24T05:00:00.000Z'), // 02:00 ART
      timeZone: TZ,
    });
    expect(mixed).toEqual({ totalMinutes: 480, dayMinutes: 240, nightMinutes: 240 });
  });

  it('clamps overnight shifts cleanly across calendar month boundaries and excludes ABSENT', () => {
    const shifts = [
      {
        employeeId: 'e1',
        employeeName: 'Sofía Morales',
        areaId: 'a1',
        areaName: 'Recepción',
        startsAt: new Date('2027-01-01T01:00:00.000Z'), // 22:00 ART on 2026-12-31
        endsAt: new Date('2027-01-01T09:00:00.000Z'), // 06:00 ART on 2027-01-01
        status: 'CONFIRMED' as const,
      },
      {
        employeeId: 'e1',
        employeeName: 'Sofía Morales',
        areaId: 'a1',
        areaName: 'Recepción',
        startsAt: new Date('2026-12-30T11:00:00.000Z'), // 08:00 ART
        endsAt: new Date('2026-12-30T19:00:00.000Z'), // 16:00 ART
        status: 'SCHEDULED' as const,
      },
      {
        employeeId: 'e1',
        employeeName: 'Sofía Morales',
        areaId: 'a1',
        areaName: 'Recepción',
        startsAt: new Date('2026-12-29T11:00:00.000Z'),
        endsAt: new Date('2026-12-29T19:00:00.000Z'),
        status: 'ABSENT' as const,
      },
    ];

    const dec = aggregateWorkedHours({
      shifts,
      from: '2026-12-01',
      to: '2026-12-31',
      timeZone: TZ,
    });
    expect(dec.totals.totalHours).toBe(10);
    expect(dec.totals.dayHours).toBe(8);
    expect(dec.totals.nightHours).toBe(2);
    expect(dec.totals.totalShifts).toBe(2);

    const jan = aggregateWorkedHours({
      shifts,
      from: '2027-01-01',
      to: '2027-01-31',
      timeZone: TZ,
    });
    expect(jan.totals.totalHours).toBe(6);
    expect(jan.totals.dayHours).toBe(0);
    expect(jan.totals.nightHours).toBe(6);
    expect(jan.totals.totalShifts).toBe(1);
  });

  it('computes daily occupancy series excluding CANCELLED and NO_SHOW', () => {
    const result = computeDailyOccupancySeries({
      from: '2026-12-20',
      to: '2026-12-22',
      maxGuestCapacity: 10,
      totalCatalogRooms: 5,
      reservations: [
        {
          roomId: 'r1',
          checkInDate: '2026-12-20',
          checkOutDate: '2026-12-22',
          guestsCount: 2,
          status: 'CHECKED_IN',
        },
        {
          roomId: 'r2',
          checkInDate: '2026-12-21',
          checkOutDate: '2026-12-23',
          guestsCount: 3,
          status: 'RESERVED',
        },
        {
          roomId: 'r3',
          checkInDate: '2026-12-20',
          checkOutDate: '2026-12-22',
          guestsCount: 4,
          status: 'CANCELLED',
        },
      ],
    });

    expect(result.days).toHaveLength(3);
    expect(result.days[0]).toMatchObject({
      date: '2026-12-20',
      occupiedRooms: 1,
      guestsCount: 2,
      occupancyPercent: 20,
    });
    expect(result.days[1]).toMatchObject({
      date: '2026-12-21',
      occupiedRooms: 2,
      guestsCount: 5,
      occupancyPercent: 50,
    });
    expect(result.days[2]).toMatchObject({
      date: '2026-12-22',
      occupiedRooms: 1,
      guestsCount: 3,
      occupancyPercent: 30,
    });
    expect(result.summary.peakDate).toBe('2026-12-21');
    expect(result.summary.peakOccupancyPercent).toBe(50);
    expect(result.summary.averageOccupancyPercent).toBe(33.3);
    expect(result.summary.totalRoomNights).toBe(4);
    expect(result.summary.totalGuestNights).toBe(10);
  });
});
