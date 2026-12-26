import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  cashMovements,
  cashSessions,
  emailDeliveries,
  type GhrDatabase,
  notificationsRepository,
  settingsRepository,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import {
  ERROR_CODES,
  generateUuidV7,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  authenticateSessionUseCase,
  checkInReservationUseCase,
  checkOutReservationUseCase,
  closeCashSessionUseCase,
  type CoreDeps,
  createGuestUseCase,
  createHousekeepingTaskUseCase,
  createReservationUseCase,
  createRoomUseCase,
  createUserInvitationUseCase,
  type EmailProvider,
  elevateSessionUseCase,
  getCashWorkspaceUseCase,
  getEmailStatusUseCase,
  getHousekeepingBoardUseCase,
  hashPassword,
  loginUseCase,
  MemoryRateLimiter,
  openCashSessionUseCase,
  recordCashMovementUseCase,
  recordReservationPaymentUseCase,
  updateHousekeepingTaskUseCase,
  updateRoomHousekeepingStatusUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 9 Extensions Integration (Cash Register, Housekeeping & Email)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;
  const sentEmails: { to: string; subject: string }[] = [];

  const tz = 'America/Argentina/Buenos_Aires';
  const today = getTodayDateOnlyInTimeZone(tz);
  const tomorrow = shiftDateOnly(today, 1);
  const plus2 = shiftDateOnly(today, 2);
  const pass = 'Phase9Suite!2026#Key';

  let ownerToken: string;
  let managerToken: string;
  let frontDeskToken: string;
  let hkToken: string;
  let kitchenToken: string;
  let room101Id: string;

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-phase9',
  });

  beforeAll(async () => {
    pgLite = new PGlite({ extensions: { btree_gist } });
    const pgliteDb = drizzle(pgLite, { schema });
    await migrate(pgliteDb, { migrationsFolder });
    db = pgliteDb;

    const mockEmailProvider: EmailProvider = {
      name: 'mock',
      isConfigured: () => true,
      getSender: () => 'GHR <no-reply@ghr.test>',
      send: (msg) => {
        sentEmails.push({ to: msg.to, subject: msg.subject });
        return Promise.resolve({
          status: 'SENT',
          provider: 'mock',
          providerMessageId: 'mock-id-1',
        });
      },
    };

    deps = {
      db,
      rateLimiter: new MemoryRateLimiter(),
      email: mockEmailProvider,
      appOrigin: 'https://ghr.test',
      enforceAppRole: true,
    };

    const passwordHash = await hashPassword(pass);

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Phase 9 Hotel',
        address: 'Av. Nine 900',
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
      const hk = await settingsRepository.createWorkArea(tx, {
        code: 'HOUSEKEEPING',
        name: 'Housekeeping',
        colorHex: '#0F766E',
        isFrontDesk: false,
        displayOrder: 2,
      });
      const kitchen = await settingsRepository.createWorkArea(tx, {
        code: 'KITCHEN',
        name: 'Cocina',
        colorHex: '#B45309',
        isFrontDesk: false,
        displayOrder: 3,
      });

      await usersRepository.create(tx, {
        email: 'owner9@ghr.test',
        fullName: 'Owner Nine',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: reception.id,
      });

      await usersRepository.create(tx, {
        email: 'manager9@ghr.test',
        fullName: 'Manager Nine',
        role: 'MANAGER',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: hk.id,
        areaAssignments: [{ areaId: hk.id, isAreaManager: true }],
      });

      await usersRepository.create(tx, {
        email: 'front9@ghr.test',
        fullName: 'Front Nine',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: reception.id,
        areaAssignments: [{ areaId: reception.id, isAreaManager: false }],
      });

      await usersRepository.create(tx, {
        email: 'hk9@ghr.test',
        fullName: 'Housekeeper Nine',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: hk.id,
        areaAssignments: [{ areaId: hk.id, isAreaManager: false }],
      });

      await usersRepository.create(tx, {
        email: 'cook9@ghr.test',
        fullName: 'Cook Nine',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash,
        primaryAreaId: kitchen.id,
        areaAssignments: [{ areaId: kitchen.id, isAreaManager: false }],
      });
    });

    ownerToken = (
      await loginUseCase(
        deps,
        { email: 'owner9@ghr.test', password: pass, clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;
    managerToken = (
      await loginUseCase(
        deps,
        { email: 'manager9@ghr.test', password: pass, clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;
    frontDeskToken = (
      await loginUseCase(
        deps,
        { email: 'front9@ghr.test', password: pass, clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;
    hkToken = (
      await loginUseCase(deps, { email: 'hk9@ghr.test', password: pass, clientType: 'WEB' }, meta())
    ).sessionToken;
    kitchenToken = (
      await loginUseCase(
        deps,
        { email: 'cook9@ghr.test', password: pass, clientType: 'WEB' },
        meta(),
      )
    ).sessionToken;

    const ownerSession = (await authenticateSessionUseCase(deps, ownerToken))!;
    const room = await createRoomUseCase(
      deps,
      ownerSession,
      {
        roomNumber: '101',
        floorOrWing: 'Piso 1',
        roomType: 'DOUBLE',
        maxCapacity: 2,
        status: 'AVAILABLE',
      },
      meta(),
    );
    room101Id = room.id;
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('9A: manages shift cash session lifecycle, enforces single open session, detects shortage variance, and blocks closed mutations', async () => {
    const ownerSession = (await authenticateSessionUseCase(deps, ownerToken))!;
    const frontSession = (await authenticateSessionUseCase(deps, frontDeskToken))!;
    const kitchenSession = (await authenticateSessionUseCase(deps, kitchenToken))!;

    await expect(
      getCashWorkspaceUseCase(deps, kitchenSession, { page: 1, pageSize: 10 }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const opened = await openCashSessionUseCase(
      deps,
      frontSession,
      { openingBalanceCents: 100000, openingNotes: 'Inicio turno mañana' },
      meta(),
    );
    expect(opened.status).toBe('OPEN');

    await expect(
      openCashSessionUseCase(deps, ownerSession, { openingBalanceCents: 50000 }, meta()),
    ).rejects.toMatchObject({ code: ERROR_CODES.CONFLICT });

    const guest = await createGuestUseCase(
      deps,
      frontSession,
      { fullName: 'Juan Cash', documentType: 'DNI', documentNumber: '30111222', nationality: 'AR' },
      meta(),
    );
    const res = await createReservationUseCase(
      deps,
      frontSession,
      {
        guestId: guest.id,
        roomId: room101Id,
        checkInDate: today,
        checkOutDate: tomorrow,
        guestsCount: 2,
        paymentMethod: 'CASH',
        totalAmountCents: 50000,
        initialPaymentCents: 0,
      },
      meta(),
    );
    await recordReservationPaymentUseCase(
      deps,
      frontSession,
      res.id,
      { amountCents: 50000, paymentMethod: 'CASH', reference: 'REC-1' },
      meta(),
    );

    const afterMov = await recordCashMovementUseCase(
      deps,
      frontSession,
      opened.id,
      { type: 'PETTY_EXPENSE', amountCents: 10000, description: 'Compra insumos café' },
      meta(),
    );
    await recordCashMovementUseCase(
      deps,
      frontSession,
      opened.id,
      { type: 'CASH_DROP', amountCents: 20000, description: 'Retiro a caja fuerte' },
      meta(),
    );
    expect(afterMov.cashPaymentsCents).toBe(50000);

    await expect(
      closeCashSessionUseCase(
        deps,
        frontSession,
        opened.id,
        { declaredCashCents: 115000, closingNotes: '', expectedVersion: opened.version },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });

    const closed = await closeCashSessionUseCase(
      deps,
      frontSession,
      opened.id,
      {
        declaredCashCents: 115000,
        closingNotes: 'Faltante de 50 pesos por diferencia de vuelto',
        expectedVersion: opened.version,
      },
      meta(),
    );
    expect(closed.status).toBe('CLOSED');
    expect(closed.expectedCashCents).toBe(120000);
    expect(closed.varianceCashCents).toBe(-5000);
    expect(closed.varianceStatus).toBe('SHORTAGE');

    const ownerUnread = await withAuthContext(
      db,
      ownerSession.actor,
      (tx) =>
        notificationsRepository.listForRecipient(tx, ownerSession.actor.userId, {
          page: 1,
          pageSize: 10,
          unreadOnly: false,
        }),
      { enforceAppRole: true },
    );
    expect(ownerUnread.items.some((n) => n.type === 'CASH_VARIANCE')).toBe(true);

    await expect(
      withAuthContext(
        db,
        ownerSession.actor,
        (tx) =>
          tx
            .update(cashSessions)
            .set({ declaredCashCents: 120000 })
            .where(eq(cashSessions.id, opened.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();

    await expect(
      withAuthContext(
        db,
        ownerSession.actor,
        (tx) => tx.delete(cashMovements).where(eq(cashMovements.cashSessionId, opened.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();
  });

  it('9B: links checkout to DIRTY + housekeeping task + notifications and blocks check-in until cleaned/inspected', async () => {
    const ownerSession = (await authenticateSessionUseCase(deps, ownerToken))!;
    const managerSession = (await authenticateSessionUseCase(deps, managerToken))!;
    const frontSession = (await authenticateSessionUseCase(deps, frontDeskToken))!;
    const hkSession = (await authenticateSessionUseCase(deps, hkToken))!;
    const kitchenSession = (await authenticateSessionUseCase(deps, kitchenToken))!;

    await expect(getHousekeepingBoardUseCase(deps, kitchenSession, {})).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });

    const room102 = await createRoomUseCase(
      deps,
      ownerSession,
      {
        roomNumber: '102',
        floorOrWing: 'Piso 1',
        roomType: 'DOUBLE',
        maxCapacity: 2,
        status: 'AVAILABLE',
      },
      meta(),
    );
    const hkRoomId = room102.id;

    const guest = await createGuestUseCase(
      deps,
      frontSession,
      { fullName: 'Ana HK', documentType: 'DNI', documentNumber: '32444555', nationality: 'AR' },
      meta(),
    );
    const res1 = await createReservationUseCase(
      deps,
      frontSession,
      {
        guestId: guest.id,
        roomId: hkRoomId,
        checkInDate: today,
        checkOutDate: tomorrow,
        guestsCount: 1,
        paymentMethod: 'TRANSFER',
        totalAmountCents: 40000,
        initialPaymentCents: 40000,
      },
      meta(),
    );
    const checkedIn = await checkInReservationUseCase(
      deps,
      frontSession,
      res1.id,
      { expectedVersion: res1.version },
      meta(),
    );
    expect(checkedIn.status).toBe('CHECKED_IN');

    await checkOutReservationUseCase(
      deps,
      frontSession,
      res1.id,
      { expectedVersion: checkedIn.version },
      meta(),
    );

    const boardAfterOut = await getHousekeepingBoardUseCase(deps, hkSession, { date: today });
    const room101After = boardAfterOut.rooms.find((r) => r.id === hkRoomId)!;
    expect(room101After.housekeepingStatus).toBe('DIRTY');
    const task = boardAfterOut.tasks.find((t) => t.roomId === hkRoomId)!;
    expect(task).toBeDefined();

    const res2 = await createReservationUseCase(
      deps,
      frontSession,
      {
        guestId: guest.id,
        roomId: hkRoomId,
        checkInDate: tomorrow,
        checkOutDate: plus2,
        guestsCount: 1,
        paymentMethod: 'CASH',
        totalAmountCents: 40000,
        initialPaymentCents: 0,
      },
      meta(),
    );

    await expect(
      checkInReservationUseCase(
        deps,
        frontSession,
        res2.id,
        { expectedVersion: res2.version, allowDirtyOverride: true },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION });

    const inProgress = await updateHousekeepingTaskUseCase(
      deps,
      hkSession,
      task.id,
      { status: 'IN_PROGRESS', expectedVersion: task.version },
      meta(),
    );
    await expect(
      updateHousekeepingTaskUseCase(
        deps,
        hkSession,
        task.id,
        { status: 'INSPECTED', expectedVersion: inProgress.version },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const completed = await updateHousekeepingTaskUseCase(
      deps,
      hkSession,
      task.id,
      { status: 'COMPLETED', expectedVersion: inProgress.version },
      meta(),
    );
    const inspected = await updateHousekeepingTaskUseCase(
      deps,
      managerSession,
      task.id,
      { status: 'INSPECTED', expectedVersion: completed.version },
      meta(),
    );
    expect(inspected.roomHousekeepingStatus).toBe('INSPECTED');

    const res2In = await checkInReservationUseCase(
      deps,
      frontSession,
      res2.id,
      { expectedVersion: res2.version },
      meta(),
    );
    expect(res2In.status).toBe('CHECKED_IN');

    const ownerRoomUpdated = await updateRoomHousekeepingStatusUseCase(
      deps,
      managerSession,
      hkRoomId,
      { housekeepingStatus: 'CLEAN', expectedVersion: 999 },
      meta(),
    ).catch((err: unknown) => err);
    expect(ownerRoomUpdated).toMatchObject({ code: ERROR_CODES.VERSION_CONFLICT });

    await expect(
      createHousekeepingTaskUseCase(
        deps,
        hkSession,
        { roomId: hkRoomId, taskDate: tomorrow, priority: 'NORMAL' },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });
  });

  it('9C: dispatches invitation emails and logs immutable email_deliveries without leaking raw tokens', async () => {
    const baseOwnerSession = (await authenticateSessionUseCase(deps, ownerToken))!;
    const elevated = await elevateSessionUseCase(deps, baseOwnerSession, pass, meta());
    const ownerSession = (await authenticateSessionUseCase(deps, elevated.sessionToken))!;
    const frontSession = (await authenticateSessionUseCase(deps, frontDeskToken))!;

    await expect(getEmailStatusUseCase(deps, frontSession)).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });

    const invite = await createUserInvitationUseCase(
      deps,
      ownerSession,
      {
        email: 'nuevo9@ghr.test',
        fullName: 'Nuevo Empleado',
        role: 'EMPLOYEE',
      },
      meta(),
    );
    const rawToken = invite.invitationPath.split('/').pop()!;

    expect(sentEmails.some((m) => m.to === 'nuevo9@ghr.test')).toBe(true);

    const status = await getEmailStatusUseCase(deps, ownerSession);
    expect(status.configured).toBe(true);
    expect(status.recentDeliveries.length).toBeGreaterThanOrEqual(1);
    const delivery = status.recentDeliveries.find((d) => d.recipientEmail === 'nuevo9@ghr.test')!;
    expect(delivery.status).toBe('SENT');
    expect(JSON.stringify(delivery)).not.toContain(rawToken);

    await expect(
      withAuthContext(
        db,
        ownerSession.actor,
        (tx) => tx.delete(emailDeliveries).where(eq(emailDeliveries.id, delivery.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();
  });
});
