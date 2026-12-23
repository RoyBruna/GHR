import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  type GhrDatabase,
  settingsRepository,
  shiftHistory,
  shifts,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import { ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  authenticateSessionUseCase,
  type CoreDeps,
  createShiftUseCase,
  deleteShiftUseCase,
  duplicateRosterWeekUseCase,
  exportRosterCsvUseCase,
  exportRosterPdfUseCase,
  getHotelSettingsUseCase,
  getShiftHistoryUseCase,
  hashPassword,
  listShiftsUseCase,
  loginUseCase,
  MemoryRateLimiter,
  updateHotelSettingsUseCase,
  updateShiftUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 2 Roster Integration (Overnight, Conflicts, OCC, History, RLS, Exports)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;

  let receptionAreaId: string;
  let kitchenAreaId: string;
  let ownerSessionToken: string;
  let managerSessionToken: string;
  let recEmp1Id: string;
  let recEmp1Token: string;
  let recEmp2Id: string;
  let kitchenEmpId: string;

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-roster',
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

    const passHash = await hashPassword('RosterSuite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Roster Test Hotel',
        address: 'Av. Test 200',
        maxGuestCapacity: 120,
        totalRooms: 60,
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
        email: 'owner@roster.local',
        fullName: 'Owner Roster',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });

      await usersRepository.create(tx, {
        email: 'manager@roster.local',
        fullName: 'Manager Recepción',
        role: 'MANAGER',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
        areaAssignments: [{ areaId: receptionAreaId, isAreaManager: true }],
      });

      const rec1 = await usersRepository.create(tx, {
        email: 'rec1@roster.local',
        fullName: 'Recepcionista Uno',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      const rec2 = await usersRepository.create(tx, {
        email: 'rec2@roster.local',
        fullName: 'Recepcionista Dos',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      const kitch = await usersRepository.create(tx, {
        email: 'cocina@roster.local',
        fullName: 'Cocinero Uno',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: kitchenAreaId,
      });

      recEmp1Id = rec1.user.id;
      recEmp2Id = rec2.user.id;
      kitchenEmpId = kitch.user.id;
    });

    ownerSessionToken = (
      await loginUseCase(
        deps,
        { email: 'owner@roster.local', password: 'RosterSuite!2026#Key', clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;

    managerSessionToken = (
      await loginUseCase(
        deps,
        { email: 'manager@roster.local', password: 'RosterSuite!2026#Key', clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;

    recEmp1Token = (
      await loginUseCase(
        deps,
        { email: 'rec1@roster.local', password: 'RosterSuite!2026#Key', clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('handles overnight 22:00-06:00 shifts, blocking overlap, rest override, OCC 409, and immutable shift_history', async () => {
    const ownerSession = (await authenticateSessionUseCase(deps, ownerSessionToken))!;

    const overnight = await createShiftUseCase(
      deps,
      ownerSession,
      {
        workDate: '2026-07-06',
        startTime: '22:00',
        endTime: '06:00',
        areaId: receptionAreaId,
        employeeId: recEmp1Id,
        status: 'SCHEDULED',
        notes: '=HYPERLINK("http://malicious.invalid")',
        overrideWarnings: false,
      },
      meta(),
    );

    expect(overnight.shift.crossesMidnight).toBe(true);
    expect(overnight.shift.startsAt).toBe('2026-07-07T01:00:00.000Z');
    expect(overnight.shift.endsAt).toBe('2026-07-07T09:00:00.000Z');

    // Listing Tuesday with carryover includes Monday's overnight shift flagged as carryover.
    const tuesdayList = await listShiftsUseCase(deps, ownerSession, {
      from: '2026-07-07',
      to: '2026-07-07',
      includeCarryover: true,
    });
    expect(tuesdayList.shifts.some((s) => s.id === overnight.shift.id && s.isCarryover)).toBe(true);

    // Physical overlap (Tuesday 05:00-13:00 overlaps 22:00-06:00) is strictly blocked even with overrideWarnings.
    await expect(
      createShiftUseCase(
        deps,
        ownerSession,
        {
          workDate: '2026-07-07',
          startTime: '05:00',
          endTime: '13:00',
          areaId: receptionAreaId,
          employeeId: recEmp1Id,
          status: 'SCHEDULED',
          overrideWarnings: true,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });

    // Rest violation (Tuesday 14:00-22:00 -> 8h rest < 12h) requires explicit override.
    await expect(
      createShiftUseCase(
        deps,
        ownerSession,
        {
          workDate: '2026-07-07',
          startTime: '14:00',
          endTime: '22:00',
          areaId: receptionAreaId,
          employeeId: recEmp1Id,
          status: 'SCHEDULED',
          overrideWarnings: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });

    const withOverride = await createShiftUseCase(
      deps,
      ownerSession,
      {
        workDate: '2026-07-07',
        startTime: '14:00',
        endTime: '22:00',
        areaId: receptionAreaId,
        employeeId: recEmp1Id,
        status: 'SCHEDULED',
        overrideWarnings: true,
        overrideReason: 'Cobertura emergencia check-in',
      },
      meta(),
    );
    expect(withOverride.warnings.map((w) => w.code)).toContain('MIN_REST_VIOLATION');

    // Reassign shift to recEmp2 -> records REASSIGNED history & increments version.
    const reassigned = await updateShiftUseCase(
      deps,
      ownerSession,
      withOverride.shift.id,
      {
        employeeId: recEmp2Id,
        expectedVersion: withOverride.shift.version,
        overrideWarnings: false,
        changeReason: 'Reasignado a colega de recepción',
      },
      meta(),
    );
    expect(reassigned.shift.version).toBe(2);
    expect(reassigned.shift.employeeId).toBe(recEmp2Id);

    // Concurrent edit with stale expectedVersion fails with 409 VERSION_CONFLICT.
    await expect(
      updateShiftUseCase(
        deps,
        ownerSession,
        withOverride.shift.id,
        {
          status: 'CONFIRMED',
          expectedVersion: 1,
          overrideWarnings: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.VERSION_CONFLICT, statusCode: 409 });

    const history = await getShiftHistoryUseCase(deps, ownerSession, withOverride.shift.id);
    expect(history).toHaveLength(2);
    expect(history[0]?.changeType).toBe('REASSIGNED');
    expect(history[0]?.snapshot.employeeId).toBe(recEmp2Id);
    expect(history[1]?.changeType).toBe('CREATED');
    expect(history[1]?.snapshot.employeeId).toBe(recEmp1Id);

    // shift_history is immutable at PostgreSQL engine level.
    await expect(
      withAuthContext(
        db,
        ownerSession.actor,
        (tx) =>
          tx
            .update(shiftHistory)
            .set({ reason: 'TAMPERED' })
            .where(eq(shiftHistory.id, history[0]!.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();

    await expect(
      withAuthContext(
        db,
        ownerSession.actor,
        (tx) => tx.delete(shiftHistory).where(eq(shiftHistory.id, history[0]!.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();

    // Soft-delete preserves history with DELETED snapshot.
    await deleteShiftUseCase(
      deps,
      ownerSession,
      withOverride.shift.id,
      { expectedVersion: reassigned.shift.version, reason: 'Cancelado' },
      meta(),
    );
    const historyAfterDelete = await getShiftHistoryUseCase(
      deps,
      ownerSession,
      withOverride.shift.id,
    );
    expect(historyAfterDelete[0]?.changeType).toBe('DELETED');
  });

  it('duplicates a week preserving local times and aborts atomically on target overlap', async () => {
    const ownerSession = (await authenticateSessionUseCase(deps, ownerSessionToken))!;

    await createShiftUseCase(
      deps,
      ownerSession,
      {
        workDate: '2026-07-08',
        startTime: '06:00',
        endTime: '14:00',
        areaId: kitchenAreaId,
        employeeId: kitchenEmpId,
        status: 'CONFIRMED',
        overrideWarnings: false,
      },
      meta(),
    );

    const duplicated = await duplicateRosterWeekUseCase(
      deps,
      ownerSession,
      {
        sourceWeekStart: '2026-07-06',
        targetWeekStart: '2026-07-13',
        overrideWarnings: false,
      },
      meta(),
    );
    expect(duplicated.createdCount).toBe(2);
    expect(duplicated.shifts.some((s) => s.workDate === '2026-07-13' && s.crossesMidnight)).toBe(
      true,
    );
    expect(
      duplicated.shifts.some((s) => s.workDate === '2026-07-15' && s.areaId === kitchenAreaId),
    ).toBe(true);

    // Repeating duplication into the already populated target week fails atomically with OVERLAP.
    await expect(
      duplicateRosterWeekUseCase(
        deps,
        ownerSession,
        {
          sourceWeekStart: '2026-07-06',
          targetWeekStart: '2026-07-13',
          overrideWarnings: true,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });
  });

  it('enforces RBAC + PostgreSQL RLS visibility and exports safe CSV/PDF', async () => {
    const ownerSession = (await authenticateSessionUseCase(deps, ownerSessionToken))!;
    const managerSession = (await authenticateSessionUseCase(deps, managerSessionToken))!;
    const rec1Session = (await authenticateSessionUseCase(deps, recEmp1Token))!;

    // Add a shift for colleague recEmp2 in Reception on 2026-07-09.
    await createShiftUseCase(
      deps,
      ownerSession,
      {
        workDate: '2026-07-09',
        startTime: '08:00',
        endTime: '16:00',
        areaId: receptionAreaId,
        employeeId: recEmp2Id,
        status: 'SCHEDULED',
        overrideWarnings: false,
      },
      meta(),
    );

    // EMPLOYEE cannot create shifts.
    await expect(
      createShiftUseCase(
        deps,
        rec1Session,
        {
          workDate: '2026-07-10',
          startTime: '08:00',
          endTime: '16:00',
          areaId: receptionAreaId,
          employeeId: recEmp1Id,
          status: 'SCHEDULED',
          overrideWarnings: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // With allowEmployeeAreaRosterView = false, rec1 only sees own shifts via API AND direct RLS SQL.
    const rec1OwnOnly = await listShiftsUseCase(deps, rec1Session, {
      from: '2026-07-06',
      to: '2026-07-12',
      includeCarryover: false,
    });
    expect(rec1OwnOnly.shifts.every((s) => s.employeeId === recEmp1Id)).toBe(true);

    const rlsStrictRows = await withAuthContext(
      db,
      rec1Session.actor,
      (tx) => tx.select().from(shifts),
      { enforceAppRole: true },
    );
    expect(rlsStrictRows.every((row) => row.employeeId === recEmp1Id)).toBe(true);

    // Enable allowEmployeeAreaRosterView -> rec1 now sees Reception colleague shifts, still 0 Kitchen shifts.
    const currentSettings = await getHotelSettingsUseCase(deps, ownerSession);
    await updateHotelSettingsUseCase(
      deps,
      ownerSession,
      {
        name: currentSettings.name,
        address: currentSettings.address,
        maxGuestCapacity: currentSettings.maxGuestCapacity,
        totalRooms: currentSettings.totalRooms,
        timezone: currentSettings.timezone,
        dateFormat: currentSettings.dateFormat,
        currencyCode: currentSettings.currencyCode,
        allowEmployeeAreaRosterView: true,
        maxWeeklyHours: currentSettings.maxWeeklyHours,
        minRestHoursBetweenShifts: currentSettings.minRestHoursBetweenShifts,
        maxConsecutiveWorkDays: currentSettings.maxConsecutiveWorkDays,
        guestDataRetentionDays: currentSettings.guestDataRetentionDays,
        expectedVersion: currentSettings.version,
      },
      meta(),
    );

    const rec1AreaView = await listShiftsUseCase(deps, rec1Session, {
      from: '2026-07-06',
      to: '2026-07-12',
      includeCarryover: false,
    });
    expect(rec1AreaView.shifts.some((s) => s.employeeId === recEmp2Id)).toBe(true);
    expect(rec1AreaView.shifts.some((s) => s.areaId === kitchenAreaId)).toBe(false);

    // MANAGER of Reception sees Reception shifts only, never Kitchen shifts.
    const managerView = await listShiftsUseCase(deps, managerSession, {
      from: '2026-07-06',
      to: '2026-07-12',
      includeCarryover: false,
    });
    expect(managerView.shifts.length).toBeGreaterThan(0);
    expect(managerView.shifts.every((s) => s.areaId === receptionAreaId)).toBe(true);

    // CSV export neutralizes formula injection in shift notes and respects filters.
    const csv = await exportRosterCsvUseCase(
      deps,
      ownerSession,
      { format: 'csv', from: '2026-07-06', to: '2026-07-12', areaId: receptionAreaId },
      meta(),
    );
    expect(csv.content.startsWith('\uFEFF')).toBe(true);
    expect(csv.content).toContain("'=HYPERLINK(");
    expect(csv.content).not.toContain('Cocina');

    // PDF export produces a valid PDF binary.
    const pdf = await exportRosterPdfUseCase(
      deps,
      ownerSession,
      { format: 'pdf', from: '2026-07-06', to: '2026-07-12' },
      meta(),
    );
    const header = Buffer.from(pdf.bytes.slice(0, 5)).toString('ascii');
    expect(header).toBe('%PDF-');
    expect(pdf.bytes.byteLength).toBeGreaterThan(1000);
  });
});
