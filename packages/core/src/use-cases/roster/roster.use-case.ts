import {
  mapHydratedShiftToDto,
  requestsRepository,
  settingsRepository,
  shiftsRepository,
  usersRepository,
  withAuthContext,
} from '@ghr/db';
import type {
  AuthActor,
  CreateShiftInput,
  DeleteShiftInput,
  DuplicateRosterWeekInput,
  ListShiftsQuery,
  PreviewShiftConflictsInput,
  RosterConflict,
  RosterConflictReport,
  RosterRuleConfig,
  ShiftChangeType,
  ShiftDto,
  ShiftHistoryDto,
  ShiftIntervalInput,
  UpdateShiftInput,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  buildShiftInterval,
  detectRosterConflicts,
  diffDaysDateOnly,
  ERROR_CODES,
  formatShiftLocalTimes,
  shiftDateOnly,
} from '@ghr/shared';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

const MAX_ROSTER_RANGE_DAYS = 93;

function getAssignedAreas(actor: AuthActor): string[] {
  return Array.from(
    new Set([...actor.assignedAreaIds, ...(actor.primaryAreaId ? [actor.primaryAreaId] : [])]),
  );
}

export function resolveRosterVisibility(
  actor: AuthActor,
  allowEmployeeAreaRosterView: boolean,
  filters: { areaId?: string; employeeId?: string },
): { areaId?: string; allowedAreaIds?: string[]; employeeId?: string } {
  if (actor.role === 'OWNER') {
    return { areaId: filters.areaId, employeeId: filters.employeeId };
  }

  if (actor.role === 'MANAGER') {
    assertCan(actor, 'roster:read_area', { areaId: filters.areaId });
    return {
      areaId: filters.areaId,
      allowedAreaIds: actor.managedAreaIds,
      employeeId: filters.employeeId,
    };
  }

  if (allowEmployeeAreaRosterView) {
    const assignedAreas = getAssignedAreas(actor);
    if (filters.areaId && !assignedAreas.includes(filters.areaId)) {
      throw new AppError(
        ERROR_CODES.FORBIDDEN,
        'Solo podés consultar el roster de tus áreas asignadas.',
      );
    }
    return {
      areaId: filters.areaId,
      allowedAreaIds: assignedAreas,
      employeeId: filters.employeeId,
    };
  }

  if (filters.employeeId && filters.employeeId !== actor.userId) {
    throw new AppError(ERROR_CODES.FORBIDDEN, 'Solo podés consultar tus propios turnos.');
  }
  return {
    areaId: filters.areaId,
    employeeId: actor.userId,
  };
}

function getRulesFromSettings(settings: {
  maxWeeklyHours: number;
  minRestHoursBetweenShifts: number;
  maxConsecutiveWorkDays: number;
}): RosterRuleConfig {
  return {
    maxWeeklyHours: settings.maxWeeklyHours,
    minRestHoursBetweenShifts: settings.minRestHoursBetweenShifts,
    maxConsecutiveWorkDays: settings.maxConsecutiveWorkDays,
  };
}

function assertConflictPolicy(report: RosterConflictReport, overrideWarnings: boolean): void {
  if (report.hasBlocking) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'Existen conflictos bloqueantes que impiden asignar el turno.',
      { conflicts: report.conflicts, requiresOverride: false },
    );
  }
  if (report.hasWarnings && !overrideWarnings) {
    throw new AppError(
      ERROR_CODES.BUSINESS_RULE_VIOLATION,
      'El turno genera advertencias laborales. Confirmá la excepción para continuar.',
      { conflicts: report.conflicts, requiresOverride: true },
    );
  }
}

