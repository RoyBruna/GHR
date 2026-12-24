import { TZDate } from '@date-fns/tz';
import type { ReservationStatus, ShiftStatus } from '../enums';
import { AppError, ERROR_CODES } from '../errors';
import { computeOccupancyPercent, getHotelDayUtcBounds } from './reservations';
import { diffDaysDateOnly, shiftDateOnly } from './roster';

export const MAX_OPERATIONAL_EXPORT_DAYS = 90;

export function assertExportDateRange(
  from: string,
  to: string,
  maxDays = MAX_OPERATIONAL_EXPORT_DAYS,
): number {
  const diff = diffDaysDateOnly(from, to);
  if (diff < 0) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La fecha final debe ser igual o posterior a la fecha inicial.',
    );
  }
  const inclusiveDays = diff + 1;
  if (inclusiveDays > maxDays) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      `El rango máximo permitido para reportes y exportaciones es de ${maxDays} días.`,
    );
  }
  return inclusiveDays;
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const start = Math.max(aStart, bStart);
  const end = Math.min(aEnd, bEnd);
  if (end <= start) {
    return 0;
  }
  return (end - start) / 60_000;
}

function formatLocalDate(ms: number, timeZone: string): string {
  const z = new TZDate(ms, timeZone);
  const year = String(z.getFullYear()).padStart(4, '0');
  const month = String(z.getMonth() + 1).padStart(2, '0');
  const day = String(z.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function splitShiftDayNightMinutes(input: {
  startsAt: Date;
  endsAt: Date;
  timeZone: string;
  rangeStartUtc?: Date;
  rangeEndUtc?: Date;
}): { totalMinutes: number; dayMinutes: number; nightMinutes: number } {
  const rawStart = input.startsAt.getTime();
  const rawEnd = input.endsAt.getTime();
  const clampStart = input.rangeStartUtc
    ? Math.max(rawStart, input.rangeStartUtc.getTime())
    : rawStart;
  const clampEnd = input.rangeEndUtc ? Math.min(rawEnd, input.rangeEndUtc.getTime()) : rawEnd;

  if (clampEnd <= clampStart) {
    return { totalMinutes: 0, dayMinutes: 0, nightMinutes: 0 };
  }

  const totalMinutes = Math.round((clampEnd - clampStart) / 60_000);
  const firstLocalDate = formatLocalDate(clampStart, input.timeZone);
  const lastLocalDate = formatLocalDate(clampEnd - 1, input.timeZone);

  let nightMinutesFloat = 0;
  let cursorDate = firstLocalDate;
  const maxIterations = 10;

  for (let i = 0; i < maxIterations; i += 1) {
    const [y, m, d] = cursorDate.split('-').map(Number);
    const yy = y ?? 2026;
    const mm = (m ?? 1) - 1;
    const dd = d ?? 1;

    const midnightStart = new TZDate(yy, mm, dd, 0, 0, 0, input.timeZone).getTime();
    const morningEnd = new TZDate(yy, mm, dd, 6, 0, 0, input.timeZone).getTime();
    const nightStart = new TZDate(yy, mm, dd, 22, 0, 0, input.timeZone).getTime();
    const nextDate = shiftDateOnly(cursorDate, 1);
    const [ny, nm, nd] = nextDate.split('-').map(Number);
    const nextMidnight = new TZDate(
      ny ?? yy,
      (nm ?? 1) - 1,
      nd ?? 1,
      0,
      0,
      0,
      input.timeZone,
    ).getTime();

    nightMinutesFloat += overlapMinutes(clampStart, clampEnd, midnightStart, morningEnd);
    nightMinutesFloat += overlapMinutes(clampStart, clampEnd, nightStart, nextMidnight);

    if (cursorDate >= lastLocalDate) {
      break;
    }
    cursorDate = nextDate;
  }

  const nightMinutes = Math.min(totalMinutes, Math.max(0, Math.round(nightMinutesFloat)));
  const dayMinutes = Math.max(0, totalMinutes - nightMinutes);
  return { totalMinutes, dayMinutes, nightMinutes };
}

function roundHours(minutes: number): number {
  return Math.round((minutes / 60) * 100) / 100;
}

export interface WorkedHoursShiftInput {
  employeeId: string;
  employeeName: string;
  areaId: string;
  areaName: string;
  startsAt: Date;
  endsAt: Date;
  status: ShiftStatus;
}

export interface WorkedHoursAggregateRow {
  employeeId: string;
  employeeName: string;
  areaId: string;
  areaName: string;
  shiftCount: number;
  totalMinutes: number;
  dayMinutes: number;
  nightMinutes: number;
  totalHours: number;
  dayHours: number;
  nightHours: number;
}

export interface WorkedHoursAggregateResult {
  rows: WorkedHoursAggregateRow[];
  totals: {
    totalShifts: number;
    totalMinutes: number;
    dayMinutes: number;
    nightMinutes: number;
    totalHours: number;
    dayHours: number;
    nightHours: number;
  };
}

export function aggregateWorkedHours(input: {
  shifts: WorkedHoursShiftInput[];
  from: string;
  to: string;
  timeZone: string;
}): WorkedHoursAggregateResult {
  assertExportDateRange(input.from, input.to, MAX_OPERATIONAL_EXPORT_DAYS);
  const { dayStartUtc: rangeStartUtc } = getHotelDayUtcBounds(input.from, input.timeZone);
  const { dayEndUtc: rangeEndUtc } = getHotelDayUtcBounds(input.to, input.timeZone);

  const buckets = new Map<
    string,
    {
      employeeId: string;
      employeeName: string;
      areaId: string;
      areaName: string;
      shiftCount: number;
      totalMinutes: number;
      dayMinutes: number;
      nightMinutes: number;
    }
  >();

  for (const shift of input.shifts) {
    if (shift.status === 'ABSENT') {
      continue;
    }
    const split = splitShiftDayNightMinutes({
      startsAt: shift.startsAt,
      endsAt: shift.endsAt,
      timeZone: input.timeZone,
      rangeStartUtc,
      rangeEndUtc,
    });
    if (split.totalMinutes <= 0) {
      continue;
    }

    const key = `${shift.employeeId}:${shift.areaId}`;
    const existing = buckets.get(key) ?? {
      employeeId: shift.employeeId,
      employeeName: shift.employeeName,
      areaId: shift.areaId,
      areaName: shift.areaName,
      shiftCount: 0,
      totalMinutes: 0,
      dayMinutes: 0,
      nightMinutes: 0,
    };

    existing.shiftCount += 1;
    existing.totalMinutes += split.totalMinutes;
    existing.dayMinutes += split.dayMinutes;
    existing.nightMinutes += split.nightMinutes;
    buckets.set(key, existing);
  }

  const rows: WorkedHoursAggregateRow[] = Array.from(buckets.values())
    .sort((a, b) => {
      const nameCmp = a.employeeName.localeCompare(b.employeeName, 'es');
      if (nameCmp !== 0) return nameCmp;
      return a.areaName.localeCompare(b.areaName, 'es');
    })
    .map((b) => ({
      ...b,
      totalHours: roundHours(b.totalMinutes),
      dayHours: roundHours(b.dayMinutes),
      nightHours: roundHours(b.nightMinutes),
    }));

  const totalsMinutes = rows.reduce(
    (acc, r) => ({
      totalShifts: acc.totalShifts + r.shiftCount,
      totalMinutes: acc.totalMinutes + r.totalMinutes,
      dayMinutes: acc.dayMinutes + r.dayMinutes,
      nightMinutes: acc.nightMinutes + r.nightMinutes,
    }),
    { totalShifts: 0, totalMinutes: 0, dayMinutes: 0, nightMinutes: 0 },
  );

  return {
    rows,
    totals: {
      ...totalsMinutes,
      totalHours: roundHours(totalsMinutes.totalMinutes),
      dayHours: roundHours(totalsMinutes.dayMinutes),
      nightHours: roundHours(totalsMinutes.nightMinutes),
    },
  };
}

export interface OccupancyReservationInput {
  roomId: string;
  checkInDate: string;
  checkOutDate: string;
  guestsCount: number;
  status: ReservationStatus;
}

export interface DailyOccupancyEntry {
  date: string;
  occupiedRooms: number;
  totalCatalogRooms: number;
  guestsCount: number;
  maxGuestCapacity: number;
  occupancyPercent: number;
  activeReservations: number;
}

export interface OccupancySeriesResult {
  days: DailyOccupancyEntry[];
  summary: {
    daysCount: number;
    averageOccupancyPercent: number;
    peakOccupancyPercent: number;
    peakDate: string | null;
    totalRoomNights: number;
    totalGuestNights: number;
  };
}

export function computeDailyOccupancySeries(input: {
  from: string;
  to: string;
  maxGuestCapacity: number;
  totalCatalogRooms: number;
  reservations: OccupancyReservationInput[];
}): OccupancySeriesResult {
  const daysCount = assertExportDateRange(input.from, input.to, MAX_OPERATIONAL_EXPORT_DAYS);
  const eligible = input.reservations.filter(
    (r) => r.status !== 'CANCELLED' && r.status !== 'NO_SHOW',
  );

  const days: DailyOccupancyEntry[] = [];
  let sumOccupancyPercent = 0;
  let peakOccupancyPercent = 0;
  let peakDate: string | null = null;
  let totalRoomNights = 0;
  let totalGuestNights = 0;

  for (let i = 0; i < daysCount; i += 1) {
    const date = shiftDateOnly(input.from, i);
    const occupiedRoomIds = new Set<string>();
    let guestsCount = 0;
    let activeReservations = 0;

    for (const res of eligible) {
      if (res.checkInDate <= date && res.checkOutDate > date) {
        occupiedRoomIds.add(res.roomId);
        guestsCount += res.guestsCount;
        activeReservations += 1;
      }
    }

    const occupiedRooms = occupiedRoomIds.size;
    const occupancyPercent = computeOccupancyPercent(guestsCount, input.maxGuestCapacity);
    sumOccupancyPercent += occupancyPercent;
    totalRoomNights += occupiedRooms;
    totalGuestNights += guestsCount;

    if (occupancyPercent > peakOccupancyPercent || (peakDate === null && occupancyPercent === 0)) {
      peakOccupancyPercent = occupancyPercent;
      peakDate = date;
    }

    days.push({
      date,
      occupiedRooms,
      totalCatalogRooms: input.totalCatalogRooms,
      guestsCount,
      maxGuestCapacity: input.maxGuestCapacity,
      occupancyPercent,
      activeReservations,
    });
  }

  const averageOccupancyPercent =
    daysCount > 0 ? Math.round((sumOccupancyPercent / daysCount) * 10) / 10 : 0;

  return {
    days,
    summary: {
      daysCount,
      averageOccupancyPercent,
      peakOccupancyPercent,
      peakDate,
      totalRoomNights,
      totalGuestNights,
    },
  };
}
