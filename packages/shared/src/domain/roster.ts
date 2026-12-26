import { TZDate } from '@date-fns/tz';
import { format } from 'date-fns';
import { AppError, ERROR_CODES } from '../errors';

export const ROSTER_CONFLICT_CODES = [
  'OVERLAP',
  'MIN_REST_VIOLATION',
  'MAX_WEEKLY_HOURS',
  'INSUFFICIENT_DAYS_OFF',
  'UNAVAILABILITY_CONFLICT',
] as const;
export type RosterConflictCode = (typeof ROSTER_CONFLICT_CODES)[number];

export type RosterConflictSeverity = 'BLOCKING' | 'WARNING';

export interface RosterConflict {
  code: RosterConflictCode;
  severity: RosterConflictSeverity;
  message: string;
  relatedShiftId?: string;
  details?: Record<string, number | string>;
}

export interface RosterConflictReport {
  hasBlocking: boolean;
  hasWarnings: boolean;
  conflicts: RosterConflict[];
}

export interface RosterRuleConfig {
  maxWeeklyHours: number;
  minRestHoursBetweenShifts: number;
  maxConsecutiveWorkDays: number;
}

export interface ShiftIntervalInput {
  id?: string;
  employeeId: string;
  workDate: string;
  startsAt: Date;
  endsAt: Date;
}

export interface UnavailableDateRange {
  id: string;
  startDate: string;
  endDate: string;
  reason?: string;
}

