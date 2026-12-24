import {
  idempotencyRepository,
  notificationsRepository,
  reportsRepository,
  settingsRepository,
  shiftsRepository,
  userAreaAssignments,
  users,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import type {
  AmendShiftReportInput,
  ChecklistTemplateDto,
  ListShiftReportsQuery,
  PaginatedResult,
  ResolveReportFollowUpInput,
  ShiftReportDetailDto,
  ShiftReportDto,
  SubmitShiftReportInput,
  UpsertChecklistTemplateInput,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  ERROR_CODES,
  formatShiftLocalTimes,
  generateUuidV7,
  getTodayDateOnlyInTimeZone,
  REPORT_MAX_ATTACHMENTS,
  shiftDateOnly,
  validateChecklistResponses,
} from '@ghr/shared';
import { and, eq, isNull } from 'drizzle-orm';
import { recordAudit } from '../../audit';
import {
  getCachedChecklistTemplates,
  invalidateChecklistTemplates,
  setCachedChecklistTemplates,
} from '../../cache/hot-reads-cache';
import { sanitizeReportImage } from '../../security/image-sanitizer';
import { sha256Hex } from '../../security/tokens';
import {
  assertStepUp,
  type AuthenticatedSession,
  type CoreDeps,
  type RequestMeta,
} from '../../types';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const SIGNED_URL_EXPIRES_SECONDS = 300;

async function resolveFollowUpRecipients(
  deps: CoreDeps,
  areaId: string,
  excludeUserId: string,
): Promise<string[]> {
  return withSystemContext(
    deps.db,
    async (tx) => {
      const owners = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.role, 'OWNER'), eq(users.status, 'ACTIVE'), isNull(users.deletedAt)));

      const managers = await tx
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

      const ids = new Set<string>([...owners.map((o) => o.id), ...managers.map((m) => m.userId)]);
      ids.delete(excludeUserId);
      return Array.from(ids);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function listChecklistTemplatesUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  includeInactive = false,
): Promise<ChecklistTemplateDto[]> {
  const effectiveIncludeInactive = session.actor.role === 'OWNER' ? includeInactive : false;
  const cached = getCachedChecklistTemplates(deps.db, effectiveIncludeInactive);
  if (cached) {
    return cached;
  }

  const templates = await withAuthContext(
    deps.db,
    session.actor,
    (tx) => reportsRepository.listChecklistTemplates(tx, effectiveIncludeInactive),
    { enforceAppRole: deps.enforceAppRole },
  );
  setCachedChecklistTemplates(deps.db, effectiveIncludeInactive, templates);
  return templates;
}

export async function upsertChecklistTemplateUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  areaId: string,
  input: UpsertChecklistTemplateInput,
  meta: RequestMeta,
): Promise<ChecklistTemplateDto> {
  assertCan(session.actor, 'areas:manage');

  const saved = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const area = await settingsRepository.findWorkAreaById(tx, areaId);
      if (!area) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Área de trabajo no encontrada.');
      }

      const replaced = await reportsRepository.replaceAreaChecklistTemplate(tx, areaId, input);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'CHECKLIST_TEMPLATE_SAVED',
        entityType: 'checklist_template',
        entityId: replaced.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          areaId,
          version: replaced.version,
          itemCount: replaced.items.length,
        },
      });

      return replaced;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
  invalidateChecklistTemplates(deps.db);
  return saved;
}

export interface SubmittableShiftItem {
  shiftId: string;
  workDate: string;
  localStartTime: string;
  localEndTime: string;
  crossesMidnight: boolean;
  areaId: string;
  areaName: string;
  template: ChecklistTemplateDto | null;
}

