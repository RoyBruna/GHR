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
  type CoreDeps,
  createGuestUseCase,
  createReservationUseCase,
  createRoomUseCase,
  createShiftUseCase,
  getReceptionTodayUseCase,
  hashPassword,
  listAuditLogsUseCase,
  loginUseCase,
  MemoryRateLimiter,
  refreshDesktopSessionUseCase,
  submitShiftReportUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 7 Desktop App Integration (Bearer Auth, Refresh Rotation, Reception Today)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;

  let receptionAreaId: string;
  let ownerToken: string;
  let frontToken: string;
  let frontRefresh: string;
  let kitchenWebToken: string;
  let frontUserId: string;

  const tz = 'America/Argentina/Buenos_Aires';
  const today = getTodayDateOnlyInTimeZone(tz);
  const yesterday = shiftDateOnly(today, -1);
  const tomorrow = shiftDateOnly(today, 1);

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'ghr-desktop-vitest',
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

    const passHash = await hashPassword('DesktopSuite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Desktop Hotel',
        address: 'Av. Desktop 700',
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
      const kitchen = await settingsRepository.createWorkArea(tx, {
        code: 'KITCHEN',
        name: 'Cocina',
        colorHex: '#B45309',
        isFrontDesk: false,
        displayOrder: 2,
      });
      receptionAreaId = reception.id;

      await usersRepository.create(tx, {
        email: 'owner@desk.local',
        fullName: 'Roy Bruna',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });
      const front = await usersRepository.create(tx, {
        email: 'front@desk.local',
        fullName: 'Recepcionista Día',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: reception.id,
      });
      frontUserId = front.user.id;
      await usersRepository.create(tx, {
        email: 'kitchen@desk.local',
        fullName: 'Cocinero',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: kitchen.id,
      });
    });

    const ownerLogin = await loginUseCase(
      deps,
      {
        email: 'owner@desk.local',
        password: 'DesktopSuite!2026#Key',
        clientType: 'DESKTOP',
        deviceName: 'PC Admin',
      },
      meta(),
    );
    ownerToken = ownerLogin.sessionToken;

    const frontLogin = await loginUseCase(
      deps,
      {
        email: 'front@desk.local',
        password: 'DesktopSuite!2026#Key',
        clientType: 'DESKTOP',
        deviceName: 'Recepción Principal',
      },
      meta(),
    );
    frontToken = frontLogin.sessionToken;
    frontRefresh = frontLogin.refreshToken!;

    const kitchenWeb = await loginUseCase(
      deps,
      { email: 'kitchen@desk.local', password: 'DesktopSuite!2026#Key', clientType: 'WEB' },
      meta(),
    );
    kitchenWebToken = kitchenWeb.sessionToken;
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('denies DESKTOP login and Reception Today endpoint to non-front-desk employees', async () => {
    await expect(
      loginUseCase(
        deps,
        {
          email: 'kitchen@desk.local',
          password: 'DesktopSuite!2026#Key',
          clientType: 'DESKTOP',
          deviceName: 'PC Cocina',
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const kitchenSession = (await authenticateSessionUseCase(deps, kitchenWebToken))!;
    await expect(getReceptionTodayUseCase(deps, kitchenSession)).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
  });

  it('returns Reception Today data including overnight carryover shift, movements, rooms and follow-ups', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const front = (await authenticateSessionUseCase(deps, frontToken))!;

    const carryoverShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: yesterday,
        startTime: '22:00',
        endTime: '23:30',
        areaId: receptionAreaId,
        employeeId: frontUserId,
        status: 'CONFIRMED',
        overrideWarnings: true,
      },
      meta(),
    );
    await createShiftUseCase(
      deps,
      owner,
      {
        workDate: today,
        startTime: '08:00',
        endTime: '16:00',
        areaId: receptionAreaId,
        employeeId: frontUserId,
        status: 'CONFIRMED',
        overrideWarnings: true,
      },
      meta(),
    );

    const room = await createRoomUseCase(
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
    );
    const guest = await createGuestUseCase(
      deps,
      front,
      {
        fullName: 'Laura Pérez',
        documentType: 'DNI',
        documentNumber: '31222333',
        nationality: 'AR',
      },
      meta(),
    );
    await createReservationUseCase(
      deps,
      front,
      {
        guestId: guest.id,
        roomId: room.id,
        checkInDate: today,
        checkOutDate: tomorrow,
        guestsCount: 2,
        paymentMethod: 'TRANSFER',
        totalAmountCents: 15_000_000,
        initialPaymentCents: 0,
      },
      meta(),
    );

    await submitShiftReportUseCase(
      deps,
      front,
      {
        shiftId: carryoverShift.shift.id,
        checklistResponses: [],
        summary: 'Revisar cerradura de puerta lateral.',
        requiresFollowUp: true,
      },
      meta(),
    );

    const todayDto = await getReceptionTodayUseCase(deps, front);
    expect(todayDto.hotelName).toBe('GHR Desktop Hotel');
    expect(todayDto.date).toBe(today);
    expect(todayDto.occupancy.arrivalsPending).toBe(1);
    expect(todayDto.todayMovements).toHaveLength(1);
    expect(todayDto.rooms).toHaveLength(1);
    expect(todayDto.openFollowUps).toHaveLength(1);
    expect(todayDto.todayShifts.some((s) => s.workDate === today)).toBe(true);
  });

  it('rotates desktop refresh tokens and revokes entire family on reuse detection', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;

    const rotated = await refreshDesktopSessionUseCase(deps, frontRefresh, meta());
    expect(rotated.sessionToken).toBeTruthy();
    expect(rotated.refreshToken).toBeTruthy();

    const newSession = await authenticateSessionUseCase(deps, rotated.sessionToken);
    expect(newSession).not.toBeNull();

    // Reusing old refresh token revokes the entire session family and records audit event.
    await expect(refreshDesktopSessionUseCase(deps, frontRefresh, meta())).rejects.toMatchObject({
      code: ERROR_CODES.UNAUTHORIZED,
    });

    const revokedSession = await authenticateSessionUseCase(deps, rotated.sessionToken);
    expect(revokedSession).toBeNull();

    const audits = await listAuditLogsUseCase(deps, owner, {
      page: 1,
      pageSize: 10,
      action: 'SESSION_REFRESH_REUSE_DETECTED',
    });
    expect(audits.items.length).toBeGreaterThanOrEqual(1);
  });
});