export interface ParsedDateOnly {
  year: number;
  month: number;
  day: number;
}

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_ONLY_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseDateOnly(value: string): ParsedDateOnly {
  const match = DATE_ONLY_REGEX.exec(value);
  if (!match) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, `Fecha inválida: ${value}.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, `Fecha inexistente: ${value}.`);
  }
  return { year, month, day };
}

export function formatDateOnly(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function shiftDateOnly(dateStr: string, deltaDays: number): string {
  const { year, month, day } = parseDateOnly(dateStr);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays, 12, 0, 0));
  return formatDateOnly(utc.getUTCFullYear(), utc.getUTCMonth() + 1, utc.getUTCDate());
}

export function diffDaysDateOnly(fromDate: string, toDate: string): number {
  const a = parseDateOnly(fromDate);
  const b = parseDateOnly(toDate);
  const msA = Date.UTC(a.year, a.month - 1, a.day, 12, 0, 0);
  const msB = Date.UTC(b.year, b.month - 1, b.day, 12, 0, 0);
  return Math.round((msB - msA) / 86_400_000);
}

export function getTodayDateOnlyInTimeZone(timeZone: string, now = new Date()): string {
  const zoned = new TZDate(now, timeZone);
  return format(zoned, 'yyyy-MM-dd');
}

export function getIsoWeekRange(anchorDate: string): {
  startDate: string;
  endDate: string;
  days: string[];
} {
  const { year, month, day } = parseDateOnly(anchorDate);
  const probe = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  // ISO week starts on Monday (0 = Mon .. 6 = Sun).
  const isoDayOffset = (probe.getUTCDay() + 6) % 7;
  const startDate = shiftDateOnly(anchorDate, -isoDayOffset);
  const days = Array.from({ length: 7 }, (_, idx) => shiftDateOnly(startDate, idx));
  const endDate = days[6] ?? startDate;
  return { startDate, endDate, days };
}

export function getMonthGridRange(yearMonth: string): {
  monthStart: string;
  monthEnd: string;
  gridStart: string;
  gridEnd: string;
  days: string[];
} {
  const match = /^(\d{4})-(\d{2})$/.exec(yearMonth);
  if (!match) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, `Mes inválido: ${yearMonth}.`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new AppError(ERROR_CODES.VALIDATION_ERROR, `Mes inválido: ${yearMonth}.`);
  }

  const lastDayDate = new Date(Date.UTC(year, month, 0, 12, 0, 0));
  const monthStart = formatDateOnly(year, month, 1);
  const monthEnd = formatDateOnly(year, month, lastDayDate.getUTCDate());

  const firstWeek = getIsoWeekRange(monthStart);
  const lastWeek = getIsoWeekRange(monthEnd);
  const totalDays = diffDaysDateOnly(firstWeek.startDate, lastWeek.endDate) + 1;
  const days = Array.from({ length: totalDays }, (_, idx) =>
    shiftDateOnly(firstWeek.startDate, idx),
  );

  return {
    monthStart,
    monthEnd,
    gridStart: firstWeek.startDate,
    gridEnd: lastWeek.endDate,
    days,
  };
}

export function parseTimeOnly(value: string): { hours: number; minutes: number } {
  const match = TIME_ONLY_REGEX.exec(value);
  if (!match) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      `Horario inválido (${value}). Usá formato HH:mm.`,
    );
  }
  return { hours: Number(match[1]), minutes: Number(match[2]) };
}

// Convention: overnight shifts (e.g. 22:00-06:00) belong to the work_date of their local start time.
export function buildShiftInterval(
  workDate: string,
  startTime: string,
  endTime: string,
  timeZone: string,
): {
  startsAt: Date;
  endsAt: Date;
  crossesMidnight: boolean;
  durationMinutes: number;
} {
  const startDate = parseDateOnly(workDate);
  const start = parseTimeOnly(startTime);
  const end = parseTimeOnly(endTime);

  const startTotalMinutes = start.hours * 60 + start.minutes;
  const endTotalMinutes = end.hours * 60 + end.minutes;
  const crossesMidnight = endTotalMinutes <= startTotalMinutes;

  const endDateStr = crossesMidnight ? shiftDateOnly(workDate, 1) : workDate;
  const endDate = parseDateOnly(endDateStr);

  const zonedStart = new TZDate(
    startDate.year,
    startDate.month - 1,
    startDate.day,
    start.hours,
    start.minutes,
    0,
    0,
    timeZone,
  );
  const zonedEnd = new TZDate(
    endDate.year,
    endDate.month - 1,
    endDate.day,
    end.hours,
    end.minutes,
    0,
    0,
    timeZone,
  );

  const startsAt = new Date(zonedStart.getTime());
  const endsAt = new Date(zonedEnd.getTime());
  const durationMinutes = Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000);

  if (durationMinutes <= 0 || durationMinutes > 24 * 60) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      'La duración del turno debe ser mayor a 0 minutos y no superar las 24 horas.',
    );
  }

  return {
    startsAt,
    endsAt,
    crossesMidnight,
    durationMinutes,
  };
}

export function formatShiftLocalTimes(
  startsAtInput: Date | string,
  endsAtInput: Date | string,
  timeZone: string,
): {
  workDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  crossesMidnight: boolean;
  durationMinutes: number;
  durationHours: number;
} {
  const startsAt = startsAtInput instanceof Date ? startsAtInput : new Date(startsAtInput);
  const endsAt = endsAtInput instanceof Date ? endsAtInput : new Date(endsAtInput);

  const zonedStart = new TZDate(startsAt, timeZone);
  const zonedEnd = new TZDate(endsAt, timeZone);
  const workDate = format(zonedStart, 'yyyy-MM-dd');
  const endDate = format(zonedEnd, 'yyyy-MM-dd');
  const durationMinutes = Math.round((endsAt.getTime() - startsAt.getTime()) / 60_000);

  return {
    workDate,
    endDate,
    startTime: format(zonedStart, 'HH:mm'),
    endTime: format(zonedEnd, 'HH:mm'),
    crossesMidnight: endDate !== workDate,
    durationMinutes,
    durationHours: Math.round((durationMinutes / 60) * 100) / 100,
  };
}

export function isShiftActiveAt(
  shift: { startsAt: Date | string; endsAt: Date | string },
  at = new Date(),
): boolean {
  const startMs =
    shift.startsAt instanceof Date ? shift.startsAt.getTime() : new Date(shift.startsAt).getTime();
  const endMs =
    shift.endsAt instanceof Date ? shift.endsAt.getTime() : new Date(shift.endsAt).getTime();
  const atMs = at.getTime();
  return startMs <= atMs && atMs < endMs;
}

export function detectRosterConflicts(
  candidate: ShiftIntervalInput,
  existingShifts: ShiftIntervalInput[],
  rules: RosterRuleConfig,
  unavailableRanges: UnavailableDateRange[] = [],
): RosterConflictReport {
  const conflicts: RosterConflict[] = [];
  const peerShifts = existingShifts.filter(
    (s) => s.employeeId === candidate.employeeId && (!candidate.id || s.id !== candidate.id),
  );

  const minRestMs = rules.minRestHoursBetweenShifts * 60 * 60 * 1000;
  const candidateStartMs = candidate.startsAt.getTime();
  const candidateEndMs = candidate.endsAt.getTime();

  for (const existing of peerShifts) {
    const existingStartMs = existing.startsAt.getTime();
    const existingEndMs = existing.endsAt.getTime();

    if (candidateStartMs < existingEndMs && existingStartMs < candidateEndMs) {
      conflicts.push({
        code: 'OVERLAP',
        severity: 'BLOCKING',
        message: 'El empleado ya tiene un turno solapado en ese horario.',
        relatedShiftId: existing.id,
        details: { existingWorkDate: existing.workDate },
      });
      continue;
    }

    const gapBeforeMs = candidateStartMs - existingEndMs;
    const gapAfterMs = existingStartMs - candidateEndMs;
    const smallestGapMs =
      gapBeforeMs >= 0 && gapBeforeMs < minRestMs
        ? gapBeforeMs
        : gapAfterMs >= 0 && gapAfterMs < minRestMs
          ? gapAfterMs
          : null;

    if (smallestGapMs !== null) {
      const restHours = Math.round((smallestGapMs / 3_600_000) * 10) / 10;
      conflicts.push({
        code: 'MIN_REST_VIOLATION',
        severity: 'WARNING',
        message: `Descanso insuficiente entre turnos (${restHours} h; mínimo configurado: ${rules.minRestHoursBetweenShifts} h).`,
        relatedShiftId: existing.id,
        details: {
          actualRestHours: restHours,
          minRestHours: rules.minRestHoursBetweenShifts,
        },
      });
    }
  }

  const week = getIsoWeekRange(candidate.workDate);
  let weekMinutes = Math.round((candidateEndMs - candidateStartMs) / 60_000);
  for (const existing of peerShifts) {
    if (existing.workDate >= week.startDate && existing.workDate <= week.endDate) {
      weekMinutes += Math.round((existing.endsAt.getTime() - existing.startsAt.getTime()) / 60_000);
    }
  }
  const totalWeekHours = Math.round((weekMinutes / 60) * 100) / 100;
  if (totalWeekHours > rules.maxWeeklyHours) {
    conflicts.push({
      code: 'MAX_WEEKLY_HOURS',
      severity: 'WARNING',
      message: `Exceso de carga horaria semanal (${totalWeekHours} h; máximo configurado: ${rules.maxWeeklyHours} h).`,
      details: {
        totalWeekHours,
        maxWeeklyHours: rules.maxWeeklyHours,
      },
    });
  }

  const workedDates = new Set<string>([candidate.workDate]);
  for (const existing of peerShifts) {
    workedDates.add(existing.workDate);
  }

  let streak = 1;
  let cursor = shiftDateOnly(candidate.workDate, -1);
  while (workedDates.has(cursor)) {
    streak += 1;
    cursor = shiftDateOnly(cursor, -1);
  }
  cursor = shiftDateOnly(candidate.workDate, 1);
  while (workedDates.has(cursor)) {
    streak += 1;
    cursor = shiftDateOnly(cursor, 1);
  }

  if (streak > rules.maxConsecutiveWorkDays) {
    conflicts.push({
      code: 'INSUFFICIENT_DAYS_OFF',
      severity: 'WARNING',
      message: `El empleado acumularía ${streak} días consecutivos trabajados (máximo configurado: ${rules.maxConsecutiveWorkDays}).`,
      details: {
        consecutiveDays: streak,
        maxConsecutiveWorkDays: rules.maxConsecutiveWorkDays,
      },
    });
  }

  for (const range of unavailableRanges) {
    if (candidate.workDate >= range.startDate && candidate.workDate <= range.endDate) {
      conflicts.push({
        code: 'UNAVAILABILITY_CONFLICT',
        severity: 'WARNING',
        message: 'La fecha coincide con una licencia o no disponibilidad aprobada.',
        details: {
          rangeStart: range.startDate,
          rangeEnd: range.endDate,
        },
      });
    }
  }

  return {
    hasBlocking: conflicts.some((c) => c.severity === 'BLOCKING'),
    hasWarnings: conflicts.some((c) => c.severity === 'WARNING'),
    conflicts,
  };
}

// Mitigates CSV/spreadsheet formula injection (OWASP) before applying RFC 4180 quoting.
export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return '';
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}