export async function listSubmittableShiftsForReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<SubmittableShiftItem[]> {
  assertCan(session.actor, 'reports:submit');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const today = getTodayDateOnlyInTimeZone(timezone);
      const from = shiftDateOnly(today, -7);

      const shiftsList = await shiftsRepository.listByRange(tx, {
        from,
        to: today,
        employeeId: session.actor.userId,
        includeCarryover: false,
      });

      if (shiftsList.length === 0) {
        return [];
      }

      const reportedIds = await reportsRepository.listReportedShiftIds(
        tx,
        shiftsList.map((s) => s.shift.id),
      );

      const pendingShifts = shiftsList.filter((s) => !reportedIds.has(s.shift.id));
      if (pendingShifts.length === 0) {
        return [];
      }

      const templates = await reportsRepository.listChecklistTemplates(tx, false);
      const tplByArea = new Map(templates.map((t) => [t.areaId, t]));

      return pendingShifts
        .map((row) => {
          const local = formatShiftLocalTimes(row.shift.startsAt, row.shift.endsAt, timezone);
          return {
            shiftId: row.shift.id,
            workDate: row.shift.workDate,
            localStartTime: local.startTime,
            localEndTime: local.endTime,
            crossesMidnight: local.crossesMidnight,
            areaId: row.area.id,
            areaName: row.area.name,
            template: tplByArea.get(row.area.id) ?? null,
          };
        })
        .sort((a, b) => (a.workDate < b.workDate ? 1 : a.workDate > b.workDate ? -1 : 0));
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function submitShiftReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: SubmitShiftReportInput,
  meta: RequestMeta,
  rawIdempotencyKey?: string | null,
): Promise<ShiftReportDetailDto> {
  assertCan(session.actor, 'reports:submit');

  const idempotencyKey = rawIdempotencyKey?.trim() ? rawIdempotencyKey.trim().slice(0, 128) : null;
  const endpoint = 'POST /api/v1/reports';
  const requestHash = sha256Hex(JSON.stringify(input));

  const shiftPreCheck = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const shiftRow = await shiftsRepository.findById(tx, input.shiftId);
      if (!shiftRow) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Turno no encontrado.');
      }
      if (shiftRow.employee.id !== session.actor.userId) {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Solo podés enviar el reporte de fin de turno de tus propios turnos.',
        );
      }
      return { shiftRow, timezone };
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const followUpRecipients = input.requiresFollowUp
    ? await resolveFollowUpRecipients(deps, shiftPreCheck.shiftRow.area.id, session.actor.userId)
    : [];

  return withAuthContext(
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
          return cached.responseBody as unknown as ShiftReportDetailDto;
        }
      }

      const existing = await reportsRepository.findReportByShiftId(tx, input.shiftId);
      if (existing) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'Ya existe un reporte enviado para este turno. Los reportes enviados son inmutables.',
        );
      }

      const activeTemplate = await reportsRepository.findActiveChecklistTemplateByArea(
        tx,
        shiftPreCheck.shiftRow.area.id,
      );

      let snapshot: {
        itemId: string;
        label: string;
        isRequired: boolean;
        checked: boolean;
        note: string | null;
      }[] = [];

      if (activeTemplate) {
        const validation = validateChecklistResponses(
          activeTemplate.items,
          input.checklistResponses,
        );
        if (!validation.valid) {
          throw new AppError(
            ERROR_CODES.BUSINESS_RULE_VIOLATION,
            'Completá todos los ítems obligatorios del checklist antes de enviar el reporte.',
            { missingChecklistItems: validation.missingLabels },
          );
        }
        snapshot = validation.snapshot;
      }

      const created = await reportsRepository.createReport(tx, {
        shiftId: input.shiftId,
        employeeId: session.actor.userId,
        areaId: shiftPreCheck.shiftRow.area.id,
        templateId: activeTemplate?.id ?? null,
        checklistSnapshot: snapshot,
        summary: input.summary,
        observations: input.observations?.trim() ? input.observations.trim() : null,
        requiresFollowUp: input.requiresFollowUp,
      });

      if (input.requiresFollowUp && followUpRecipients.length > 0) {
        await notificationsRepository.createMany(
          tx,
          followUpRecipients.map((recipientId) => ({
            recipientId,
            type: 'REPORT_FOLLOW_UP',
            title: `Seguimiento requerido: ${shiftPreCheck.shiftRow.area.name}`,
            body: `${session.fullName} marcó el reporte del ${shiftPreCheck.shiftRow.shift.workDate} para seguimiento.`,
            entityType: 'shift_report',
            entityId: created.id,
          })),
        );
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REPORT_SUBMITTED',
        entityType: 'shift_report',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          shiftId: input.shiftId,
          areaId: shiftPreCheck.shiftRow.area.id,
          requiresFollowUp: input.requiresFollowUp,
          checklistCount: snapshot.length,
        },
      });

      const detail = await reportsRepository.findHydratedReportDetail(
        tx,
        created.id,
        shiftPreCheck.timezone,
      );
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar el reporte enviado.');
      }

      if (idempotencyKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: idempotencyKey,
          endpoint,
          requestHash,
          responseStatus: 201,
          responseBody: detail,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function listShiftReportsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListShiftReportsQuery,
): Promise<PaginatedResult<ShiftReportDto>> {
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
            'No tenés permiso para filtrar reportes por área.',
          );
        }
        if (query.employeeId && query.employeeId !== session.actor.userId) {
          throw new AppError(ERROR_CODES.FORBIDDEN, 'Solo podés consultar tus propios reportes.');
        }
        return reportsRepository.listReports(
          tx,
          {
            page: query.page,
            pageSize: query.pageSize,
            from: query.from,
            to: query.to,
            employeeId: session.actor.userId,
            requiresFollowUp: query.requiresFollowUp,
            unresolvedOnly: query.unresolvedOnly,
          },
          timezone,
        );
      }

      if (session.actor.role === 'MANAGER') {
        if (query.areaId && !session.actor.managedAreaIds.includes(query.areaId)) {
          throw new AppError(
            ERROR_CODES.FORBIDDEN,
            'Solo podés consultar reportes de tus áreas asignadas.',
          );
        }
        return reportsRepository.listReports(
          tx,
          {
            page: query.page,
            pageSize: query.pageSize,
            from: query.from,
            to: query.to,
            areaId: query.areaId,
            allowedAreaIds: session.actor.managedAreaIds,
            employeeId: query.employeeId,
            requiresFollowUp: query.requiresFollowUp,
            unresolvedOnly: query.unresolvedOnly,
          },
          timezone,
        );
      }

      return reportsRepository.listReports(
        tx,
        {
          page: query.page,
          pageSize: query.pageSize,
          from: query.from,
          to: query.to,
          areaId: query.areaId,
          employeeId: query.employeeId,
          requiresFollowUp: query.requiresFollowUp,
          unresolvedOnly: query.unresolvedOnly,
        },
        timezone,
      );
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getShiftReportDetailUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
): Promise<ShiftReportDetailDto> {
  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const detail = await reportsRepository.findHydratedReportDetail(tx, reportId, timezone);
      if (!detail) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }

      if (session.actor.role === 'EMPLOYEE' && detail.employeeId !== session.actor.userId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés acceso a este reporte.');
      }
      if (
        session.actor.role === 'MANAGER' &&
        !session.actor.managedAreaIds.includes(detail.areaId)
      ) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés acceso a reportes de otra área.');
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function resolveReportFollowUpUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
  input: ResolveReportFollowUpInput,
  meta: RequestMeta,
): Promise<ShiftReportDetailDto> {
  if (session.actor.role === 'EMPLOYEE') {
    throw new AppError(
      ERROR_CODES.FORBIDDEN,
      'Solo administración o jefes de turno pueden resolver seguimientos.',
    );
  }

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await reportsRepository.findReportById(tx, reportId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }
      if (
        session.actor.role === 'MANAGER' &&
        !session.actor.managedAreaIds.includes(existing.areaId)
      ) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No podés resolver reportes de otra área.');
      }

      await reportsRepository.resolveFollowUp(tx, reportId, {
        resolvedBy: session.actor.userId,
        resolutionNote: input.resolutionNote,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REPORT_FOLLOW_UP_RESOLVED',
        entityType: 'shift_report',
        entityId: reportId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: { areaId: existing.areaId, resolutionNote: input.resolutionNote },
      });

      const settings = await settingsRepository.getHotelSettings(tx);
      const detail = await reportsRepository.findHydratedReportDetail(
        tx,
        reportId,
        settings?.timezone ?? 'America/Argentina/Buenos_Aires',
      );
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar el reporte actualizado.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function amendShiftReportUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
  input: AmendShiftReportInput,
  meta: RequestMeta,
): Promise<ShiftReportDetailDto> {
  assertCan(session.actor, 'reports:amend');
  assertStepUp(session);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await reportsRepository.findReportById(tx, reportId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }

      const amendment = await reportsRepository.appendAmendment(tx, reportId, {
        amendedBy: session.actor.userId,
        reason: input.reason,
        changes: input.changes,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REPORT_AMENDED',
        entityType: 'shift_report',
        entityId: reportId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          amendmentId: amendment.id,
          reason: input.reason,
          changedFields: Object.keys(input.changes),
        },
      });

      const settings = await settingsRepository.getHotelSettings(tx);
      const detail = await reportsRepository.findHydratedReportDetail(
        tx,
        reportId,
        settings?.timezone ?? 'America/Argentina/Buenos_Aires',
      );
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar el reporte enmendado.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function uploadReportAttachmentUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
  file: { buffer: Buffer; originalFilename: string },
  meta: RequestMeta,
) {
  if (!deps.storage) {
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      'El almacenamiento de adjuntos no está configurado.',
    );
  }
  const storage = deps.storage;

  // Validate report ownership and max attachment count before running sharp sanitization.
  const preCheck = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const report = await reportsRepository.findReportById(tx, reportId);
      if (!report) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }
      if (report.employeeId !== session.actor.userId && session.actor.role !== 'OWNER') {
        throw new AppError(
          ERROR_CODES.FORBIDDEN,
          'Solo el autor del reporte o el administrador puede adjuntar fotos.',
        );
      }
      const count = await reportsRepository.countAttachments(tx, reportId);
      if (count >= REPORT_MAX_ATTACHMENTS) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          `Cada reporte admite hasta ${REPORT_MAX_ATTACHMENTS} fotografías.`,
        );
      }
      return report;
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const sanitized = await sanitizeReportImage(file);
  const storageKey = `reports/${preCheck.id}/${generateUuidV7()}.${sanitized.extension}`;
  await storage.putPrivateObject(storageKey, sanitized.buffer, sanitized.mimeType);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const created = await reportsRepository.addAttachment(tx, {
        reportId: preCheck.id,
        storageKey,
        originalFilename: sanitized.sanitizedFilename,
        mimeType: sanitized.mimeType,
        sizeBytes: sanitized.sizeBytes,
        sha256Hash: sanitized.sha256Hash,
        uploadedBy: session.actor.userId,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'SHIFT_REPORT_ATTACHMENT_UPLOADED',
        entityType: 'shift_report',
        entityId: preCheck.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          attachmentId: created.id,
          mimeType: created.mimeType,
          sizeBytes: created.sizeBytes,
          sha256Hash: created.sha256Hash,
        },
      });

      return {
        id: created.id,
        reportId: created.reportId,
        originalFilename: created.originalFilename,
        mimeType: sanitized.mimeType,
        sizeBytes: created.sizeBytes,
        createdAt: created.createdAt.toISOString(),
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getReportAttachmentSignedUrlUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
  attachmentId: string,
): Promise<{ url: string; expiresAt: string; mimeType: string; filename: string }> {
  if (!deps.storage) {
    throw new AppError(
      ERROR_CODES.INTERNAL_ERROR,
      'El almacenamiento de adjuntos no está configurado.',
    );
  }
  const storage = deps.storage;

  const attachment = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const report = await reportsRepository.findReportById(tx, reportId);
      if (!report) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }
      if (session.actor.role === 'EMPLOYEE' && report.employeeId !== session.actor.userId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés permiso para acceder a este adjunto.');
      }
      if (
        session.actor.role === 'MANAGER' &&
        !session.actor.managedAreaIds.includes(report.areaId)
      ) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés permiso para acceder a este adjunto.');
      }

      const row = await reportsRepository.findAttachmentById(tx, attachmentId);
      if (row?.reportId !== reportId) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Adjunto no encontrado.');
      }
      return row;
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const signed = await storage.getSignedDownloadUrl({
    key: attachment.storageKey,
    filename: attachment.originalFilename,
    contentType: attachment.mimeType,
    expiresInSeconds: SIGNED_URL_EXPIRES_SECONDS,
    reportId,
    attachmentId,
  });

  return {
    url: signed.url,
    expiresAt: signed.expiresAt,
    mimeType: attachment.mimeType,
    filename: attachment.originalFilename,
  };
}

export async function readLocalReportAttachmentUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reportId: string,
  attachmentId: string,
): Promise<{ buffer: Buffer; mimeType: string; filename: string }> {
  if (!deps.storage?.readLocalObject) {
    throw new AppError(ERROR_CODES.NOT_FOUND, 'Descarga local no disponible.');
  }

  const attachment = await withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const row = await reportsRepository.findAttachmentById(tx, attachmentId);
      if (row?.reportId !== reportId) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Adjunto no encontrado.');
      }
      return row;
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  const buffer = await deps.storage.readLocalObject(attachment.storageKey);
  return {
    buffer,
    mimeType: attachment.mimeType,
    filename: attachment.originalFilename,
  };
}
