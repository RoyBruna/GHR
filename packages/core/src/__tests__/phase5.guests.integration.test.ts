import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  type GhrDatabase,
  guests,
  reservationPayments,
  reservations,
  rooms,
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
  anonymizeGuestUseCase,
  authenticateSessionUseCase,
  checkInReservationUseCase,
  checkOutReservationUseCase,
  type CoreDeps,
  createGuestUseCase,
  createReservationUseCase,
  createRoomUseCase,
  getOccupancyDashboardUseCase,
  hashPassword,
  listRoomsUseCase,
  loginUseCase,
  MemoryRateLimiter,
  recordReservationPaymentUseCase,
  updateRoomHousekeepingStatusUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 5 Guests, Rooms, Reservations, Payments & Occupancy Integration', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;

  let ownerToken: string;
  let frontDeskToken: string;
  let kitchenToken: string;
  let room101Id: string;
  let room102Id: string;
  let roomMaintId: string;

  const tz = 'America/Argentina/Buenos_Aires';
  const today = getTodayDateOnlyInTimeZone(tz);
  const tomorrow = shiftDateOnly(today, 1);
  const plus2 = shiftDateOnly(today, 2);
  const plus3 = shiftDateOnly(today, 3);
  const plus5 = shiftDateOnly(today, 5);

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-guests',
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

    const passHash = await hashPassword('GuestsSuite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Guests Hotel',
        address: 'Av. Guests 500',
        maxGuestCapacity: 10,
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

      await usersRepository.create(tx, {
        email: 'owner@guests.local',
        fullName: 'Roy Bruna',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });
      await usersRepository.create(tx, {
        email: 'front@guests.local',
        fullName: 'Front Desk',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: reception.id,
      });
      await usersRepository.create(tx, {
        email: 'kitchen@guests.local',
        fullName: 'Kitchen Emp',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: kitchen.id,
      });
    });

    const login = async (email: string) =>
      (
        await loginUseCase(
          deps,
          { email, password: 'GuestsSuite!2026#Key', clientType: 'WEB' },
          meta(),
        )
      ).sessionToken;

    ownerToken = await login('owner@guests.local');
    frontDeskToken = await login('front@guests.local');
    kitchenToken = await login('kitchen@guests.local');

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
    room102Id = (
      await createRoomUseCase(
        deps,
        owner,
        {
          roomNumber: '102',
          floorOrWing: 'Piso 1',
          roomType: 'SINGLE',
          maxCapacity: 1,
          status: 'AVAILABLE',
        },
        meta(),
      )
    ).id;
    roomMaintId = (
      await createRoomUseCase(
        deps,
        owner,
        {
          roomNumber: '103',
          floorOrWing: 'Piso 1',
          roomType: 'DOUBLE',
          maxCapacity: 2,
          status: 'MAINTENANCE',
        },
        meta(),
      )
    ).id;
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('prevents overlapping reservations via EXCLUDE USING gist and allows adjacent back-to-back stays', async () => {
    const front = (await authenticateSessionUseCase(deps, frontDeskToken))!;
    const guestA = await createGuestUseCase(
      deps,
      front,
      {
        fullName: 'Huésped Uno',
        documentType: 'DNI',
        documentNumber: '30111222',
        nationality: 'AR',
      },
      meta(),
    );
    const guestB = await createGuestUseCase(
      deps,
      front,
      {
        fullName: 'Huésped Dos',
        documentType: 'PASSPORT',
        documentNumber: 'UY123456',
        nationality: 'UY',
      },
      meta(),
    );

    const results = await Promise.allSettled([
      createReservationUseCase(
        deps,
        front,
        {
          guestId: guestA.id,
          roomId: room101Id,
          checkInDate: today,
          checkOutDate: plus3,
          guestsCount: 2,
          paymentMethod: 'TRANSFER',
          totalAmountCents: 30_000_000,
          initialPaymentCents: 0,
        },
        meta(),
      ),
      createReservationUseCase(
        deps,
        front,
        {
          guestId: guestB.id,
          roomId: room101Id,
          checkInDate: tomorrow,
          checkOutDate: plus5,
          guestsCount: 1,
          paymentMethod: 'CASH',
          totalAmountCents: 20_000_000,
          initialPaymentCents: 0,
        },
        meta(),
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({
      code: ERROR_CODES.ROOM_UNAVAILABLE,
      statusCode: 409,
    });

    // Adjacent reservation starting exactly on checkOutDate (plus3) must succeed.
    const adjacent = await createReservationUseCase(
      deps,
      front,
      {
        guestId: guestB.id,
        roomId: room101Id,
        checkInDate: plus3,
        checkOutDate: plus5,
        guestsCount: 2,
        paymentMethod: 'CASH',
        totalAmountCents: 18_000_000,
        initialPaymentCents: 0,
      },
      meta(),
    );
    expect(adjacent.checkInDate).toBe(plus3);
  });

  it('enforces room capacity, maintenance guard, check-in/out lifecycle, and room status sync', async () => {
    const front = (await authenticateSessionUseCase(deps, frontDeskToken))!;
    const guest = await createGuestUseCase(
      deps,
      front,
      {
        fullName: 'Ana Torres',
        documentType: 'DNI',
        documentNumber: '33444555',
        nationality: 'AR',
      },
      meta(),
    );

    // Over-capacity rejected.
    await expect(
      createReservationUseCase(
        deps,
        front,
        {
          guestId: guest.id,
          roomId: room102Id,
          checkInDate: today,
          checkOutDate: plus2,
          guestsCount: 2,
          paymentMethod: 'CASH',
          totalAmountCents: 10_000_000,
          initialPaymentCents: 0,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION });

    // Room in maintenance rejected.
    await expect(
      createReservationUseCase(
        deps,
        front,
        {
          guestId: guest.id,
          roomId: roomMaintId,
          checkInDate: today,
          checkOutDate: plus2,
          guestsCount: 1,
          paymentMethod: 'CASH',
          totalAmountCents: 10_000_000,
          initialPaymentCents: 0,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION });

    const created = await createReservationUseCase(
      deps,
      front,
      {
        guestId: guest.id,
        roomId: room102Id,
        checkInDate: today,
        checkOutDate: plus2,
        guestsCount: 1,
        paymentMethod: 'DEBIT',
        totalAmountCents: 12_000_000,
        initialPaymentCents: 0,
      },
      meta(),
    );
    expect(created.roomStatus).toBe('RESERVED');

    const checkedIn = await checkInReservationUseCase(
      deps,
      front,
      created.id,
      { expectedVersion: created.version },
      meta(),
    );
    expect(checkedIn.status).toBe('CHECKED_IN');
    expect(checkedIn.actualCheckInAt).not.toBeNull();
    expect(checkedIn.roomStatus).toBe('OCCUPIED');

    const checkedOut = await checkOutReservationUseCase(
      deps,
      front,
      checkedIn.id,
      { expectedVersion: checkedIn.version },
      meta(),
    );
    expect(checkedOut.status).toBe('CHECKED_OUT');
    expect(checkedOut.actualCheckOutAt).not.toBeNull();
    expect(checkedOut.roomStatus).toBe('AVAILABLE');
  });

  it('tracks partial/mixed payments idempotently with immutable ledger and keeps totals after PII anonymization', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const front = (await authenticateSessionUseCase(deps, frontDeskToken))!;
    const room102Before = (await listRoomsUseCase(deps, front)).find((r) => r.id === room102Id)!;
    if (room102Before.housekeepingStatus === 'DIRTY') {
      await updateRoomHousekeepingStatusUseCase(
        deps,
        front,
        room102Id,
        { housekeepingStatus: 'CLEAN', expectedVersion: room102Before.version },
        meta(),
      );
    }

    const guest = await createGuestUseCase(
      deps,
      front,
      {
        fullName: 'Carlos Privado',
        documentType: 'PASSPORT',
        documentNumber: 'CL998877',
        nationality: 'CL',
        email: 'carlos@example.test',
        phone: '+56 9 1111 2222',
      },
      meta(),
    );

    const res = await createReservationUseCase(
      deps,
      front,
      {
        guestId: guest.id,
        roomId: room102Id,
        checkInDate: today,
        checkOutDate: plus2,
        guestsCount: 1,
        paymentMethod: 'CASH',
        totalAmountCents: 10_000_000,
        initialPaymentCents: 0,
      },
      meta(),
    );

    const idemPay = `pay-${generateUuidV7()}`;
    const afterFirst = await recordReservationPaymentUseCase(
      deps,
      front,
      res.id,
      { amountCents: 4_000_000, paymentMethod: 'CASH', reference: 'REC-1' },
      meta(),
      idemPay,
    );
    expect(afterFirst.paymentStatus).toBe('PARTIAL');
    expect(afterFirst.paidAmountCents).toBe(4_000_000);

    // Replay same Idempotency-Key must not duplicate payment.
    const replay = await recordReservationPaymentUseCase(
      deps,
      front,
      res.id,
      { amountCents: 4_000_000, paymentMethod: 'CASH', reference: 'REC-1' },
      meta(),
      idemPay,
    );
    expect(replay.payments).toHaveLength(1);

    const afterSecond = await recordReservationPaymentUseCase(
      deps,
      front,
      res.id,
      { amountCents: 6_000_000, paymentMethod: 'TRANSFER', reference: 'TRF-2' },
      meta(),
    );
    expect(afterSecond.paymentStatus).toBe('PAID');
    expect(afterSecond.paidAmountCents).toBe(10_000_000);
    expect(afterSecond.payments).toHaveLength(2);

    // DB immutability trigger rejects direct UPDATE/DELETE on reservation_payments.
    const payId = afterSecond.payments[0]!.id;
    await expect(
      withSystemContext(db, (tx) =>
        tx
          .update(reservationPayments)
          .set({ amountCents: 1 })
          .where(eq(reservationPayments.id, payId)),
      ),
    ).rejects.toThrow();
    await expect(
      withSystemContext(db, (tx) =>
        tx.delete(reservationPayments).where(eq(reservationPayments.id, payId)),
      ),
    ).rejects.toThrow();

    // Revenue visible only to OWNER, hidden from front desk.
    const ownerDashBefore = await getOccupancyDashboardUseCase(deps, owner);
    const frontDash = await getOccupancyDashboardUseCase(deps, front);
    expect(ownerDashBefore.todayRevenue?.totalCents).toBe(10_000_000);
    expect(ownerDashBefore.todayRevenue?.byMethod.CASH).toBe(4_000_000);
    expect(ownerDashBefore.todayRevenue?.byMethod.TRANSFER).toBe(6_000_000);
    expect(frontDash.todayRevenue).toBeNull();

    // Complete check-in + check-out so anonymization is allowed.
    const ci = await checkInReservationUseCase(
      deps,
      front,
      afterSecond.id,
      { expectedVersion: afterSecond.version },
      meta(),
    );
    await checkOutReservationUseCase(deps, front, ci.id, { expectedVersion: ci.version }, meta());

    // Front desk cannot anonymize guests.
    await expect(
      anonymizeGuestUseCase(
        deps,
        front,
        guest.id,
        {
          reason: 'Solicitud de eliminación de datos personales.',
          confirmationPhrase: 'ANONIMIZAR',
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    const anon = await anonymizeGuestUseCase(
      deps,
      owner,
      guest.id,
      {
        reason: 'Solicitud legal de derecho al olvido completada.',
        confirmationPhrase: 'ANONIMIZAR',
      },
      meta(),
    );
    expect(anon.fullName).toMatch(/^Huésped Anonimizado /);
    expect(anon.email).toBeNull();
    expect(anon.phone).toBeNull();
    expect(anon.nationality).toBe('CL');

    // Historical revenue totals remain exact after anonymization.
    const ownerDashAfter = await getOccupancyDashboardUseCase(deps, owner);
    expect(ownerDashAfter.todayRevenue?.totalCents).toBe(10_000_000);
  });

  it('isolates rooms, guests, reservations and payments from non-front-desk employees via RBAC and RLS', async () => {
    const kitchen = (await authenticateSessionUseCase(deps, kitchenToken))!;

    await expect(listRoomsUseCase(deps, kitchen)).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });
    await expect(getOccupancyDashboardUseCase(deps, kitchen)).rejects.toMatchObject({
      code: ERROR_CODES.FORBIDDEN,
    });

    const rlsCounts = await withAuthContext(
      db,
      kitchen.actor,
      async (tx) => {
        const [r, g, res, p] = await Promise.all([
          tx.select().from(rooms),
          tx.select().from(guests),
          tx.select().from(reservations),
          tx.select().from(reservationPayments),
        ]);
        return { rooms: r.length, guests: g.length, reservations: res.length, payments: p.length };
      },
      { enforceAppRole: true },
    );
    expect(rlsCounts).toEqual({ rooms: 0, guests: 0, reservations: 0, payments: 0 });
  });
});
