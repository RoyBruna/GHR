import { describe, expect, it } from 'vitest';
import {
  buildShiftInterval,
  detectRosterConflicts,
  escapeCsvCell,
  formatShiftLocalTimes,
  getIsoWeekRange,
  getMonthGridRange,
  isShiftActiveAt,
  type RosterRuleConfig,
  type ShiftIntervalInput,
} from '../../index';

const TZ_BA = 'America/Argentina/Buenos_Aires';
const DEFAULT_RULES: RosterRuleConfig = {
  maxWeeklyHours: 48,
  minRestHoursBetweenShifts: 12,
  maxConsecutiveWorkDays: 6,
};

describe('Roster timezone, overnight shifts & calendar helpers', () => {
  it('converts overnight 22:00-06:00 shifts to exact UTC and formats back cleanly', () => {
    const interval = buildShiftInterval('2026-06-15', '22:00', '06:00', TZ_BA);
    expect(interval.crossesMidnight).toBe(true);
    expect(interval.durationMinutes).toBe(480);
    // Argentina is UTC-3: 2026-06-15 22:00 ART == 2026-06-16 01:00 UTC.
    expect(interval.startsAt.toISOString()).toBe('2026-06-16T01:00:00.000Z');
    expect(interval.endsAt.toISOString()).toBe('2026-06-16T09:00:00.000Z');

    const local = formatShiftLocalTimes(interval.startsAt, interval.endsAt, TZ_BA);
    expect(local.workDate).toBe('2026-06-15');
    expect(local.endDate).toBe('2026-06-16');
    expect(local.startTime).toBe('22:00');
    expect(local.endTime).toBe('06:00');
    expect(local.crossesMidnight).toBe(true);

    expect(isShiftActiveAt(interval, new Date('2026-06-16T05:30:00.000Z'))).toBe(true);
    expect(isShiftActiveAt(interval, new Date('2026-06-16T09:00:00.000Z'))).toBe(false);
  });

  it('preserves local wall-clock times across DST spring-forward transitions', () => {
    // 2026-03-08 is US DST spring forward (02:00 -> 03:00), so 22:00-06:00 overnight has 7 actual hours.
    const dstInterval = buildShiftInterval('2026-03-07', '22:00', '06:00', 'America/New_York');
    expect(dstInterval.crossesMidnight).toBe(true);
    expect(dstInterval.durationMinutes).toBe(420);

    const formatted = formatShiftLocalTimes(
      dstInterval.startsAt,
      dstInterval.endsAt,
      'America/New_York',
    );
    expect(formatted.startTime).toBe('22:00');
    expect(formatted.endTime).toBe('06:00');
  });

  it('computes Monday-to-Sunday ISO week and full month calendar grids', () => {
    const week = getIsoWeekRange('2026-06-17'); // Wednesday
    expect(week.startDate).toBe('2026-06-15');
    expect(week.endDate).toBe('2026-06-21');
    expect(week.days).toHaveLength(7);

    const month = getMonthGridRange('2026-06');
    expect(month.monthStart).toBe('2026-06-01');
    expect(month.monthEnd).toBe('2026-06-30');
    expect(month.days.length % 7).toBe(0);
    expect(month.gridStart <= month.monthStart).toBe(true);
    expect(month.gridEnd >= month.monthEnd).toBe(true);
  });
});

describe('Roster conflict detection engine', () => {
  const empId = '01950000-0000-7000-8000-000000000100';

  const makeShift = (
    id: string,
    workDate: string,
    startTime: string,
    endTime: string,
  ): ShiftIntervalInput => {
    const interval = buildShiftInterval(workDate, startTime, endTime, TZ_BA);
    return {
      id,
      employeeId: empId,
      workDate,
      startsAt: interval.startsAt,
      endsAt: interval.endsAt,
    };
  };

  it('detects BLOCKING overlap when an overnight shift collides with next morning', () => {
    const overnight = makeShift('s1', '2026-06-15', '22:00', '06:00');
    const nextMorning = makeShift('s2', '2026-06-16', '05:00', '13:00');

    const report = detectRosterConflicts(nextMorning, [overnight], DEFAULT_RULES);
    expect(report.hasBlocking).toBe(true);
    expect(report.conflicts.some((c) => c.code === 'OVERLAP')).toBe(true);
  });

  it('detects WARNING when rest between shifts is shorter than configured minimum', () => {
    const overnight = makeShift('s1', '2026-06-15', '22:00', '06:00');
    const afternoon = makeShift('s2', '2026-06-16', '14:00', '22:00'); // 8h rest < 12h

    const report = detectRosterConflicts(afternoon, [overnight], DEFAULT_RULES);
    expect(report.hasBlocking).toBe(false);
    expect(report.hasWarnings).toBe(true);
    expect(report.conflicts.some((c) => c.code === 'MIN_REST_VIOLATION')).toBe(true);
  });

  it('detects MAX_WEEKLY_HOURS and INSUFFICIENT_DAYS_OFF on 7 consecutive 8h shifts', () => {
    const sixDays = [
      makeShift('d1', '2026-06-15', '07:00', '15:00'),
      makeShift('d2', '2026-06-16', '07:00', '15:00'),
      makeShift('d3', '2026-06-17', '07:00', '15:00'),
      makeShift('d4', '2026-06-18', '07:00', '15:00'),
      makeShift('d5', '2026-06-19', '07:00', '15:00'),
      makeShift('d6', '2026-06-20', '07:00', '15:00'),
    ];
    const seventhDay = makeShift('d7', '2026-06-21', '07:00', '15:00');

    const report = detectRosterConflicts(seventhDay, sixDays, DEFAULT_RULES);
    expect(report.hasBlocking).toBe(false);
    expect(report.conflicts.map((c) => c.code)).toContain('MAX_WEEKLY_HOURS');
    expect(report.conflicts.map((c) => c.code)).toContain('INSUFFICIENT_DAYS_OFF');
  });

  it('excludes self when editing an existing shift and flags approved unavailability ranges', () => {
    const existing = makeShift('s1', '2026-06-15', '07:00', '15:00');
    const edited = makeShift('s1', '2026-06-15', '08:00', '16:00');

    const clean = detectRosterConflicts(edited, [existing], DEFAULT_RULES);
    expect(clean.conflicts).toHaveLength(0);

    const unavailable = detectRosterConflicts(edited, [existing], DEFAULT_RULES, [
      { id: 'u1', startDate: '2026-06-14', endDate: '2026-06-16' },
    ]);
    expect(unavailable.conflicts.map((c) => c.code)).toContain('UNAVAILABILITY_CONFLICT');
  });
});

describe('CSV export formula injection protection', () => {
  it('prefixes spreadsheet formula triggers and quotes special characters', () => {
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(escapeCsvCell('-2+3')).toBe("'-2+3");
    expect(escapeCsvCell('@evil')).toBe("'@evil");
    expect(escapeCsvCell('Turno, "noche"')).toBe('"Turno, ""noche"""');
    expect(escapeCsvCell('Recepción')).toBe('Recepción');
  });
});