export async function listShiftsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListShiftsQuery,
): Promise<{
  shifts: ShiftDto[];
  timezone: string;
  allowEmployeeAreaRosterView: boolean;
}> {
  if (diffDaysDateOnly(query.from, query.to) > MAX_ROSTER_RANGE_DAYS) {
    throw new AppError(
      ERROR_CODES.VALIDATION_ERROR,
      `El rango máximo permitido es de ${MAX_ROSTER_RANGE_DAYS} días.`,
    );
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const scope = resolveRosterVisibility(session.actor, settings.allowEmployeeAreaRosterView, {
        areaId: query.areaId,
        employeeId: query.employeeId,
      });

      const rangeStartUtc = buildShiftInterval(
        query.from,
        '00:00',
        '01:00',
        settings.timezone,
      ).startsAt;

      const rows = await shiftsRepository.listByRange(tx, {
        from: query.from,
        to: query.to,
        areaId: scope.areaId,
        allowedAreaIds: scope.allowedAreaIds,
        employeeId: scope.employeeId,
        status: query.status,
        includeCarryover: query.includeCarryover,
        rangeStartUtc,
      });

      const dtos = rows.map((row) =>
        mapHydratedShiftToDto(row, settings.timezone, {
          isCarryover: row.shift.workDate < query.from,
        }),
      );

      return {
        shifts: dtos,
        timezone: settings.timezone,
        allowEmployeeAreaRosterView: settings.allowEmployeeAreaRosterView,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getShiftByIdUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  shiftId: string,
): Promise<ShiftDto> {
  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const found = await shiftsRepository.findById(tx, shiftId);
      if (!found) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
      }

      if (session.actor.role === 'MANAGER') {
        assertCan(session.actor, 'roster:read_area', { areaId: found.area.id });
      } else if (session.actor.role === 'EMPLOYEE') {
        const isOwn = found.employee.id === session.actor.userId;
        const canArea =
          settings.allowEmployeeAreaRosterView &&
          getAssignedAreas(session.actor).includes(found.area.id);
        if (!isOwn && !canArea) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés acceso a este turno.');
        }
      }

      return mapHydratedShiftToDto(found, settings.timezone);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function previewShiftConflictsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: PreviewShiftConflictsInput,
): Promise<{
  interval: {
    startsAt: string;
    endsAt: string;
    crossesMidnight: boolean;
    durationMinutes: number;
  };
  report: RosterConflictReport;
}> {
  assertCan(session.actor, 'roster:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const interval = buildShiftInterval(
        input.workDate,
        input.startTime,
        input.endTime,
        settings.timezone,
      );

      const existing = await shiftsRepository.listActiveForEmployeeWindow(
        tx,
        [input.employeeId],
        shiftDateOnly(input.workDate, -14),
        shiftDateOnly(input.workDate, 14),
      );
      const unavailabilityMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
        tx,
        [input.employeeId],
        input.workDate,
        input.workDate,
      );

      const report = detectRosterConflicts(
        {
          id: input.shiftId,
          employeeId: input.employeeId,
          workDate: input.workDate,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
        },
        existing.map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          workDate: s.workDate,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })),
        getRulesFromSettings(settings),
        unavailabilityMap.get(input.employeeId) ?? [],
      );

      return {
        interval: {
          startsAt: interval.startsAt.toISOString(),
          endsAt: interval.endsAt.toISOString(),
          crossesMidnight: interval.crossesMidnight,
          durationMinutes: interval.durationMinutes,
        },
        report,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createShiftUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateShiftInput,
  meta: RequestMeta,
): Promise<{ shift: ShiftDto; warnings: RosterConflict[] }> {
  assertCan(session.actor, 'roster:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const area = await settingsRepository.findWorkAreaById(tx, input.areaId);
      if (!area?.isActive) {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'El área de trabajo no existe o está inactiva.',
        );
      }

      const employee = await usersRepository.findById(tx, input.employeeId);
      if (employee?.user.status !== 'ACTIVE') {
        throw new AppError(
          ERROR_CODES.VALIDATION_ERROR,
          'El empleado seleccionado no existe o no está activo.',
        );
      }

      const interval = buildShiftInterval(
        input.workDate,
        input.startTime,
        input.endTime,
        settings.timezone,
      );

      const existing = await shiftsRepository.listActiveForEmployeeWindow(
        tx,
        [input.employeeId],
        shiftDateOnly(input.workDate, -14),
        shiftDateOnly(input.workDate, 14),
      );
      const unavailabilityMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
        tx,
        [input.employeeId],
        input.workDate,
        input.workDate,
      );

      const report = detectRosterConflicts(
        {
          employeeId: input.employeeId,
          workDate: input.workDate,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
        },
        existing.map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          workDate: s.workDate,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })),
        getRulesFromSettings(settings),
        unavailabilityMap.get(input.employeeId) ?? [],
      );

      assertConflictPolicy(report, input.overrideWarnings);

      const created = await shiftsRepository.create(tx, {
        workDate: input.workDate,
        startsAt: interval.startsAt,
        endsAt: interval.endsAt,
        areaId: input.areaId,
        employeeId: input.employeeId,
        status: input.status,
        notes: input.notes ?? null,
        actorId: session.actor.userId,
        reason: input.overrideWarnings ? (input.overrideReason ?? 'Excepción aprobada') : null,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: report.hasWarnings ? 'SHIFT_CREATED_WITH_OVERRIDE' : 'SHIFT_CREATED',
        entityType: 'shift',
        entityId: created.shift.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          workDate: created.shift.workDate,
          areaId: created.area.id,
          employeeId: created.employee.id,
          startsAt: created.shift.startsAt.toISOString(),
          endsAt: created.shift.endsAt.toISOString(),
          overriddenWarnings: report.conflicts.map((c) => c.code),
          overrideReason: input.overrideReason ?? null,
        },
      });

      return {
        shift: mapHydratedShiftToDto(created, settings.timezone),
        warnings: report.conflicts,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateShiftUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  shiftId: string,
  input: UpdateShiftInput,
  meta: RequestMeta,
): Promise<{ shift: ShiftDto; warnings: RosterConflict[] }> {
  assertCan(session.actor, 'roster:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const before = await shiftsRepository.findById(tx, shiftId);
      if (!before) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
      }

      const currentLocal = formatShiftLocalTimes(
        before.shift.startsAt,
        before.shift.endsAt,
        settings.timezone,
      );

      const nextWorkDate = input.workDate ?? before.shift.workDate;
      const nextStartTime = input.startTime ?? currentLocal.startTime;
      const nextEndTime = input.endTime ?? currentLocal.endTime;
      const nextAreaId = input.areaId ?? before.area.id;
      const nextEmployeeId = input.employeeId ?? before.employee.id;
      const nextStatus = input.status ?? before.shift.status;
      const nextNotes = input.notes !== undefined ? input.notes : before.shift.notes;

      if (nextAreaId !== before.area.id) {
        const area = await settingsRepository.findWorkAreaById(tx, nextAreaId);
        if (!area?.isActive) {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'El área destino no existe o está inactiva.',
          );
        }
      }

      if (nextEmployeeId !== before.employee.id) {
        const employee = await usersRepository.findById(tx, nextEmployeeId);
        if (employee?.user.status !== 'ACTIVE') {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'El empleado destino no existe o no está activo.',
          );
        }
      }

      const interval = buildShiftInterval(
        nextWorkDate,
        nextStartTime,
        nextEndTime,
        settings.timezone,
      );

      const existing = await shiftsRepository.listActiveForEmployeeWindow(
        tx,
        [nextEmployeeId],
        shiftDateOnly(nextWorkDate, -14),
        shiftDateOnly(nextWorkDate, 14),
      );
      const unavailabilityMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
        tx,
        [nextEmployeeId],
        nextWorkDate,
        nextWorkDate,
      );

      const report = detectRosterConflicts(
        {
          id: shiftId,
          employeeId: nextEmployeeId,
          workDate: nextWorkDate,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
        },
        existing.map((s) => ({
          id: s.id,
          employeeId: s.employeeId,
          workDate: s.workDate,
          startsAt: s.startsAt,
          endsAt: s.endsAt,
        })),
        getRulesFromSettings(settings),
        unavailabilityMap.get(nextEmployeeId) ?? [],
      );

      assertConflictPolicy(report, input.overrideWarnings);

      let changeType: ShiftChangeType = 'UPDATED';
      if (nextEmployeeId !== before.employee.id) {
        changeType = 'REASSIGNED';
      } else if (
        nextStatus !== before.shift.status &&
        nextWorkDate === before.shift.workDate &&
        interval.startsAt.getTime() === before.shift.startsAt.getTime() &&
        interval.endsAt.getTime() === before.shift.endsAt.getTime() &&
        nextAreaId === before.area.id
      ) {
        changeType = 'STATUS_CHANGED';
      }

      const updated = await shiftsRepository.update(tx, shiftId, {
        workDate: nextWorkDate,
        startsAt: interval.startsAt,
        endsAt: interval.endsAt,
        areaId: nextAreaId,
        employeeId: nextEmployeeId,
        status: nextStatus,
        notes: nextNotes,
        expectedVersion: input.expectedVersion,
        actorId: session.actor.userId,
        changeType,
        reason: input.changeReason ?? input.overrideReason ?? null,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: changeType === 'REASSIGNED' ? 'SHIFT_REASSIGNED' : 'SHIFT_UPDATED',
        entityType: 'shift',
        entityId: shiftId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          before: {
            workDate: before.shift.workDate,
            employeeId: before.employee.id,
            areaId: before.area.id,
            status: before.shift.status,
          },
          after: {
            workDate: updated.shift.workDate,
            employeeId: updated.employee.id,
            areaId: updated.area.id,
            status: updated.shift.status,
          },
          overriddenWarnings: report.conflicts.map((c) => c.code),
          overrideReason: input.overrideReason ?? null,
        },
      });

      return {
        shift: mapHydratedShiftToDto(updated, settings.timezone),
        warnings: report.conflicts,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function deleteShiftUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  shiftId: string,
  input: DeleteShiftInput,
  meta: RequestMeta,
): Promise<void> {
  assertCan(session.actor, 'roster:manage');

  await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const deleted = await shiftsRepository.softDelete(tx, shiftId, {
        expectedVersion: input.expectedVersion,
        actorId: session.actor.userId,
        reason: input.reason ?? null,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_DELETED',
        entityType: 'shift',
        entityId: shiftId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          workDate: deleted.shift.workDate,
          employeeId: deleted.employee.id,
          areaId: deleted.area.id,
          reason: input.reason ?? null,
        },
      });
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function duplicateRosterWeekUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: DuplicateRosterWeekInput,
  meta: RequestMeta,
): Promise<{ createdCount: number; shifts: ShiftDto[]; warnings: RosterConflict[] }> {
  assertCan(session.actor, 'roster:manage');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const sourceEnd = shiftDateOnly(input.sourceWeekStart, 6);
      const sourceShifts = await shiftsRepository.listByRange(tx, {
        from: input.sourceWeekStart,
        to: sourceEnd,
        areaId: input.areaId,
        includeCarryover: false,
      });

      if (sourceShifts.length === 0) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No hay turnos en la semana origen para duplicar.',
        );
      }

      const dayOffset = diffDaysDateOnly(input.sourceWeekStart, input.targetWeekStart);
      const employeeIds = Array.from(new Set(sourceShifts.map((s) => s.employee.id)));
      const targetEnd = shiftDateOnly(input.targetWeekStart, 6);

      const existingWindow = await shiftsRepository.listActiveForEmployeeWindow(
        tx,
        employeeIds,
        shiftDateOnly(input.targetWeekStart, -14),
        shiftDateOnly(targetEnd, 14),
      );
      const unavailabilityMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
        tx,
        employeeIds,
        input.targetWeekStart,
        targetEnd,
      );

      const rules = getRulesFromSettings(settings);
      const simulatedPool: ShiftIntervalInput[] = existingWindow.map((s) => ({
        id: s.id,
        employeeId: s.employeeId,
        workDate: s.workDate,
        startsAt: s.startsAt,
        endsAt: s.endsAt,
      }));

      const allConflicts: RosterConflict[] = [];
      const prepared: {
        workDate: string;
        startsAt: Date;
        endsAt: Date;
        areaId: string;
        employeeId: string;
        notes: string | null;
      }[] = [];

      for (const src of sourceShifts) {
        const local = formatShiftLocalTimes(
          src.shift.startsAt,
          src.shift.endsAt,
          settings.timezone,
        );
        const targetWorkDate = shiftDateOnly(src.shift.workDate, dayOffset);
        // Re-evaluate wall-clock local times on target date so DST changes stay accurate.
        const interval = buildShiftInterval(
          targetWorkDate,
          local.startTime,
          local.endTime,
          settings.timezone,
        );

        const candidate: ShiftIntervalInput = {
          employeeId: src.employee.id,
          workDate: targetWorkDate,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
        };

        const report = detectRosterConflicts(
          candidate,
          simulatedPool,
          rules,
          unavailabilityMap.get(src.employee.id) ?? [],
        );
        allConflicts.push(...report.conflicts);
        simulatedPool.push(candidate);

        prepared.push({
          workDate: targetWorkDate,
          startsAt: interval.startsAt,
          endsAt: interval.endsAt,
          areaId: src.area.id,
          employeeId: src.employee.id,
          notes: src.shift.notes,
        });
      }

      const combinedReport: RosterConflictReport = {
        hasBlocking: allConflicts.some((c) => c.severity === 'BLOCKING'),
        hasWarnings: allConflicts.some((c) => c.severity === 'WARNING'),
        conflicts: allConflicts,
      };
      assertConflictPolicy(combinedReport, input.overrideWarnings);

      const createdDtos: ShiftDto[] = [];
      for (const item of prepared) {
        const created = await shiftsRepository.create(tx, {
          ...item,
          status: 'SCHEDULED',
          actorId: session.actor.userId,
          reason: `Duplicado desde semana ${input.sourceWeekStart}`,
        });
        createdDtos.push(mapHydratedShiftToDto(created, settings.timezone));
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'ROSTER_WEEK_DUPLICATED',
        entityType: 'roster',
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          sourceWeekStart: input.sourceWeekStart,
          targetWeekStart: input.targetWeekStart,
          areaId: input.areaId ?? null,
          createdCount: createdDtos.length,
          overriddenWarnings: combinedReport.conflicts.map((c) => c.code),
        },
      });

      return {
        createdCount: createdDtos.length,
        shifts: createdDtos,
        warnings: combinedReport.conflicts,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getShiftHistoryUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  shiftId: string,
): Promise<ShiftHistoryDto[]> {
  if (session.actor.role === 'EMPLOYEE') {
    throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés permiso para ver el historial de turnos.');
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const shiftRow = await shiftsRepository.findByIdIncludingDeleted(tx, shiftId);
      if (!shiftRow) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
      }
      if (session.actor.role === 'MANAGER') {
        assertCan(session.actor, 'roster:read_area', { areaId: shiftRow.areaId });
      }
      return shiftsRepository.getHistory(tx, shiftId);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function listRosterEmployeesUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<{ id: string; fullName: string; email: string; primaryAreaId: string | null }[]> {
  if (session.actor.role === 'EMPLOYEE') {
    return [
      {
        id: session.actor.userId,
        fullName: session.fullName,
        email: session.email,
        primaryAreaId: session.actor.primaryAreaId,
      },
    ];
  }

  return withAuthContext(
    deps.db,
    session.actor,
    (tx) => shiftsRepository.listAssignableEmployees(tx),
    { enforceAppRole: deps.enforceAppRole },
  );
}
