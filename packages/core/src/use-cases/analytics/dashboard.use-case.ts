import {
  notificationsRepository,
  reportsRepository,
  requestsRepository,
  reservationsRepository,
  roomsRepository,
  settingsRepository,
  shiftsRepository,
  usersRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  DashboardConflictAlertItem,
  EmployeeDashboardDto,
  OwnerDashboardDto,
} from '@ghr/shared';
import {
  AppError,
  can,
  computeOccupancyPercent,
  detectRosterConflicts,
  ERROR_CODES,
  formatShiftLocalTimes,
  getHotelDayUtcBounds,
  getIsoWeekRange,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import type { AuthenticatedSession, CoreDeps } from '../../types';

export async function getOwnerDashboardUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<OwnerDashboardDto> {
  if (session.actor.role !== 'OWNER' && session.actor.role !== 'MANAGER') {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'Este tablero ejecutivo está reservado para administración y jefes de turno.',
    );
  }

  const isOwner = session.actor.role === 'OWNER';
  const includeRevenue = can(session.actor, 'finance:read');
  const allowedAreaIds = isOwner ? undefined : session.actor.managedAreaIds;

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const currencyCode = settings?.currencyCode.trim().toUpperCase() ?? 'ARS';
      const maxGuestCapacity = settings?.maxGuestCapacity ?? 0;
      const todayDate = getTodayDateOnlyInTimeZone(timezone);
      const { dayStartUtc, dayEndUtc } = getHotelDayUtcBounds(todayDate, timezone);
      const week = getIsoWeekRange(todayDate);

      const [
        roomCounts,
        occSummary,
        revenue,
        areas,
        activeStaffCount,
        pendingReqs,
        openFollowUpCount,
        followUpReports,
        weekShifts,
        unreadCount,
      ] = await Promise.all([
        roomsRepository.countByStatus(tx),
        reservationsRepository.getOccupancyAndTodaySummary(tx, todayDate),
        includeRevenue
          ? reservationsRepository.getTodayRevenueByMethod(tx, dayStartUtc, dayEndUtc)
          : Promise.resolve(null),
        settingsRepository.listWorkAreas(tx, false),
        isOwner ? usersRepository.countAllUsers(tx) : Promise.resolve(null),
        requestsRepository.list(
          tx,
          {
            page: 1,
            pageSize: 5,
            status: 'PENDING',
            allowedAreaIds,
          },
          timezone,
        ),
        reportsRepository.countOpenFollowUps(tx, allowedAreaIds),
        reportsRepository.listReports(
          tx,
          {
            page: 1,
            pageSize: 5,
            unresolvedOnly: true,
            allowedAreaIds,
          },
          timezone,
        ),
        shiftsRepository.listByRange(tx, {
          from: shiftDateOnly(week.startDate, -2),
          to: shiftDateOnly(week.endDate, 2),
          allowedAreaIds,
          includeCarryover: false,
        }),
        notificationsRepository.countUnread(tx, session.actor.userId),
      ]);

      const employeeIds = Array.from(new Set(weekShifts.map((s) => s.employee.id)));
      const unavailabilityMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
        tx,
        employeeIds,
        week.startDate,
        week.endDate,
      );

      const policy = {
        maxWeeklyHours: settings?.maxWeeklyHours ?? 48,
        minRestHoursBetweenShifts: settings?.minRestHoursBetweenShifts ?? 12,
        maxConsecutiveWorkDays: settings?.maxConsecutiveWorkDays ?? 6,
      };

      const existingComparable = weekShifts.map((row) => ({
        id: row.shift.id,
        employeeId: row.employee.id,
        workDate: row.shift.workDate,
        startsAt: row.shift.startsAt,
        endsAt: row.shift.endsAt,
      }));

      const weekFocusShifts = weekShifts.filter(
        (s) => s.shift.workDate >= week.startDate && s.shift.workDate <= week.endDate,
      );

      const allConflictAlerts: DashboardConflictAlertItem[] = [];
      for (const row of weekFocusShifts) {
        const report = detectRosterConflicts(
          {
            id: row.shift.id,
            employeeId: row.employee.id,
            workDate: row.shift.workDate,
            startsAt: row.shift.startsAt,
            endsAt: row.shift.endsAt,
          },
          existingComparable,
          policy,
          unavailabilityMap.get(row.employee.id) ?? [],
        );
        for (const conflict of report.conflicts) {
          allConflictAlerts.push({
            shiftId: row.shift.id,
            workDate: row.shift.workDate,
            employeeName: row.employee.fullName,
            areaName: row.area.name,
            conflict,
          });
        }
      }

      return {
        kind: 'OWNER',
        date: todayDate,
        timezone,
        currencyCode,
        role: session.actor.role === 'OWNER' ? 'OWNER' : 'MANAGER',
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
          todayRevenueTotalCents: revenue ? revenue.totalCents : null,
        },
        operations: {
          pendingRequestsCount: pendingReqs.pagination.totalItems,
          openFollowUpReportsCount: openFollowUpCount,
          rosterConflictsCount: allConflictAlerts.length,
          activeAreasCount: areas.length,
          activeStaffCount,
          unreadNotificationsCount: unreadCount,
        },
        pendingRequests: pendingReqs.items.map((r) => ({
          id: r.id,
          type: r.type,
          requesterName: r.requesterName,
          areaName: r.areaName,
          status: r.status,
          createdAt: r.createdAt,
        })),
        openFollowUpReports: followUpReports.items.map((r) => ({
          id: r.id,
          employeeName: r.employeeName,
          areaName: r.areaName,
          workDate: r.workDate,
          summary: r.summary,
          submittedAt: r.submittedAt,
        })),
        rosterConflictAlerts: allConflictAlerts.slice(0, 5),
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getEmployeeDashboardUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<EmployeeDashboardDto> {
  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const todayDate = getTodayDateOnlyInTimeZone(timezone);
      const now = new Date();
      const recentFrom = shiftDateOnly(todayDate, -7);
      const upcomingTo = shiftDateOnly(todayDate, 30);

      const [nextShiftRow, pendingReqs, recentShifts, upcomingDates, unreadCount] =
        await Promise.all([
          shiftsRepository.findNextOrActiveShiftForEmployee(tx, session.actor.userId, now),
          requestsRepository.list(
            tx,
            {
              page: 1,
              pageSize: 5,
              status: 'PENDING',
              requesterId: session.actor.userId,
              selfUserId: session.actor.userId,
            },
            timezone,
          ),
          shiftsRepository.listByRange(tx, {
            from: recentFrom,
            to: todayDate,
            employeeId: session.actor.userId,
            includeCarryover: false,
          }),
          requestsRepository.listUpcomingImportantDatesForEmployee(
            tx,
            session.actor.userId,
            todayDate,
            upcomingTo,
            10,
          ),
          notificationsRepository.countUnread(tx, session.actor.userId),
        ]);

      const reportedIds =
        recentShifts.length > 0
          ? await reportsRepository.listReportedShiftIds(
              tx,
              recentShifts.map((s) => s.shift.id),
            )
          : new Set<string>();

      const pendingReports = recentShifts
        .filter((s) => !reportedIds.has(s.shift.id) && s.shift.status !== 'ABSENT')
        .map((row) => {
          const local = formatShiftLocalTimes(row.shift.startsAt, row.shift.endsAt, timezone);
          return {
            shiftId: row.shift.id,
            workDate: row.shift.workDate,
            localStartTime: local.startTime,
            localEndTime: local.endTime,
            areaName: row.area.name,
          };
        })
        .sort((a, b) => (a.workDate < b.workDate ? 1 : a.workDate > b.workDate ? -1 : 0));

      let nextShift: EmployeeDashboardDto['nextShift'] = null;
      if (nextShiftRow) {
        const local = formatShiftLocalTimes(
          nextShiftRow.shift.startsAt,
          nextShiftRow.shift.endsAt,
          timezone,
        );
        const startMs = nextShiftRow.shift.startsAt.getTime();
        const endMs = nextShiftRow.shift.endsAt.getTime();
        const nowMs = now.getTime();
        nextShift = {
          id: nextShiftRow.shift.id,
          workDate: nextShiftRow.shift.workDate,
          localStartTime: local.startTime,
          localEndTime: local.endTime,
          crossesMidnight: local.crossesMidnight,
          areaName: nextShiftRow.area.name,
          status: nextShiftRow.shift.status,
          startsAt: nextShiftRow.shift.startsAt.toISOString(),
          endsAt: nextShiftRow.shift.endsAt.toISOString(),
          isActiveNow: startMs <= nowMs && nowMs < endMs,
          startsInMinutes: Math.max(0, Math.round((startMs - nowMs) / 60_000)),
        };
      }

      return {
        kind: 'EMPLOYEE',
        date: todayDate,
        timezone,
        nextShift,
        pendingRequestsCount: pendingReqs.pagination.totalItems,
        pendingRequests: pendingReqs.items.map((r) => ({
          id: r.id,
          type: r.type,
          status: r.status,
          startDate: r.startDate,
          createdAt: r.createdAt,
        })),
        pendingReportsCount: pendingReports.length,
        pendingReports: pendingReports.slice(0, 5),
        upcomingDates,
        unreadNotificationsCount: unreadCount,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
