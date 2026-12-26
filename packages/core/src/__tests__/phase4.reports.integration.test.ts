import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  type GhrDatabase,
  settingsRepository,
  shiftReportAmendments,
  shiftReports,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import { ERROR_CODES, generateUuidV7, getTodayDateOnlyInTimeZone } from '@ghr/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  amendShiftReportUseCase,
  authenticateSessionUseCase,
  type CoreDeps,
  createShiftUseCase,
  getReportAttachmentSignedUrlUseCase,
  hashPassword,
  listNotificationsUseCase,
  listShiftReportsUseCase,
  loginUseCase,
  MemoryRateLimiter,
  MemoryStorageProvider,
  resolveReportFollowUpUseCase,
  submitShiftReportUseCase,
  uploadReportAttachmentUseCase,
  upsertChecklistTemplateUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 4 Shift Reports Integration (Checklists, Immutability, Follow-up, Attachments, RLS)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;
  let storage: MemoryStorageProvider;

  let receptionAreaId: string;
  let kitchenAreaId: string;
  let ownerToken: string;
  let mgrRecToken: string;
  let recEmpId: string;
  let recEmpToken: string;
  let kitchenEmpId: string;
  let kitchenEmpToken: string;

  const today = getTodayDateOnlyInTimeZone('America/Argentina/Buenos_Aires');

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-reports',
  });

  beforeAll(async () => {
    pgLite = new PGlite({ extensions: { btree_gist } });
    const pgliteDb = drizzle(pgLite, { schema });
    await migrate(pgliteDb, { migrationsFolder });
    db = pgliteDb;
    storage = new MemoryStorageProvider();

    deps = {
      db,
      rateLimiter: new MemoryRateLimiter(),
      storage,
      enforceAppRole: true,
    };

    const passHash = await hashPassword('ReportsSuite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Reports Hotel',
        address: 'Av. Reports 400',
        maxGuestCapacity: 100,
        totalRooms: 50,
        timezone: 'America/Argentina/Buenos_Aires',
      });

      const reception = await settingsRepository.createWorkArea(tx, {
        code: 'RECEPTION',
        name: 'Recepción',
        colorHex: '#1E3A5F',
        isFrontDesk: true,
        displayOrder: 1,
      });
      const kitchen = await settingsRepository.createWorkArea(tx, {
        code: 'KITCHEN',
        name: 'Cocina',
        colorHex: '#B45309',
        isFrontDesk: false,
        displayOrder: 2,
      });
      receptionAreaId = reception.id;
      kitchenAreaId = kitchen.id;

      await usersRepository.create(tx, {
        email: 'owner@rep.local',
        fullName: 'Owner Rep',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });
      await usersRepository.create(tx, {
        email: 'mgr.rec@rep.local',
        fullName: 'Manager Rec',
        role: 'MANAGER',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
        areaAssignments: [{ areaId: receptionAreaId, isAreaManager: true }],
      });
      const rec = await usersRepository.create(tx, {
        email: 'rec@rep.local',
        fullName: 'Rec Emp',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      const kitch = await usersRepository.create(tx, {
        email: 'kitch@rep.local',
        fullName: 'Kitchen Emp',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: kitchenAreaId,
      });
      recEmpId = rec.user.id;
      kitchenEmpId = kitch.user.id;
    });

    const login = async (email: string) =>
      (
        await loginUseCase(
          deps,
          { email, password: 'ReportsSuite!2026#Key', clientType: 'WEB' },
          meta(),
        )
      ).sessionToken;

    ownerToken = await login('owner@rep.local');
    mgrRecToken = await login('mgr.rec@rep.local');
    recEmpToken = await login('rec@rep.local');
    kitchenEmpToken = await login('kitch@rep.local');
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('snapshots checklist immutably, notifies on follow-up, enforces DB immutability & step-up amendments', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgrRec = (await authenticateSessionUseCase(deps, mgrRecToken))!;
    const rec = (await authenticateSessionUseCase(deps, recEmpToken))!;

    const tplV1 = await upsertChecklistTemplateUseCase(
      deps,
      owner,
      receptionAreaId,
      {
        name: 'Cierre Recepción v1',
        items: [
          { label: 'Caja cerrada', isRequired: true, sortOrder: 0 },
          { label: 'Llaves controladas', isRequired: false, sortOrder: 1 },
        ],
      },
      meta(),
    );

    const recShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: today,
        startTime: '07:00',
        endTime: '15:00',
        areaId: receptionAreaId,
        employeeId: recEmpId,
        status: 'CONFIRMED',
        overrideWarnings: false,
      },
      meta(),
    );

    // Missing required checklist item is rejected (422).
    await expect(
      submitShiftReportUseCase(
        deps,
        rec,
        {
          shiftId: recShift.shift.id,
          checklistResponses: [{ itemId: tplV1.items[0]!.id, checked: false }],
          summary: 'Turno completado sin novedades.',
          requiresFollowUp: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });

    const idemKey = `rep-${generateUuidV7()}`;
    const submitted = await submitShiftReportUseCase(
      deps,
      rec,
      {
        shiftId: recShift.shift.id,
        checklistResponses: [
          { itemId: tplV1.items[0]!.id, checked: true, note: 'Caja OK' },
          { itemId: tplV1.items[1]!.id, checked: true },
        ],
        summary: 'Se detectó filtración menor en hall de entrada.',
        observations: 'Se colocó señalización preventiva.',
        requiresFollowUp: true,
      },
      meta(),
      idemKey,
    );
    expect(submitted.checklistSnapshot).toHaveLength(2);

    // Idempotent replay returns exact same report without duplicating.
    const replay = await submitShiftReportUseCase(
      deps,
      rec,
      {
        shiftId: recShift.shift.id,
        checklistResponses: [
          { itemId: tplV1.items[0]!.id, checked: true, note: 'Caja OK' },
          { itemId: tplV1.items[1]!.id, checked: true },
        ],
        summary: 'Se detectó filtración menor en hall de entrada.',
        observations: 'Se colocó señalización preventiva.',
        requiresFollowUp: true,
      },
      meta(),
      idemKey,
    );
    expect(replay.id).toBe(submitted.id);

    // Submitting a second report without the same idempotency key fails with 409.
    await expect(
      submitShiftReportUseCase(
        deps,
        rec,
        {
          shiftId: recShift.shift.id,
          checklistResponses: [{ itemId: tplV1.items[0]!.id, checked: true }],
          summary: 'Intento duplicado.',
          requiresFollowUp: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT, statusCode: 409 });

    // Editing template to v2 must NOT mutate the historical snapshot of submitted report.
    await upsertChecklistTemplateUseCase(
      deps,
      owner,
      receptionAreaId,
      {
        name: 'Cierre Recepción v2',
        items: [{ label: 'Nuevo ítem v2', isRequired: true, sortOrder: 0 }],
      },
      meta(),
    );
    const reloaded = await listShiftReportsUseCase(deps, owner, { page: 1, pageSize: 10 });
    expect(reloaded.items[0]?.checklistTotalCount).toBe(2);

    // Follow-up notification delivered to area MANAGER and OWNER.
    const mgrNotifs = await listNotificationsUseCase(deps, mgrRec, {
      page: 1,
      pageSize: 10,
      unreadOnly: true,
    });
    expect(
      mgrNotifs.items.some((n) => n.type === 'REPORT_FOLLOW_UP' && n.entityId === submitted.id),
    ).toBe(true);

    // EMPLOYEE cannot resolve follow-up.
    await expect(
      resolveReportFollowUpUseCase(
        deps,
        rec,
        submitted.id,
        { resolutionNote: 'Intento no autorizado.' },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // MANAGER of Reception resolves follow-up cleanly.
    const resolved = await resolveReportFollowUpUseCase(
      deps,
      mgrRec,
      submitted.id,
      { resolutionNote: 'Mantenimiento reparó la filtración el mismo día.' },
      meta(),
    );
    expect(resolved.followUpResolvedAt).not.toBeNull();

    // Database-level immutability: direct UPDATE of summary and DELETE must FAIL.
    await expect(
      withSystemContext(db, (tx) =>
        tx
          .update(shiftReports)
          .set({ summary: 'TAMPERED' })
          .where(eq(shiftReports.id, submitted.id)),
      ),
    ).rejects.toThrow();
    await expect(
      withSystemContext(db, (tx) =>
        tx.delete(shiftReports).where(eq(shiftReports.id, submitted.id)),
      ),
    ).rejects.toThrow();

    // OWNER amendment appends immutable record without altering original summary.
    const amended = await amendShiftReportUseCase(
      deps,
      owner,
      submitted.id,
      {
        reason: 'Aclaración administrativa sobre ubicación exacta.',
        changes: { summary: 'Filtración ubicada junto a puerta lateral este.' },
      },
      meta(),
    );
    expect(amended.isAmended).toBe(true);
    expect(amended.summary).toBe('Se detectó filtración menor en hall de entrada.');
    expect(amended.amendments).toHaveLength(1);

    await expect(
      withSystemContext(db, (tx) =>
        tx
          .update(shiftReportAmendments)
          .set({ reason: 'Tampered reason text' })
          .where(eq(shiftReportAmendments.id, amended.amendments[0]!.id)),
      ),
    ).rejects.toThrow();
  });

  it('sanitizes private attachments, rejects fake images, and isolates reports via PostgreSQL RLS', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgrRec = (await authenticateSessionUseCase(deps, mgrRecToken))!;
    const kitch = (await authenticateSessionUseCase(deps, kitchenEmpToken))!;

    const kitchenShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: today,
        startTime: '06:00',
        endTime: '14:00',
        areaId: kitchenAreaId,
        employeeId: kitchenEmpId,
        status: 'CONFIRMED',
        overrideWarnings: false,
      },
      meta(),
    );

    const kitchReport = await submitShiftReportUseCase(
      deps,
      kitch,
      {
        shiftId: kitchenShift.shift.id,
        checklistResponses: [],
        summary: 'Desayuno completado; heladera 2 requiere revisión.',
        requiresFollowUp: false,
      },
      meta(),
    );

    // Disguised SVG uploaded as .jpg must be rejected.
    await expect(
      uploadReportAttachmentUseCase(
        deps,
        kitch,
        kitchReport.id,
        {
          buffer: Buffer.from('<svg><script>alert(1)</script></svg>'),
          originalFilename: 'evidencia.jpg',
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });

    // Valid PNG is sanitized, stored privately, and signed URL is issued to owner/author.
    const validPng = await sharp({
      create: {
        width: 24,
        height: 24,
        channels: 4,
        background: { r: 20, g: 80, b: 120, alpha: 1 },
      },
    })
      .png()
      .toBuffer();

    const attachment = await uploadReportAttachmentUseCase(
      deps,
      kitch,
      kitchReport.id,
      { buffer: validPng, originalFilename: '../../heladera.png' },
      meta(),
    );
    expect(attachment.originalFilename).toBe('heladera.png');
    expect(storage.objects.size).toBe(1);

    const signed = await getReportAttachmentSignedUrlUseCase(
      deps,
      kitch,
      kitchReport.id,
      attachment.id,
    );
    expect(signed.url).toContain('exp=');

    // Reception MANAGER cannot see Kitchen report or download its attachment under RLS.
    const rlsMgrReports = await withAuthContext(
      db,
      mgrRec.actor,
      (tx) => tx.select().from(shiftReports),
      { enforceAppRole: true },
    );
    expect(rlsMgrReports.some((r) => r.id === kitchReport.id)).toBe(false);

    await expect(
      getReportAttachmentSignedUrlUseCase(deps, mgrRec, kitchReport.id, attachment.id),
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND });
  });
});
