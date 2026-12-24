import type {
  AllowedImageMimeType,
  ChecklistTemplateDto,
  PaginatedResult,
  ShiftReportDetailDto,
  ShiftReportDto,
  UpsertChecklistTemplateInput,
} from '@ghr/shared';
import { AppError, ERROR_CODES, formatShiftLocalTimes, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import {
  checklistTemplateItems,
  checklistTemplates,
  type ChecklistSnapshotItemJson,
  shiftReportAmendments,
  shiftReportAttachments,
  shiftReports,
  shifts,
  users,
  workAreas,
} from '../schema/tables';

export interface ReportListFilters {
  page: number;
  pageSize: number;
  from?: string;
  to?: string;
  areaId?: string;
  allowedAreaIds?: string[];
  employeeId?: string;
  requiresFollowUp?: boolean;
  unresolvedOnly?: boolean;
}

async function hydrateTemplates(
  db: DbExecutor,
  rows: (typeof checklistTemplates.$inferSelect)[],
): Promise<ChecklistTemplateDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const templateIds = rows.map((r) => r.id);
  const areaIds = Array.from(new Set(rows.map((r) => r.areaId)));

  const [itemRows, areaRows] = await Promise.all([
    db
      .select()
      .from(checklistTemplateItems)
      .where(inArray(checklistTemplateItems.templateId, templateIds))
      .orderBy(asc(checklistTemplateItems.sortOrder), asc(checklistTemplateItems.label)),
    db
      .select({ id: workAreas.id, code: workAreas.code, name: workAreas.name })
      .from(workAreas)
      .where(inArray(workAreas.id, areaIds)),
  ]);

  const areaMap = new Map(areaRows.map((a) => [a.id, a]));
  const itemsByTemplate = new Map<string, ChecklistTemplateDto['items']>();
  for (const item of itemRows) {
    const list = itemsByTemplate.get(item.templateId) ?? [];
    list.push({
      id: item.id,
      label: item.label,
      isRequired: item.isRequired,
      sortOrder: item.sortOrder,
      isActive: item.isActive,
    });
    itemsByTemplate.set(item.templateId, list);
  }

  return rows.map((tpl) => {
    const area = areaMap.get(tpl.areaId);
    return {
      id: tpl.id,
      areaId: tpl.areaId,
      areaCode: area?.code ?? '',
      areaName: area?.name ?? 'Área',
      name: tpl.name,
      description: tpl.description,
      isActive: tpl.isActive,
      version: tpl.version,
      items: itemsByTemplate.get(tpl.id) ?? [],
      updatedAt: tpl.updatedAt.toISOString(),
    };
  });
}

async function hydrateReportRows(
  db: DbExecutor,
  rows: (typeof shiftReports.$inferSelect)[],
  timeZone: string,
): Promise<ShiftReportDto[]> {
  if (rows.length === 0) {
    return [];
  }

  const reportIds = rows.map((r) => r.id);
  const shiftIds = Array.from(new Set(rows.map((r) => r.shiftId)));
  const areaIds = Array.from(new Set(rows.map((r) => r.areaId)));
  const userIds = new Set<string>();
  for (const row of rows) {
    userIds.add(row.employeeId);
    if (row.followUpResolvedBy) userIds.add(row.followUpResolvedBy);
  }

  const [shiftRows, areaRows, userRows, attachmentCounts] = await Promise.all([
    db
      .select({
        id: shifts.id,
        workDate: shifts.workDate,
        startsAt: shifts.startsAt,
        endsAt: shifts.endsAt,
      })
      .from(shifts)
      .where(inArray(shifts.id, shiftIds)),
    db
      .select({ id: workAreas.id, name: workAreas.name, colorHex: workAreas.colorHex })
      .from(workAreas)
      .where(inArray(workAreas.id, areaIds)),
    db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(inArray(users.id, Array.from(userIds))),
    db
      .select({ reportId: shiftReportAttachments.reportId, value: count() })
      .from(shiftReportAttachments)
      .where(inArray(shiftReportAttachments.reportId, reportIds))
      .groupBy(shiftReportAttachments.reportId),
  ]);

  const shiftMap = new Map(shiftRows.map((s) => [s.id, s]));
  const areaMap = new Map(areaRows.map((a) => [a.id, a]));
  const userMap = new Map(userRows.map((u) => [u.id, u.fullName]));
  const attCountMap = new Map(attachmentCounts.map((c) => [c.reportId, c.value]));

  return rows.map((row) => {
    const shift = shiftMap.get(row.shiftId);
    const local = shift
      ? formatShiftLocalTimes(shift.startsAt, shift.endsAt, timeZone)
      : {
          workDate: '1970-01-01',
          startTime: '00:00',
          endTime: '00:00',
          crossesMidnight: false,
        };
    const area = areaMap.get(row.areaId);
    const snapshot = Array.isArray(row.checklistSnapshot) ? row.checklistSnapshot : [];
    const completed = snapshot.filter((item) => item.checked).length;

    return {
      id: row.id,
      shiftId: row.shiftId,
      workDate: shift?.workDate ?? local.workDate,
      localStartTime: local.startTime,
      localEndTime: local.endTime,
      crossesMidnight: local.crossesMidnight,
      employeeId: row.employeeId,
      employeeName: userMap.get(row.employeeId) ?? 'Usuario',
      areaId: row.areaId,
      areaName: area?.name ?? 'Área',
      areaColorHex: area?.colorHex.trim() ?? '#1E3A5F',
      templateId: row.templateId,
      checklistCompletedCount: completed,
      checklistTotalCount: snapshot.length,
      summary: row.summary,
      observations: row.observations,
      requiresFollowUp: row.requiresFollowUp,
      followUpResolvedAt: row.followUpResolvedAt ? row.followUpResolvedAt.toISOString() : null,
      followUpResolvedByName: row.followUpResolvedBy
        ? (userMap.get(row.followUpResolvedBy) ?? 'Usuario')
        : null,
      followUpResolutionNote: row.followUpResolutionNote,
      isAmended: row.isAmended,
      attachmentCount: attCountMap.get(row.id) ?? 0,
      submittedAt: row.submittedAt.toISOString(),
    };
  });
}

