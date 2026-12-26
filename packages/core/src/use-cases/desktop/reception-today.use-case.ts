import {
  reportsRepository,
  reservationsRepository,
  roomsRepository,
  settingsRepository,
  shiftsRepository,
  withAuthContext,
} from '@ghr/db';
import type { ReceptionTodayDto, ReceptionTodayShiftDto } from '@ghr/shared';
import {
  assertCan,
  computeOccupancyPercent,
  formatShiftLocalTimes,
  getHotelDayUtcBounds,
  getTodayDateOnlyInTimeZone,
  isShiftActiveAt,
} from '@ghr/shared';
import type { AuthenticatedSession, CoreDeps } from '../../types';

export async function getReceptionTodayUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<ReceptionTodayDto> {
  assertCan(session.actor, 'desktop:use');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const hotelName = settings?.name ?? 'GHR';
      const currencyCode = settings?.currencyCode.trim().toUpperCase() ?? 'ARS';
      const maxGuestCapacity = settings?.maxGuestCapacity ?? 0;
      const allowEmployeeAreaView = settings?.allowEmployeeAreaRosterView ?? false;

      const now = new Date();
      const todayDate = getTodayDateOnlyInTimeZone(timezone, now);
      const { dayStartUtc } = getHotelDayUtcBounds(todayDate, timezone);

      const shiftScope =
        session.actor.role === 'OWNER'
          ? {}
          : session.actor.role === 'MANAGER'
            ? { allowedAreaIds: session.actor.managedAreaIds }
            : allowEmployeeAreaView
              ? {
                  allowedAreaIds: Array.from(
                    new Set([
                      ...session.actor.assignedAreaIds,
                      ...(session.actor.primaryAreaId ? [session.actor.primaryAreaId] : []),
                    ]),
                  ),
                }
              : { employeeId: session.actor.userId };

      const reportScope =
        session.actor.role === 'OWNER'
          ? {}
          : session.actor.role === 'MANAGER'
            ? { allowedAreaIds: session.actor.managedAreaIds }
            : { employeeId: session.actor.userId };

      const [shiftRows, roomsList, roomCounts, occSummary, schedule, followUpsPage] =
        await Promise.all([
          shiftsRepository.listByRange(tx, {
            from: todayDate,
            to: todayDate,
            includeCarryover: true,
            rangeStartUtc: dayStartUtc,
            ...shiftScope,
          }),
          roomsRepository.list(tx),
          roomsRepository.countByStatus(tx),
          reservationsRepository.getOccupancyAndTodaySummary(tx, todayDate),
          reservationsRepository.listScheduleForWindow(tx, todayDate, todayDate),
          reportsRepository.listReports(
            tx,
            {
              page: 1,
              pageSize: 10,
              unresolvedOnly: true,
              ...reportScope,
            },
            timezone,
          ),
        ]);

      const mappedShifts: (ReceptionTodayShiftDto & { startsAtMs: number })[] = shiftRows.map(
        (row) => {
          const local = formatShiftLocalTimes(row.shift.startsAt, row.shift.endsAt, timezone);
          const isCarryover = row.shift.workDate < todayDate;
          const activeNow = isShiftActiveAt(
            { startsAt: row.shift.startsAt, endsAt: row.shift.endsAt },
            now,
          );
          return {
            id: row.shift.id,
            workDate: row.shift.workDate,
            localStartTime: local.startTime,
            localEndTime: local.endTime,
            crossesMidnight: local.crossesMidnight,
            isCarryover,
            isActiveNow: activeNow,
            areaId: row.area.id,
            areaName: row.area.name,
            areaColorHex: row.area.colorHex.trim(),
            employeeId: row.employee.id,
            employeeName: row.employee.fullName,
            status: row.shift.status,
            startsAtMs: row.shift.startsAt.getTime(),
          };
        },
      );

      const stripMeta = ({
        startsAtMs: _startsAtMs,
        ...rest
      }: ReceptionTodayShiftDto & { startsAtMs: number }): ReceptionTodayShiftDto => rest;

      const staffOnDutyNow = mappedShifts.filter((s) => s.isActiveNow).map(stripMeta);
      const todayShifts = mappedShifts.map(stripMeta);

      const nowMs = now.getTime();
      const upcoming = mappedShifts
        .filter((s) => s.startsAtMs > nowMs && s.status !== 'ABSENT')
        .sort((a, b) => a.startsAtMs - b.startsAtMs)[0];

      return {
        date: todayDate,
        timezone,
        hotelName,
        currencyCode,
        generatedAt: now.toISOString(),
        staffOnDutyNow,
        todayShifts,
        nextHandoverShift: upcoming ? stripMeta(upcoming) : null,
        occupancy: {
          presentGuests: occSummary.presentGuests,
          maxGuestCapacity,
          occupancyPercent: computeOccupancyPercent(occSummary.presentGuests, maxGuestCapacity),
          roomsOccupied: roomCounts.OCCUPIED,
          roomsAvailable: roomCounts.AVAILABLE,
          roomsMaintenance: roomCounts.MAINTENANCE,
          roomsReserved: roomCounts.RESERVED,
          totalCatalogRooms: roomCounts.total,
          arrivalsPending: occSummary.arrivalsPending,
          departuresPending: occSummary.departuresPending,
          checkInsCompleted: occSummary.checkInsCompleted,
          checkOutsCompleted: occSummary.checkOutsCompleted,
        },
        todayMovements: schedule.todayMovements,
        openFollowUps: followUpsPage.items.map((r) => ({
          id: r.id,
          workDate: r.workDate,
          areaName: r.areaName,
          employeeName: r.employeeName,
          summary: r.summary,
          submittedAt: r.submittedAt,
        })),
        rooms: roomsList,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
