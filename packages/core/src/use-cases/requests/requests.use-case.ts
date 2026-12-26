import {
  idempotencyRepository,
  notificationsRepository,
  requestsRepository,
  settingsRepository,
  shiftsRepository,
  userAreaAssignments,
  users,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import type {
  CancelShiftRequestInput,
  CreateShiftRequestInput,
  ListShiftRequestsQuery,
  PaginatedResult,
  RequestType,
  ReviewShiftRequestInput,
  RosterConflict,
  ShiftRequestDto,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  canTransitionRequestStatus,
  detectRosterConflicts,
  ERROR_CODES,
  formatShiftLocalTimes,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { recordAudit } from '../../audit';
import { buildShiftRequestReviewedEmail } from '../../email/templates';
import { sha256Hex } from '../../security/tokens';
import { dispatchTrackedEmail } from '../email/email.use-case';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  SHIFT_SWAP: 'Intercambio de turno',
  SHIFT_COVER: 'Cobertura de turno',
  LEAVE: 'Licencia',
  BIRTHDAY: 'Cumpleaños',
  AVAILABILITY: 'Disponibilidad',
  UNAVAILABILITY: 'No disponibilidad',
  PERSONAL_EVENT: 'Evento personal',
};

export interface RequestFormColleagueOption {
  id: string;
  fullName: string;
  primaryAreaId: string | null;
}

export interface RequestFormShiftOption {
  id: string;
  employeeId: string;
  employeeName: string;
  areaId: string;
  areaName: string;
  workDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
}

export interface RequestFormOptions {
  timezone: string;
  todayDate: string;
  ownShifts: RequestFormShiftOption[];
  colleagues: RequestFormColleagueOption[];
  colleagueShifts: RequestFormShiftOption[];
}

function getAssignedAreas(session: AuthenticatedSession): string[] {
  return Array.from(
    new Set([
      ...session.actor.assignedAreaIds,
      ...(session.actor.primaryAreaId ? [session.actor.primaryAreaId] : []),
    ]),
  );
}

// Scoped minimal directory lookup so employees can pick swap/cover colleagues without exposing PII or full user rows.
export async function listRequestFormOptionsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<RequestFormOptions> {
  assertCan(session.actor, 'requests:create');

  return withSystemContext(
    deps.db,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const todayDate = getTodayDateOnlyInTimeZone(timezone);
      const toDate = shiftDateOnly(todayDate, 45);

      const ownRows = await shiftsRepository.listByRange(tx, {
        from: todayDate,
        to: toDate,
        employeeId: session.actor.userId,
        includeCarryover: false,
      });

      const areaScope =
        session.actor.role === 'OWNER'
          ? null
          : session.actor.role === 'MANAGER'
            ? Array.from(new Set([...session.actor.managedAreaIds, ...getAssignedAreas(session)]))
            : getAssignedAreas(session);

      let colleagues: RequestFormColleagueOption[] = [];
      let colleagueRows: Awaited<ReturnType<typeof shiftsRepository.listByRange>> = [];

      if (areaScope === null) {
        const allUsers = await tx
          .select({
            id: users.id,
            fullName: users.fullName,
            primaryAreaId: users.primaryAreaId,
          })
          .from(users)
          .where(and(eq(users.status, 'ACTIVE'), isNull(users.deletedAt)));
        colleagues = allUsers
          .filter((u) => u.id !== session.actor.userId)
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));

        colleagueRows = await shiftsRepository.listByRange(tx, {
          from: todayDate,
          to: toDate,
          includeCarryover: false,
        });
      } else if (areaScope.length > 0) {
        const assignedRows = await tx
          .select({ userId: userAreaAssignments.userId })
          .from(userAreaAssignments)
          .where(inArray(userAreaAssignments.areaId, areaScope));
        const assignedIds = assignedRows.map((r) => r.userId);

        const cond =
          assignedIds.length > 0
            ? or(inArray(users.primaryAreaId, areaScope), inArray(users.id, assignedIds))
            : inArray(users.primaryAreaId, areaScope);

        const areaUsers = await tx
          .select({
            id: users.id,
            fullName: users.fullName,
            primaryAreaId: users.primaryAreaId,
          })
          .from(users)
          .where(and(eq(users.status, 'ACTIVE'), isNull(users.deletedAt), cond));

        colleagues = areaUsers
          .filter((u) => u.id !== session.actor.userId)
          .sort((a, b) => a.fullName.localeCompare(b.fullName, 'es'));

        colleagueRows = await shiftsRepository.listByRange(tx, {
          from: todayDate,
          to: toDate,
          allowedAreaIds: areaScope,
          includeCarryover: false,
        });
      }

      const mapShift = (
        row: Awaited<ReturnType<typeof shiftsRepository.listByRange>>[number],
      ): RequestFormShiftOption => {
        const local = formatShiftLocalTimes(row.shift.startsAt, row.shift.endsAt, timezone);
        return {
          id: row.shift.id,
          employeeId: row.employee.id,
          employeeName: row.employee.fullName,
          areaId: row.area.id,
          areaName: row.area.name,
          workDate: row.shift.workDate,
          localStartTime: local.startTime,
          localEndTime: local.endTime,
          crossesMidnight: local.crossesMidnight,
        };
      };

      return {
        timezone,
        todayDate,
        ownShifts: ownRows.map(mapShift),
        colleagues,
        colleagueShifts: colleagueRows
          .filter((row) => row.employee.id !== session.actor.userId)
          .map(mapShift),
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

async function resolveReviewerRecipientIds(
  deps: CoreDeps,
  areaId: string | null,
  excludeUserId: string,
): Promise<string[]> {
  return withSystemContext(
    deps.db,
    async (tx) => {
      const owners = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'OWNER'), eq(users.status, 'ACTIVE'), isNull(users.deletedAt)));

      const managerIds = new Set<string>();
      if (areaId) {
        const mgrRows = await tx
          .select({ userId: userAreaAssignments.userId })
          .from(userAreaAssignments)
          .innerJoin(users, eq(userAreaAssignments.userId, users.id))
          .where(
            and(
              eq(userAreaAssignments.areaId, areaId),
              eq(userAreaAssignments.isAreaManager, true),
              eq(users.role, 'MANAGER'),
              eq(users.status, 'ACTIVE'),
              isNull(users.deletedAt),
            ),
          );
        for (const m of mgrRows) {
          managerIds.add(m.userId);
        }
      }

      const recipients = new Set<string>([...owners.map((o) => o.id), ...managerIds]);
      recipients.delete(excludeUserId);
      return Array.from(recipients);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createShiftRequestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateShiftRequestInput,
  meta: RequestMeta,
): Promise<ShiftRequestDto> {
  assertCan(session.actor, 'requests:create');

  // Read target shifts/employee via minimal scoped system read so cross-colleague validation works under RLS.
  const preCheck = await withSystemContext(
    deps.db,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      let resolvedAreaId: string | null = session.actor.primaryAreaId;
      let targetEmployeeName: string | null = null;
      let targetShiftSummaryLabel: string | null = null;

      if (input.type === 'SHIFT_SWAP' || input.type === 'SHIFT_COVER') {
        if (!input.shiftId || !input.targetEmployeeId) {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'Faltan datos del turno o colega para crear la solicitud.',
          );
        }
        if (input.targetEmployeeId === session.actor.userId) {
          throw new AppError(
            ERROR_CODES.BUSINESS_RULE_VIOLATION,
            'No podés solicitar un intercambio o cobertura con vos mismo.',
          );
        }

        const sourceShift = await shiftsRepository.findById(tx, input.shiftId);
        if (!sourceShift) {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'El turno seleccionado no existe.');
        }
        if (sourceShift.employee.id !== session.actor.userId) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'Solo podés solicitar cambios sobre tus propios turnos.',
          );
        }

        const targetUser = await usersRepository.findById(tx, input.targetEmployeeId);
        if (targetUser?.user.status !== 'ACTIVE') {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'El empleado seleccionado no existe o no está activo.',
          );
        }

        resolvedAreaId = sourceShift.area.id;
        targetEmployeeName = targetUser.user.fullName;

        if (input.type === 'SHIFT_SWAP') {
          if (!input.targetShiftId) {
            throw new AppError(
              ERROR_CODES.VALIDATION_ERROR,
              'Seleccioná el turno del colega para intercambiar.',
            );
          }
          const targetShift = await shiftsRepository.findById(tx, input.targetShiftId);
          if (!targetShift) {
            throw new AppError(ERROR_CODES.NOT_FOUND, 'El turno del colega no existe.');
          }
          if (targetShift.employee.id !== input.targetEmployeeId) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'El turno destino no pertenece al colega seleccionado.',
            );
          }
          const tLocal = formatShiftLocalTimes(
            targetShift.shift.startsAt,
            targetShift.shift.endsAt,
            settings.timezone,
          );
          targetShiftSummaryLabel = `${targetShift.shift.workDate} (${tLocal.startTime}–${tLocal.endTime})`;
        }
      }

      return {
        timezone: settings.timezone,
        resolvedAreaId,
        targetEmployeeName,
        targetShiftSummaryLabel,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const reviewerRecipientIds = await resolveReviewerRecipientIds(
    deps,
    preCheck.resolvedAreaId,
    session.actor.userId,
  );

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (input.shiftId && (input.type === 'SHIFT_SWAP' || input.type === 'SHIFT_COVER')) {
        const duplicate = await requestsRepository.hasPendingShiftRequest(
          tx,
          session.actor.userId,
          input.shiftId,
        );
        if (duplicate) {
          throw new AppError(
            ERROR_CODES.CONFLICT,
            'Ya tenés una solicitud pendiente para este turno.',
          );
        }
      }

      const isDateType = input.type !== 'SHIFT_SWAP' && input.type !== 'SHIFT_COVER';
      const created = await requestsRepository.create(tx, {
        requesterId: session.actor.userId,
        areaId: preCheck.resolvedAreaId,
        type: input.type,
        shiftId: isDateType ? null : (input.shiftId ?? null),
        targetEmployeeId: isDateType ? null : (input.targetEmployeeId ?? null),
        targetShiftId: input.type === 'SHIFT_SWAP' ? (input.targetShiftId ?? null) : null,
        startDate: isDateType ? (input.startDate ?? null) : null,
        endDate: isDateType ? (input.endDate ?? input.startDate ?? null) : null,
        reason: input.reason,
      });

      const typeLabel = REQUEST_TYPE_LABELS[input.type];
      const notificationBatch = reviewerRecipientIds.map((recipientId) => ({
        recipientId,
        type: 'REQUEST_CREATED' as const,
        title: `Nueva solicitud: ${typeLabel}`,
        body: `${session.fullName} envió una solicitud de ${typeLabel.toLowerCase()}.`,
        entityType: 'shift_request',
        entityId: created.id,
      }));

      if ((input.type === 'SHIFT_SWAP' || input.type === 'SHIFT_COVER') && input.targetEmployeeId) {
        const detail = preCheck.targetShiftSummaryLabel
          ? ` (turno ${preCheck.targetShiftSummaryLabel})`
          : '';
        notificationBatch.push({
          recipientId: input.targetEmployeeId,
          type: 'REQUEST_CREATED',
          title: `Solicitud de ${typeLabel.toLowerCase()}`,
          body: `${session.fullName} te incluyó en una solicitud de ${typeLabel.toLowerCase()}${detail}. Pendiente de aprobación.`,
          entityType: 'shift_request',
          entityId: created.id,
        });
      }

      await notificationsRepository.createMany(tx, notificationBatch);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REQUEST_CREATED',
        entityType: 'shift_request',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          type: created.type,
          areaId: created.areaId,
          shiftId: created.shiftId,
          targetEmployeeId: created.targetEmployeeId,
          startDate: created.startDate,
          endDate: created.endDate,
        },
      });

      const hydrated = await requestsRepository.findHydratedById(tx, created.id, preCheck.timezone);
      if (!hydrated) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la solicitud creada.');
      }
      return hydrated;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function listShiftRequestsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListShiftRequestsQuery,
): Promise<PaginatedResult<ShiftRequestDto>> {
  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';

      if (session.actor.role === 'EMPLOYEE') {
        if (query.areaId) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'No tenés permiso para filtrar solicitudes por área.',
          );
        }
        if (query.requesterId && query.requesterId !== session.actor.userId) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'Solo podés consultar tus propias solicitudes.',
          );
        }
        return requestsRepository.list(
          tx,
          {
            page: query.page,
            pageSize: query.pageSize,
            status: query.status,
            type: query.type,
            selfUserId: session.actor.userId,
          },
          timezone,
        );
      }

      if (session.actor.role === 'MANAGER') {
        if (query.scope === 'mine') {
          return requestsRepository.list(
            tx,
            {
              page: query.page,
              pageSize: query.pageSize,
              status: query.status,
              type: query.type,
              requesterId: session.actor.userId,
              selfUserId: session.actor.userId,
            },
            timezone,
          );
        }

        if (query.areaId && !session.actor.managedAreaIds.includes(query.areaId)) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'Solo podés gestionar solicitudes de tus áreas asignadas.',
          );
        }

        return requestsRepository.list(
          tx,
          {
            page: query.page,
            pageSize: query.pageSize,
            status: query.status,
            type: query.type,
            areaId: query.areaId,
            requesterId: query.requesterId,
            allowedAreaIds: session.actor.managedAreaIds,
            selfUserId: query.scope === 'inbox' ? undefined : session.actor.userId,
            includeSelfWithAreas: query.scope !== 'inbox',
          },
          timezone,
        );
      }

      return requestsRepository.list(
        tx,
        {
          page: query.page,
          pageSize: query.pageSize,
          status: query.status,
          type: query.type,
          areaId: query.areaId,
          requesterId: query.scope === 'mine' ? session.actor.userId : query.requesterId,
        },
        timezone,
      );
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function cancelShiftRequestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  requestId: string,
  input: CancelShiftRequestInput,
  meta: RequestMeta,
): Promise<ShiftRequestDto> {
  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';

      const existing = await requestsRepository.findById(tx, requestId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Solicitud no encontrada.');
      }
      if (existing.requesterId !== session.actor.userId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'Solo podés cancelar tus propias solicitudes.');
      }
      if (!canTransitionRequestStatus(existing.status, 'CANCELLED')) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'Solo se pueden cancelar solicitudes en estado PENDIENTE.',
        );
      }

      await requestsRepository.updateStatusWithOcc(tx, requestId, {
        status: 'CANCELLED',
        expectedVersion: input.expectedVersion,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REQUEST_CANCELLED',
        entityType: 'shift_request',
        entityId: requestId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });

      const hydrated = await requestsRepository.findHydratedById(tx, requestId, timezone);
      if (!hydrated) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la solicitud actualizada.');
      }
      return hydrated;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export interface ReviewShiftRequestResult {
  request: ShiftRequestDto;
  warnings: RosterConflict[];
}