export const reportsRepository = {
  async listChecklistTemplates(
    db: DbExecutor,
    includeInactive = false,
  ): Promise<ChecklistTemplateDto[]> {
    const rows = includeInactive
      ? await db
          .select()
          .from(checklistTemplates)
          .where(isNull(checklistTemplates.deletedAt))
          .orderBy(desc(checklistTemplates.isActive), asc(checklistTemplates.name))
      : await db
          .select()
          .from(checklistTemplates)
          .where(and(eq(checklistTemplates.isActive, true), isNull(checklistTemplates.deletedAt)))
          .orderBy(asc(checklistTemplates.name));

    return hydrateTemplates(db, rows);
  },

  async findActiveChecklistTemplateByArea(
    db: DbExecutor,
    areaId: string,
  ): Promise<ChecklistTemplateDto | null> {
    const [row] = await db
      .select()
      .from(checklistTemplates)
      .where(
        and(
          eq(checklistTemplates.areaId, areaId),
          eq(checklistTemplates.isActive, true),
          isNull(checklistTemplates.deletedAt),
        ),
      )
      .limit(1);

    if (!row) return null;
    const [hydrated] = await hydrateTemplates(db, [row]);
    return hydrated ?? null;
  },

  async replaceAreaChecklistTemplate(
    db: DbExecutor,
    areaId: string,
    input: UpsertChecklistTemplateInput,
  ): Promise<ChecklistTemplateDto> {
    const [previous] = await db
      .select({ id: checklistTemplates.id, version: checklistTemplates.version })
      .from(checklistTemplates)
      .where(
        and(
          eq(checklistTemplates.areaId, areaId),
          eq(checklistTemplates.isActive, true),
          isNull(checklistTemplates.deletedAt),
        ),
      )
      .limit(1);

    // Deactivate prior template instead of mutating it so historical report FKs remain valid.
    if (previous) {
      await db
        .update(checklistTemplates)
        .set({ isActive: false, updatedAt: new Date() })
        .where(eq(checklistTemplates.id, previous.id));
    }

    const templateId = generateUuidV7();
    const nextVersion = (previous?.version ?? 0) + 1;
    const [created] = await db
      .insert(checklistTemplates)
      .values({
        id: templateId,
        areaId,
        name: input.name,
        description: input.description ?? null,
        isActive: true,
        version: nextVersion,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo guardar la plantilla.');
    }

    await db.insert(checklistTemplateItems).values(
      input.items.map((item, idx) => ({
        id: generateUuidV7(),
        templateId,
        label: item.label,
        isRequired: item.isRequired,
        sortOrder: item.sortOrder >= 0 ? item.sortOrder : idx,
        isActive: true,
      })),
    );

    const [hydrated] = await hydrateTemplates(db, [created]);
    if (!hydrated) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la plantilla creada.');
    }
    return hydrated;
  },

  async createReport(
    db: DbExecutor,
    input: {
      shiftId: string;
      employeeId: string;
      areaId: string;
      templateId: string | null;
      checklistSnapshot: ChecklistSnapshotItemJson[];
      summary: string;
      observations: string | null;
      requiresFollowUp: boolean;
    },
  ): Promise<typeof shiftReports.$inferSelect> {
    const [created] = await db
      .insert(shiftReports)
      .values({
        id: generateUuidV7(),
        shiftId: input.shiftId,
        employeeId: input.employeeId,
        areaId: input.areaId,
        templateId: input.templateId,
        checklistSnapshot: input.checklistSnapshot,
        summary: input.summary,
        observations: input.observations,
        requiresFollowUp: input.requiresFollowUp,
        submittedAt: new Date(),
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar el reporte de turno.');
    }
    return created;
  },

  async findReportById(
    db: DbExecutor,
    id: string,
  ): Promise<typeof shiftReports.$inferSelect | null> {
    const [row] = await db.select().from(shiftReports).where(eq(shiftReports.id, id)).limit(1);
    return row ?? null;
  },

  async findReportByShiftId(
    db: DbExecutor,
    shiftId: string,
  ): Promise<typeof shiftReports.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(shiftReports)
      .where(eq(shiftReports.shiftId, shiftId))
      .limit(1);
    return row ?? null;
  },

  async listReportedShiftIds(db: DbExecutor, shiftIds: string[]): Promise<Set<string>> {
    if (shiftIds.length === 0) return new Set();
    const rows = await db
      .select({ shiftId: shiftReports.shiftId })
      .from(shiftReports)
      .where(inArray(shiftReports.shiftId, shiftIds));
    return new Set(rows.map((r) => r.shiftId));
  },

  async findHydratedReportDetail(
    db: DbExecutor,
    id: string,
    timeZone: string,
  ): Promise<ShiftReportDetailDto | null> {
    const row = await this.findReportById(db, id);
    if (!row) return null;

    const [base] = await hydrateReportRows(db, [row], timeZone);
    if (!base) return null;

    const [attachmentRows, amendmentRows] = await Promise.all([
      db
        .select()
        .from(shiftReportAttachments)
        .where(eq(shiftReportAttachments.reportId, id))
        .orderBy(asc(shiftReportAttachments.createdAt)),
      db
        .select({
          amendment: shiftReportAmendments,
          actorName: users.fullName,
        })
        .from(shiftReportAmendments)
        .leftJoin(users, eq(shiftReportAmendments.amendedBy, users.id))
        .where(eq(shiftReportAmendments.reportId, id))
        .orderBy(desc(shiftReportAmendments.createdAt)),
    ]);

    return {
      ...base,
      checklistSnapshot: Array.isArray(row.checklistSnapshot) ? row.checklistSnapshot : [],
      attachments: attachmentRows.map((a) => ({
        id: a.id,
        reportId: a.reportId,
        originalFilename: a.originalFilename,
        mimeType: a.mimeType as AllowedImageMimeType,
        sizeBytes: a.sizeBytes,
        createdAt: a.createdAt.toISOString(),
      })),
      amendments: amendmentRows.map((entry) => ({
        id: entry.amendment.id,
        reportId: entry.amendment.reportId,
        amendedById: entry.amendment.amendedBy,
        amendedByName: entry.actorName ?? null,
        reason: entry.amendment.reason,
        changes: entry.amendment.changes,
        createdAt: entry.amendment.createdAt.toISOString(),
      })),
    };
  },

  async listReports(
    db: DbExecutor,
    filters: ReportListFilters,
    timeZone: string,
  ): Promise<PaginatedResult<ShiftReportDto>> {
    const conditions = [];

    if (filters.areaId) {
      conditions.push(eq(shiftReports.areaId, filters.areaId));
    }
    if (filters.allowedAreaIds) {
      if (filters.allowedAreaIds.length === 0) {
        return {
          items: [],
          pagination: {
            page: filters.page,
            pageSize: filters.pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }
      conditions.push(inArray(shiftReports.areaId, filters.allowedAreaIds));
    }
    if (filters.employeeId) {
      conditions.push(eq(shiftReports.employeeId, filters.employeeId));
    }
    if (filters.requiresFollowUp !== undefined) {
      conditions.push(eq(shiftReports.requiresFollowUp, filters.requiresFollowUp));
    }
    if (filters.unresolvedOnly) {
      conditions.push(
        and(eq(shiftReports.requiresFollowUp, true), isNull(shiftReports.followUpResolvedAt)),
      );
    }
    if (filters.from || filters.to) {
      const shiftConds = [];
      if (filters.from) shiftConds.push(gte(shifts.workDate, filters.from));
      if (filters.to) shiftConds.push(lte(shifts.workDate, filters.to));
      const matchingShifts = await db
        .select({ id: shifts.id })
        .from(shifts)
        .where(and(...shiftConds));
      if (matchingShifts.length === 0) {
        return {
          items: [],
          pagination: {
            page: filters.page,
            pageSize: filters.pageSize,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }
      conditions.push(
        inArray(
          shiftReports.shiftId,
          matchingShifts.map((s) => s.id),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await db.select({ value: count() }).from(shiftReports).where(whereClause);
    const totalItems = totalRow?.value ?? 0;
    const offset = (filters.page - 1) * filters.pageSize;

    const rows = await db
      .select()
      .from(shiftReports)
      .where(whereClause)
      .orderBy(desc(shiftReports.submittedAt))
      .limit(filters.pageSize)
      .offset(offset);

    const items = await hydrateReportRows(db, rows, timeZone);

    return {
      items,
      pagination: {
        page: filters.page,
        pageSize: filters.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / filters.pageSize)),
      },
    };
  },

  async resolveFollowUp(
    db: DbExecutor,
    id: string,
    input: { resolvedBy: string; resolutionNote: string },
  ): Promise<typeof shiftReports.$inferSelect> {
    const now = new Date();
    const [updated] = await db
      .update(shiftReports)
      .set({
        followUpResolvedAt: now,
        followUpResolvedBy: input.resolvedBy,
        followUpResolutionNote: input.resolutionNote,
        updatedAt: now,
      })
      .where(
        and(
          eq(shiftReports.id, id),
          eq(shiftReports.requiresFollowUp, true),
          isNull(shiftReports.followUpResolvedAt),
        ),
      )
      .returning();

    if (!updated) {
      const existing = await this.findReportById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reporte no encontrado.');
      }
      if (!existing.requiresFollowUp) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'Este reporte no fue marcado con requerimiento de seguimiento.',
        );
      }
      throw new AppError(ERROR_CODES.CONFLICT, 'El seguimiento de este reporte ya fue resuelto.');
    }

    return updated;
  },

  async appendAmendment(
    db: DbExecutor,
    reportId: string,
    input: { amendedBy: string; reason: string; changes: Record<string, unknown> },
  ): Promise<typeof shiftReportAmendments.$inferSelect> {
    const [created] = await db
      .insert(shiftReportAmendments)
      .values({
        id: generateUuidV7(),
        reportId,
        amendedBy: input.amendedBy,
        reason: input.reason,
        changes: input.changes,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar la enmienda.');
    }

    await db
      .update(shiftReports)
      .set({ isAmended: true, updatedAt: sql`now()` })
      .where(eq(shiftReports.id, reportId));

    return created;
  },

  async countAttachments(db: DbExecutor, reportId: string): Promise<number> {
    const [row] = await db
      .select({ value: count() })
      .from(shiftReportAttachments)
      .where(eq(shiftReportAttachments.reportId, reportId));
    return row?.value ?? 0;
  },

  async addAttachment(
    db: DbExecutor,
    input: {
      reportId: string;
      storageKey: string;
      originalFilename: string;
      mimeType: AllowedImageMimeType;
      sizeBytes: number;
      sha256Hash: string;
      uploadedBy: string;
    },
  ): Promise<typeof shiftReportAttachments.$inferSelect> {
    const [created] = await db
      .insert(shiftReportAttachments)
      .values({
        id: generateUuidV7(),
        reportId: input.reportId,
        storageKey: input.storageKey,
        originalFilename: input.originalFilename,
        mimeType: input.mimeType,
        sizeBytes: input.sizeBytes,
        sha256Hash: input.sha256Hash,
        uploadedBy: input.uploadedBy,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo guardar el adjunto.');
    }
    return created;
  },

  async findAttachmentById(
    db: DbExecutor,
    attachmentId: string,
  ): Promise<typeof shiftReportAttachments.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(shiftReportAttachments)
      .where(eq(shiftReportAttachments.id, attachmentId))
      .limit(1);
    return row ?? null;
  },

  async countOpenFollowUps(db: DbExecutor, allowedAreaIds?: string[]): Promise<number> {
    const conditions = [
      eq(shiftReports.requiresFollowUp, true),
      isNull(shiftReports.followUpResolvedAt),
    ];
    if (allowedAreaIds) {
      if (allowedAreaIds.length === 0) {
        return 0;
      }
      conditions.push(inArray(shiftReports.areaId, allowedAreaIds));
    }
    const [row] = await db
      .select({ value: count() })
      .from(shiftReports)
      .where(and(...conditions));
    return row?.value ?? 0;
  },
};
