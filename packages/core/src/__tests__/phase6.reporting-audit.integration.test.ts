import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import { type GhrDatabase, settingsRepository, usersRepository, withSystemContext } from '@ghr/db';
import {
  ERROR_CODES,
  generateUuidV7,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  authenticateSessionUseCase,
  checkInReservationUseCase,
  clearHotReadsCache,
  type CoreDeps,
  createGuestUseCase,
  createReservationUseCase,
  createRoomUseCase,
  createShiftRequestUseCase,
  createShiftUseCase,
  createWorkAreaUseCase,
  exportAuditLogsCsvUseCase,
  exportDailyGuestsCsvUseCase,
  exportDailyGuestsPdfUseCase,
  exportHistoricalOccupancyCsvUseCase,
  exportHistoricalOccupancyPdfUseCase,
  exportWorkedHoursCsvUseCase,
  exportWorkedHoursPdfUseCase,
  getAuditFilterOptionsUseCase,
  getEmployeeDashboardUseCase,
  getHotelSettingsUseCase,
  getOwnerDashboardUseCase,
  getWorkedHoursReportUseCase,
  hashPassword,
  listAuditLogsUseCase,
  listChecklistTemplatesUseCase,
  listWorkAreasUseCase,
  loginUseCase,
  MemoryRateLimiter,
  submitShiftReportUseCase,
  updateHotelSettingsUseCase,
  upsertChecklistTemplateUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 6 Reporting, Exports, Audit Viewer, Dashboards & Cache Integration', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;

  let receptionAreaId: string;
  let ownerToken: string;
  let managerToken: string;
  let employeeId: string;
  let employeeToken: string;
  let room101Id: string;

  const tz = 'America/Argentina/Buenos_Aires';
  const today = getTodayDateOnlyInTimeZone(tz);
  const plus2 = shiftDateOnly(today, 2);

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-phase6',
  });

  beforeAll(async () => {
    pgLite = new PGlite({ extensions: { btree_gist } });
    const pgliteDb = drizzle(pgLite, { schema });
    await migrate(pgliteDb, { migrationsFolder });
    db = pgliteDb;

    deps = {
      db,
      rateLimiter: new MemoryRateLimiter(),
      enforceAppRole: true,
    };

    const passHash = await hashPassword('Phase6Suite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Analytics Hotel',
        address: 'Av. Analytics 600',
        maxGuestCapacity: 20,
        totalRooms: 10,
        timezone: tz,
        currencyCode: 'ARS',
      });

      const reception = await settingsRepository.createWorkArea(tx, {
        code: 'RECEPTION',
        name: 'Recepción',
        colorHex: '#1E3A5F',
        isFrontDesk: true,
        displayOrder: 1,
      });
      receptionAreaId = reception.id;

      await usersRepository.create(tx, {
        email: 'owner@p6.local',
        fullName: 'Roy Bruna',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });
      await usersRepository.create(tx, {
        email: 'manager@p6.local',
        fullName: 'Manager P6',
        role: 'MANAGER',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
        areaAssignments: [{ areaId: receptionAreaId, isAreaManager: true }],
      });
      const emp = await usersRepository.create(tx, {
        email: 'emp@p6.local',
        fullName: 'Sofía Recepción',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      employeeId = emp.user.id;
    });

    const login = async (email: string) =>
      (
        await loginUseCase(
          deps,
          { email, password: 'Phase6Suite!2026#Key', clientType: 'WEB' },
          meta(),
        )
      ).sessionToken;

    ownerToken = await login('owner@p6.local');
    managerToken = await login('manager@p6.local');
    employeeToken = await login('emp@p6.local');

    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    room101Id = (
      await createRoomUseCase(
        deps,
        owner,
        {
          roomNumber: '101',
          floorOrWing: 'Piso 1',
          roomType: 'DOUBLE',
          maxCapacity: 2,
          status: 'AVAILABLE',
        },
        meta(),
      )
    ).id;
  });

  afterAll(async () => {
    clearHotReadsCache(db);
    await pgLite.close();
  });

  it('splits overnight worked hours across calendar month boundary, excludes ABSENT, and rejects >90d', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;

    await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2024-12-31',
        startTime: '22:00',
        endTime: '06:00',
        areaId: receptionAreaId,
        employeeId,
        status: 'CONFIRMED',
        overrideWarnings: true,
      },
      meta(),
    );
    await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2024-12-30',
        startTime: '08:00',
        endTime: '16:00',
        areaId: receptionAreaId,
        employeeId,
        status: 'CONFIRMED',
        overrideWarnings: true,
      },
      meta(),
    );
    await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2024-12-28',
        startTime: '08:00',
        endTime: '16:00',
        areaId: receptionAreaId,
        employeeId,
        status: 'ABSENT',
        overrideWarnings: true,
      },
      meta(),
    );

    const decReport = await getWorkedHoursReportUseCase(deps, owner, {
      from: '2024-12-01',
      to: '2024-12-31',
    });
    expect(decReport.totals.totalShifts).toBe(2);
    expect(decReport.totals.dayHours).toBe(8);
    expect(decReport.totals.nightHours).toBe(2);
    expect(decReport.totals.totalHours).toBe(10);

    const janReport = await getWorkedHoursReportUseCase(deps, owner, {
      from: '2025-01-01',
      to: '2025-01-31',
    });
    expect(janReport.totals.totalShifts).toBe(1);
    expect(janReport.totals.dayHours).toBe(0);
    expect(janReport.totals.nightHours).toBe(6);
    expect(janReport.totals.totalHours).toBe(6);

    await expect(
      getWorkedHoursReportUseCase(deps, owner, { from: '2024-01-01', to: '2024-05-01' }),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });
  });

  it('prevents CSV formula injection and generates valid PDF documents for all operational reports', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;

    const maliciousGuest = await createGuestUseCase(
      deps,
      owner,
      {
        fullName: "=CMD|' /C calc'!A0",
        documentType: 'DNI',
        documentNumber: '30999888',
        nationality: 'AR',
        notes: '+SUM(A1:A2)',
      },
      meta(),
    );
    const res = await createReservationUseCase(
      deps,
      owner,
      {
        guestId: maliciousGuest.id,
        roomId: room101Id,
        checkInDate: today,
        checkOutDate: plus2,
        guestsCount: 2,
        paymentMethod: 'TRANSFER',
        totalAmountCents: 20_000_000,
        initialPaymentCents: 5_000_000,
      },
      meta(),
    );
    await checkInReservationUseCase(deps, owner, res.id, { expectedVersion: res.version }, meta());

    const dailyCsv = await exportDailyGuestsCsvUseCase(deps, owner, today, meta());
    expect(dailyCsv.content.startsWith('\uFEFF')).toBe(true);
    expect(dailyCsv.content).toContain(`,'=CMD|' /C calc'!A0,`);

    const occCsv = await exportHistoricalOccupancyCsvUseCase(deps, owner, today, plus2, meta());
    expect(occCsv.content.startsWith('\uFEFF')).toBe(true);

    const hrsCsv = await exportWorkedHoursCsvUseCase(
      deps,
      owner,
      { from: '2024-12-01', to: '2024-12-31' },
      meta(),
    );
    expect(hrsCsv.content.startsWith('\uFEFF')).toBe(true);

    const auditCsv = await exportAuditLogsCsvUseCase(deps, owner, {}, meta());
    expect(auditCsv.content.startsWith('\uFEFF')).toBe(true);

    const dailyPdf = await exportDailyGuestsPdfUseCase(deps, owner, today, meta());
    const occPdf = await exportHistoricalOccupancyPdfUseCase(deps, owner, today, plus2, meta());
    const hrsPdf = await exportWorkedHoursPdfUseCase(
      deps,
      owner,
      { from: '2024-12-01', to: '2024-12-31' },
      meta(),
    );

    expect(Buffer.from(dailyPdf.bytes).subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(Buffer.from(occPdf.bytes).subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(Buffer.from(hrsPdf.bytes).subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  it('enforces OWNER-only access on audit viewer and global exports, and filters audit logs properly', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgr = (await authenticateSessionUseCase(deps, managerToken))!;
    const emp = (await authenticateSessionUseCase(deps, employeeToken))!;

    await expect(listAuditLogsUseCase(deps, mgr, { page: 1, pageSize: 25 })).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
    await expect(listAuditLogsUseCase(deps, emp, { page: 1, pageSize: 25 })).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
    await expect(exportDailyGuestsCsvUseCase(deps, mgr, today, meta())).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
    await expect(
      getWorkedHoursReportUseCase(deps, emp, { from: today, to: today }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const filters = await getAuditFilterOptionsUseCase(deps, owner);
    expect(filters.actions).toContain('RESERVATION_CHECKED_IN');
    expect(filters.actions).toContain('OPERATIONAL_REPORT_EXPORTED');

    const filtered = await listAuditLogsUseCase(deps, owner, {
      page: 1,
      pageSize: 10,
      action: 'RESERVATION_CHECKED_IN',
    });
    expect(filtered.items.length).toBeGreaterThanOrEqual(1);
    expect(filtered.items.every((e) => e.action === 'RESERVATION_CHECKED_IN')).toBe(true);
  });

  it('serves consolidated Owner/Manager and Employee dashboards with accurate scoping', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgr = (await authenticateSessionUseCase(deps, managerToken))!;
    const emp = (await authenticateSessionUseCase(deps, employeeToken))!;

    // Create today shift with follow-up report + pending request for employee.
    const todayShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: today,
        startTime: '07:00',
        endTime: '15:00',
        areaId: receptionAreaId,
        employeeId,
        status: 'CONFIRMED',
        overrideWarnings: true,
      },
      meta(),
    );
    await submitShiftReportUseCase(
      deps,
      emp,
      {
        shiftId: todayShift.shift.id,
        checklistResponses: [],
        summary: 'Incidencia en lobby principal.',
        requiresFollowUp: true,
      },
      meta(),
    );

    const tomorrowShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: shiftDateOnly(today, 1),
        startTime: '07:00',
        endTime: '15:00',
        areaId: receptionAreaId,
        employeeId,
        status: 'SCHEDULED',
        overrideWarnings: true,
      },
      meta(),
    );
    await createShiftRequestUseCase(
      deps,
      emp,
      {
        type: 'PERSONAL_EVENT',
        startDate: shiftDateOnly(today, 5),
        endDate: shiftDateOnly(today, 5),
        reason: 'Trámite personal en horario matutino.',
      },
      meta(),
    );

    const ownerDash = await getOwnerDashboardUseCase(deps, owner);
    expect(ownerDash.occupancy.presentGuests).toBe(2);
    expect(ownerDash.occupancy.todayRevenueTotalCents).toBe(5_000_000);
    expect(ownerDash.operations.openFollowUpReportsCount).toBe(1);
    expect(ownerDash.operations.pendingRequestsCount).toBe(1);

    const mgrDash = await getOwnerDashboardUseCase(deps, mgr);
    expect(mgrDash.occupancy.todayRevenueTotalCents).toBeNull();
    expect(mgrDash.operations.openFollowUpReportsCount).toBe(1);

    const empDash = await getEmployeeDashboardUseCase(deps, emp);
    expect(empDash.pendingRequestsCount).toBe(1);
    expect(
      empDash.nextShift?.id === todayShift.shift.id ||
        empDash.nextShift?.id === tomorrowShift.shift.id,
    ).toBe(true);
  });

  it('invalidates hot-reads cache immediately after settings, area, and checklist mutations', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;

    const settings1 = await getHotelSettingsUseCase(deps, owner);
    expect(settings1.name).toBe('GHR Analytics Hotel');
    const updatedSettings = await updateHotelSettingsUseCase(
      deps,
      owner,
      {
        name: 'GHR Analytics Hotel Renamed',
        address: settings1.address,
        maxGuestCapacity: settings1.maxGuestCapacity,
        totalRooms: settings1.totalRooms,
        timezone: settings1.timezone,
        dateFormat: settings1.dateFormat,
        currencyCode: settings1.currencyCode,
        allowEmployeeAreaRosterView: settings1.allowEmployeeAreaRosterView,
        maxWeeklyHours: settings1.maxWeeklyHours,
        minRestHoursBetweenShifts: settings1.minRestHoursBetweenShifts,
        maxConsecutiveWorkDays: settings1.maxConsecutiveWorkDays,
        guestDataRetentionDays: settings1.guestDataRetentionDays,
        expectedVersion: settings1.version,
      },
      meta(),
    );
    expect(updatedSettings.name).toBe('GHR Analytics Hotel Renamed');
    const settings2 = await getHotelSettingsUseCase(deps, owner);
    expect(settings2.name).toBe('GHR Analytics Hotel Renamed');

    const areas1 = await listWorkAreasUseCase(deps, owner, false);
    expect(areas1).toHaveLength(1);
    await createWorkAreaUseCase(
      deps,
      owner,
      {
        code: 'SPA',
        name: 'Spa y Piscina',
        colorHex: '#0F766E',
        isFrontDesk: false,
        displayOrder: 2,
      },
      meta(),
    );
    const areas2 = await listWorkAreasUseCase(deps, owner, false);
    expect(areas2).toHaveLength(2);

    const tpls1 = await listChecklistTemplatesUseCase(deps, owner, false);
    expect(tpls1).toHaveLength(0);
    await upsertChecklistTemplateUseCase(
      deps,
      owner,
      receptionAreaId,
      {
        name: 'Checklist Recepción',
        items: [{ label: 'Caja cerrada', isRequired: true, sortOrder: 0 }],
      },
      meta(),
    );
    const tpls2 = await listChecklistTemplatesUseCase(deps, owner, false);
    expect(tpls2).toHaveLength(1);
  });
});