export async function reviewShiftRequestUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  requestId: string,
  input: ReviewShiftRequestInput,
  meta: RequestMeta,
  rawIdempotencyKey?: string | null,
): Promise<ReviewShiftRequestResult> {
  if (session.actor.role === 'EMPLOYEE') {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'No tenés permisos para aprobar o rechazar solicitudes.',
    );
  }

  const idempotencyKey = rawIdempotencyKey?.trim() ? rawIdempotencyKey.trim().slice(0, 128) : null;
  const endpoint = `POST /api/v1/requests/${requestId}/review`;
  const requestHash = sha256Hex(
    JSON.stringify({
      requestId,
      decision: input.decision,
      comment: input.comment ?? null,
      expectedVersion: input.expectedVersion,
      overrideWarnings: input.overrideWarnings,
    }),
  );

  const reviewResult = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (idempotencyKey) {
        const cached = await idempotencyRepository.find(tx, session.actor.userId, idempotencyKey);
        if (cached) {
          if (cached.requestHash !== requestHash) {
            throw new AppError(
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
              'La clave de idempotencia ya fue utilizada con otros parámetros.',
            );
          }
          return cached.responseBody as unknown as ReviewShiftRequestResult;
        }
      }

      const settings = await settingsRepository.getHotelSettings(tx);
      if (!settings) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Configuración del hotel no inicializada.');
      }

      const reqRow = await requestsRepository.findById(tx, requestId);
      if (!reqRow) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Solicitud no encontrada.');
      }

      if (session.actor.role === 'MANAGER') {
        if (reqRow.requesterId === session.actor.userId) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'No podés aprobar ni rechazar tu propia solicitud.',
          );
        }
        assertCan(session.actor, 'requests:review_area', { areaId: reqRow.areaId });
      }

      const targetStatus = input.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      if (!canTransitionRequestStatus(reqRow.status, targetStatus)) {
        throw new AppError(ERROR_CODES.CONFLICT, 'La solicitud ya fue procesada.');
      }

      const warnings: RosterConflict[] = [];
      const affectedShiftIds: string[] = [];
      const now = new Date();
      const typeLabel = REQUEST_TYPE_LABELS[reqRow.type];

      if (input.decision === 'REJECT') {
        const trimmedComment = input.comment?.trim() ?? '';
        if (trimmedComment.length < 5) {
          throw new AppError(
            ERROR_CODES.VALIDATION_ERROR,
            'El comentario es obligatorio para rechazar una solicitud (mínimo 5 caracteres).',
          );
        }

        await requestsRepository.updateStatusWithOcc(tx, requestId, {
          status: 'REJECTED',
          reviewedBy: session.actor.userId,
          reviewedAt: now,
          reviewComment: trimmedComment,
          expectedVersion: input.expectedVersion,
        });

        await notificationsRepository.createMany(tx, [
          {
            recipientId: reqRow.requesterId,
            type: 'REQUEST_STATUS_CHANGED',
            title: `Solicitud rechazada: ${typeLabel}`,
            body: `Tu solicitud fue rechazada por ${session.fullName}. Motivo: ${trimmedComment}`,
            entityType: 'shift_request',
            entityId: requestId,
          },
        ]);

        await recordAudit(tx, {
          actorId: session.actor.userId,
          actorRole: session.actor.role,
          action: 'SHIFT_REQUEST_REJECTED',
          entityType: 'shift_request',
          entityId: requestId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: { type: reqRow.type, areaId: reqRow.areaId, comment: trimmedComment },
        });
      } else {
        const rules = {
          maxWeeklyHours: settings.maxWeeklyHours,
          minRestHoursBetweenShifts: settings.minRestHoursBetweenShifts,
          maxConsecutiveWorkDays: settings.maxConsecutiveWorkDays,
        };

        if (reqRow.type === 'SHIFT_COVER') {
          if (!reqRow.shiftId || !reqRow.targetEmployeeId) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'La solicitud está incompleta.',
            );
          }
          const shiftRow = await shiftsRepository.findById(tx, reqRow.shiftId);
          if (!shiftRow) {
            throw new AppError(
              ERROR_CODES.CONFLICT,
              'El turno asociado fue eliminado y no puede cubrirse.',
            );
          }
          if (shiftRow.employee.id !== reqRow.requesterId) {
            throw new AppError(
              ERROR_CODES.CONFLICT,
              'El turno ya no pertenece al solicitante. Revisá el roster actualizado.',
            );
          }
          if (
            session.actor.role === 'MANAGER' &&
            !session.actor.managedAreaIds.includes(shiftRow.area.id)
          ) {
            throw new AppError(
              ERROR_CODES.FORBIDDEN,
              'El turno no pertenece a tu área gestionada.',
            );
          }

          const existingWindow = await shiftsRepository.listActiveForEmployeeWindow(
            tx,
            [reqRow.targetEmployeeId],
            shiftDateOnly(shiftRow.shift.workDate, -14),
            shiftDateOnly(shiftRow.shift.workDate, 14),
          );
          const unavailMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
            tx,
            [reqRow.targetEmployeeId],
            shiftRow.shift.workDate,
            shiftRow.shift.workDate,
          );

          const report = detectRosterConflicts(
            {
              id: shiftRow.shift.id,
              employeeId: reqRow.targetEmployeeId,
              workDate: shiftRow.shift.workDate,
              startsAt: shiftRow.shift.startsAt,
              endsAt: shiftRow.shift.endsAt,
            },
            existingWindow
              .filter((s) => s.id !== shiftRow.shift.id)
              .map((s) => ({
                id: s.id,
                employeeId: s.employeeId,
                workDate: s.workDate,
                startsAt: s.startsAt,
                endsAt: s.endsAt,
              })),
            rules,
            unavailMap.get(reqRow.targetEmployeeId) ?? [],
          );

          if (report.hasBlocking) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'El empleado que cubriría el turno tiene un conflicto bloqueante (solapamiento).',
              { conflicts: report.conflicts, requiresOverride: false },
            );
          }
          if (report.hasWarnings && !input.overrideWarnings) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'La cobertura genera advertencias laborales. Confirmá la excepción para aprobar.',
              { conflicts: report.conflicts, requiresOverride: true },
            );
          }
          warnings.push(...report.conflicts);

          await shiftsRepository.update(tx, shiftRow.shift.id, {
            workDate: shiftRow.shift.workDate,
            startsAt: shiftRow.shift.startsAt,
            endsAt: shiftRow.shift.endsAt,
            areaId: shiftRow.area.id,
            employeeId: reqRow.targetEmployeeId,
            status: 'COVERED',
            notes: shiftRow.shift.notes,
            expectedVersion: shiftRow.shift.version,
            actorId: session.actor.userId,
            changeType: 'REASSIGNED',
            reason: `Cobertura aprobada (solicitud ${requestId.slice(0, 8)})`,
          });
          affectedShiftIds.push(shiftRow.shift.id);
        }

        if (reqRow.type === 'SHIFT_SWAP') {
          if (!reqRow.shiftId || !reqRow.targetShiftId || !reqRow.targetEmployeeId) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'La solicitud está incompleta.',
            );
          }
          const [sourceShift, targetShift] = await Promise.all([
            shiftsRepository.findById(tx, reqRow.shiftId),
            shiftsRepository.findById(tx, reqRow.targetShiftId),
          ]);

          if (!sourceShift || !targetShift) {
            throw new AppError(
              ERROR_CODES.CONFLICT,
              'Uno de los turnos involucrados fue eliminado y no puede intercambiarse.',
            );
          }
          if (
            sourceShift.employee.id !== reqRow.requesterId ||
            targetShift.employee.id !== reqRow.targetEmployeeId
          ) {
            throw new AppError(
              ERROR_CODES.CONFLICT,
              'La asignación de los turnos cambió desde que se creó la solicitud.',
            );
          }
          if (
            session.actor.role === 'MANAGER' &&
            (!session.actor.managedAreaIds.includes(sourceShift.area.id) ||
              !session.actor.managedAreaIds.includes(targetShift.area.id))
          ) {
            throw new AppError(
              ERROR_CODES.FORBIDDEN,
              'Ambos turnos deben pertenecer a tus áreas gestionadas.',
            );
          }

          const minDate =
            sourceShift.shift.workDate < targetShift.shift.workDate
              ? sourceShift.shift.workDate
              : targetShift.shift.workDate;
          const maxDate =
            sourceShift.shift.workDate > targetShift.shift.workDate
              ? sourceShift.shift.workDate
              : targetShift.shift.workDate;

          const existingWindow = await shiftsRepository.listActiveForEmployeeWindow(
            tx,
            [reqRow.requesterId, reqRow.targetEmployeeId],
            shiftDateOnly(minDate, -14),
            shiftDateOnly(maxDate, 14),
          );
          const unavailMap = await requestsRepository.listApprovedUnavailabilityForEmployees(
            tx,
            [reqRow.requesterId, reqRow.targetEmployeeId],
            minDate,
            maxDate,
          );

          const poolWithoutSwapped = existingWindow
            .filter((s) => s.id !== sourceShift.shift.id && s.id !== targetShift.shift.id)
            .map((s) => ({
              id: s.id,
              employeeId: s.employeeId,
              workDate: s.workDate,
              startsAt: s.startsAt,
              endsAt: s.endsAt,
            }));

          const requesterReport = detectRosterConflicts(
            {
              id: targetShift.shift.id,
              employeeId: reqRow.requesterId,
              workDate: targetShift.shift.workDate,
              startsAt: targetShift.shift.startsAt,
              endsAt: targetShift.shift.endsAt,
            },
            poolWithoutSwapped,
            rules,
            unavailMap.get(reqRow.requesterId) ?? [],
          );

          const targetReport = detectRosterConflicts(
            {
              id: sourceShift.shift.id,
              employeeId: reqRow.targetEmployeeId,
              workDate: sourceShift.shift.workDate,
              startsAt: sourceShift.shift.startsAt,
              endsAt: sourceShift.shift.endsAt,
            },
            poolWithoutSwapped,
            rules,
            unavailMap.get(reqRow.targetEmployeeId) ?? [],
          );

          const combinedConflicts = [...requesterReport.conflicts, ...targetReport.conflicts];
          if (requesterReport.hasBlocking || targetReport.hasBlocking) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'El intercambio genera solapamientos bloqueantes en alguno de los empleados.',
              { conflicts: combinedConflicts, requiresOverride: false },
            );
          }
          if (
            (requesterReport.hasWarnings || targetReport.hasWarnings) &&
            !input.overrideWarnings
          ) {
            throw new AppError(
              ERROR_CODES.BUSINESS_RULE_VIOLATION,
              'El intercambio genera advertencias laborales. Confirmá la excepción para aprobar.',
              { conflicts: combinedConflicts, requiresOverride: true },
            );
          }
          warnings.push(...combinedConflicts);

          const swapReason = `Intercambio de turno aprobado (solicitud ${requestId.slice(0, 8)})`;
          await shiftsRepository.update(tx, sourceShift.shift.id, {
            workDate: sourceShift.shift.workDate,
            startsAt: sourceShift.shift.startsAt,
            endsAt: sourceShift.shift.endsAt,
            areaId: sourceShift.area.id,
            employeeId: reqRow.targetEmployeeId,
            status: 'CONFIRMED',
            notes: sourceShift.shift.notes,
            expectedVersion: sourceShift.shift.version,
            actorId: session.actor.userId,
            changeType: 'REASSIGNED',
            reason: swapReason,
          });
          await shiftsRepository.update(tx, targetShift.shift.id, {
            workDate: targetShift.shift.workDate,
            startsAt: targetShift.shift.startsAt,
            endsAt: targetShift.shift.endsAt,
            areaId: targetShift.area.id,
            employeeId: reqRow.requesterId,
            status: 'CONFIRMED',
            notes: targetShift.shift.notes,
            expectedVersion: targetShift.shift.version,
            actorId: session.actor.userId,
            changeType: 'REASSIGNED',
            reason: swapReason,
          });
          affectedShiftIds.push(sourceShift.shift.id, targetShift.shift.id);
        }

        const comment = input.comment?.trim() ? input.comment.trim() : null;
        await requestsRepository.updateStatusWithOcc(tx, requestId, {
          status: 'APPROVED',
          reviewedBy: session.actor.userId,
          reviewedAt: now,
          reviewComment: comment,
          expectedVersion: input.expectedVersion,
        });

        const notifications = [
          {
            recipientId: reqRow.requesterId,
            type: 'REQUEST_STATUS_CHANGED' as const,
            title: `Solicitud aprobada: ${typeLabel}`,
            body: `Tu solicitud fue aprobada por ${session.fullName}.${comment ? ` Comentario: ${comment}` : ''}`,
            entityType: 'shift_request',
            entityId: requestId,
          },
        ];
        if (reqRow.targetEmployeeId) {
          notifications.push({
            recipientId: reqRow.targetEmployeeId,
            type: 'REQUEST_STATUS_CHANGED',
            title: `${typeLabel} aprobado`,
            body: `El cambio de turno solicitado junto a ${session.fullName} quedó aprobado y aplicado en el roster.`,
            entityType: 'shift_request',
            entityId: requestId,
          });
        }
        await notificationsRepository.createMany(tx, notifications);

        await recordAudit(tx, {
          actorId: session.actor.userId,
          actorRole: session.actor.role,
          action: 'SHIFT_REQUEST_APPROVED',
          entityType: 'shift_request',
          entityId: requestId,
          requestId: meta.requestId,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          metadata: {
            type: reqRow.type,
            areaId: reqRow.areaId,
            affectedShiftIds,
            overriddenWarnings: warnings.map((w) => w.code),
            comment,
          },
        });
      }

      const hydrated = await requestsRepository.findHydratedById(tx, requestId, settings.timezone);
      if (!hydrated) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la solicitud actualizada.');
      }

      const result: ReviewShiftRequestResult = {
        request: hydrated,
        warnings,
      };

      if (idempotencyKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: idempotencyKey,
          endpoint,
          requestHash,
          responseStatus: 200,
          responseBody: result as unknown as Record<string, unknown>,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return result;
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  try {
    const emailMeta = await withSystemContext(
      deps.db,
      async (tx) => {
        const [settings, requester] = await Promise.all([
          settingsRepository.getHotelSettings(tx),
          usersRepository.findById(tx, reviewResult.request.requesterId),
        ]);
        if (!requester) {
          return null;
        }
        return {
          hotelName: settings?.name ?? 'GHR Hotel',
          email: requester.user.email,
          fullName: requester.user.fullName,
        };
      },
      { enforceAppRole: deps.enforceAppRole },
    );

    if (emailMeta) {
      await dispatchTrackedEmail(deps, {
        to: emailMeta.email,
        rendered: buildShiftRequestReviewedEmail({
          hotelName: emailMeta.hotelName,
          fullName: emailMeta.fullName,
          requestTypeLabel: REQUEST_TYPE_LABELS[reviewResult.request.type],
          approved: reviewResult.request.status === 'APPROVED',
          reviewerName: session.fullName,
          comment: reviewResult.request.reviewComment,
        }),
        entityType: 'shift_request',
        entityId: reviewResult.request.id,
      });
    }
  } catch {
    // Email notification failure must never disrupt request approval responses.
  }

  return reviewResult;
}
