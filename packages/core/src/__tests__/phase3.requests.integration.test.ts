import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  type GhrDatabase,
  notifications,
  settingsRepository,
  shiftHistory,
  shiftRequests,
  shiftsRepository,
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
  cancelShiftRequestUseCase,
  type CoreDeps,
  createShiftRequestUseCase,
  createShiftUseCase,
  hashPassword,
  listNotificationsUseCase,
  listShiftRequestsUseCase,
  loginUseCase,
  markNotificationsReadUseCase,
  MemoryRateLimiter,
  reviewShiftRequestUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 3 Requests & Notifications Integration (RLS, Atomic Swap, Idempotency, Roster Conflict)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;

  let receptionAreaId: string;
  let kitchenAreaId: string;

  let ownerToken: string;
  let recManagerToken: string;
  let recEmp1Id: string;
  let recEmp1Token: string;
  let recEmp2Id: string;
  let recEmp2Token: string;
  let kitchenEmpId: string;
  let kitchenEmpToken: string;

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-requests',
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

    const passHash = await hashPassword('RequestsSuite!2026#Key');

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Requests Hotel',
        address: 'Av. Requests 300',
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
        email: 'owner@req.local',
        fullName: 'Owner Req',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: passHash,
      });

      await usersRepository.create(tx, {
        email: 'mgr.rec@req.local',
        fullName: 'Manager Recepción',
        role: 'MANAGER',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
        areaAssignments: [{ areaId: receptionAreaId, isAreaManager: true }],
      });

      const r1 = await usersRepository.create(tx, {
        email: 'rec1@req.local',
        fullName: 'Rec Uno',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      const r2 = await usersRepository.create(tx, {
        email: 'rec2@req.local',
        fullName: 'Rec Dos',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: receptionAreaId,
      });
      const k1 = await usersRepository.create(tx, {
        email: 'cocina@req.local',
        fullName: 'Cocina Uno',
        role: 'EMPLOYEE',
        status: 'ACTIVE',
        passwordHash: passHash,
        primaryAreaId: kitchenAreaId,
      });

      recEmp1Id = r1.user.id;
      recEmp2Id = r2.user.id;
      kitchenEmpId = k1.user.id;
    });

    const login = async (email: string) =>
      (
        await loginUseCase(
          deps,
          { email, password: 'RequestsSuite!2026#Key', clientType: 'WEB' },
          meta(),
        )
      ).sessionToken;

    ownerToken = await login('owner@req.local');
    recManagerToken = await login('mgr.rec@req.local');
    recEmp1Token = await login('rec1@req.local');
    recEmp2Token = await login('rec2@req.local');
    kitchenEmpToken = await login('cocina@req.local');
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('requires comment on reject, notifies requester, and lets requester mark notification read', async () => {
    const rec1 = (await authenticateSessionUseCase(deps, recEmp1Token))!;
    const mgrRec = (await authenticateSessionUseCase(deps, recManagerToken))!;

    const created = await createShiftRequestUseCase(
      deps,
      rec1,
      {
        type: 'PERSONAL_EVENT',
        startDate: '2026-09-10',
        endDate: '2026-09-10',
        reason: 'Trámite personal en horario matutino.',
      },
      meta(),
    );

    // Reject without comment is denied by domain check (and DB CHECK constraint).
    await expect(
      reviewShiftRequestUseCase(
        deps,
        mgrRec,
        created.id,
        {
          decision: 'REJECT',
          comment: 'No',
          expectedVersion: created.version,
          overrideWarnings: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.VALIDATION_ERROR });

    await expect(
      withSystemContext(db, (tx) =>
        tx
          .update(shiftRequests)
          .set({ status: 'REJECTED', reviewComment: '' })
          .where(eq(shiftRequests.id, created.id)),
      ),
    ).rejects.toThrow();

    const rejected = await reviewShiftRequestUseCase(
      deps,
      mgrRec,
      created.id,
      {
        decision: 'REJECT',
        comment: 'Falta personal confirmado para esa jornada.',
        expectedVersion: created.version,
        overrideWarnings: false,
      },
      meta(),
    );
    expect(rejected.request.status).toBe('REJECTED');

    const notifBefore = await listNotificationsUseCase(deps, rec1, {
      page: 1,
      pageSize: 10,
      unreadOnly: true,
    });
    expect(notifBefore.unreadCount).toBeGreaterThanOrEqual(1);
    const statusNotif = notifBefore.items.find((n) => n.entityId === created.id);
    expect(statusNotif?.title).toContain('rechazada');

    const marked = await markNotificationsReadUseCase(deps, rec1, {
      notificationId: statusNotif!.id,
    });
    expect(marked.updatedCount).toBe(1);

    const notifAfter = await listNotificationsUseCase(deps, rec1, {
      page: 1,
      pageSize: 10,
      unreadOnly: true,
    });
    expect(notifAfter.items.some((n) => n.id === statusNotif!.id)).toBe(false);
  });

  it('approves SHIFT_SWAP atomically under MANAGER RLS with Idempotency-Key replay protection', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgrRec = (await authenticateSessionUseCase(deps, recManagerToken))!;
    const rec1 = (await authenticateSessionUseCase(deps, recEmp1Token))!;
    const rec2 = (await authenticateSessionUseCase(deps, recEmp2Token))!;

    const shift1 = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2026-09-14',
        startTime: '07:00',
        endTime: '15:00',
        areaId: receptionAreaId,
        employeeId: recEmp1Id,
        status: 'SCHEDULED',
        overrideWarnings: false,
      },
      meta(),
    );
    const shift2 = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2026-09-16',
        startTime: '15:00',
        endTime: '23:00',
        areaId: receptionAreaId,
        employeeId: recEmp2Id,
        status: 'SCHEDULED',
        overrideWarnings: false,
      },
      meta(),
    );

    const swapReq = await createShiftRequestUseCase(
      deps,
      rec1,
      {
        type: 'SHIFT_SWAP',
        shiftId: shift1.shift.id,
        targetEmployeeId: recEmp2Id,
        targetShiftId: shift2.shift.id,
        reason: 'Acuerdo mutuo para cubrir turno tarde.',
      },
      meta(),
    );

    const idemKey = `swap-${generateUuidV7()}`;
    const firstApproval = await reviewShiftRequestUseCase(
      deps,
      mgrRec,
      swapReq.id,
      {
        decision: 'APPROVE',
        comment: 'Aprobado sin conflictos.',
        expectedVersion: swapReq.version,
        overrideWarnings: false,
      },
      meta(),
      idemKey,
    );
    expect(firstApproval.request.status).toBe('APPROVED');

    // Replaying exact same request with same Idempotency-Key returns cached result cleanly.
    const replay = await reviewShiftRequestUseCase(
      deps,
      mgrRec,
      swapReq.id,
      {
        decision: 'APPROVE',
        comment: 'Aprobado sin conflictos.',
        expectedVersion: swapReq.version,
        overrideWarnings: false,
      },
      meta(),
      idemKey,
    );
    expect(replay.request.id).toBe(swapReq.id);
    expect(replay.request.status).toBe('APPROVED');

    // Reusing same Idempotency-Key with different payload throws 409 IDEMPOTENCY_CONFLICT.
    await expect(
      reviewShiftRequestUseCase(
        deps,
        mgrRec,
        swapReq.id,
        {
          decision: 'REJECT',
          comment: 'Cambio de opinión inválido.',
          expectedVersion: swapReq.version,
          overrideWarnings: false,
        },
        meta(),
        idemKey,
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.IDEMPOTENCY_CONFLICT, statusCode: 409 });

    // Both shifts are swapped and have exactly one REASSIGNED history entry each (no duplicates).
    await withSystemContext(db, async (tx) => {
      const s1 = await shiftsRepository.findById(tx, shift1.shift.id);
      const s2 = await shiftsRepository.findById(tx, shift2.shift.id);
      expect(s1?.employee.id).toBe(recEmp2Id);
      expect(s2?.employee.id).toBe(recEmp1Id);

      const h1 = await tx
        .select()
        .from(shiftHistory)
        .where(eq(shiftHistory.shiftId, shift1.shift.id));
      const h2 = await tx
        .select()
        .from(shiftHistory)
        .where(eq(shiftHistory.shiftId, shift2.shift.id));
      expect(h1.filter((h) => h.changeType === 'REASSIGNED')).toHaveLength(1);
      expect(h2.filter((h) => h.changeType === 'REASSIGNED')).toHaveLength(1);
    });

    // Both employees received notifications.
    const rec2Notifs = await listNotificationsUseCase(deps, rec2, {
      page: 1,
      pageSize: 10,
      unreadOnly: false,
    });
    expect(
      rec2Notifs.items.some(
        (n) => n.entityId === swapReq.id && n.type === 'REQUEST_STATUS_CHANGED',
      ),
    ).toBe(true);
  });

  it('approves SHIFT_COVER, blocks covering overlap, enforces RLS isolation, and flags UNAVAILABILITY in roster', async () => {
    const owner = (await authenticateSessionUseCase(deps, ownerToken))!;
    const mgrRec = (await authenticateSessionUseCase(deps, recManagerToken))!;
    const rec1 = (await authenticateSessionUseCase(deps, recEmp1Token))!;
    const kitch = (await authenticateSessionUseCase(deps, kitchenEmpToken))!;

    const coverShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2026-09-21',
        startTime: '08:00',
        endTime: '16:00',
        areaId: receptionAreaId,
        employeeId: recEmp1Id,
        status: 'SCHEDULED',
        overrideWarnings: false,
      },
      meta(),
    );

    // Give recEmp2 an overlapping shift on 2026-09-21 so cover approval must be blocked.
    const blockingShift = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2026-09-21',
        startTime: '10:00',
        endTime: '18:00',
        areaId: receptionAreaId,
        employeeId: recEmp2Id,
        status: 'SCHEDULED',
        overrideWarnings: false,
      },
      meta(),
    );

    const coverReq = await createShiftRequestUseCase(
      deps,
      rec1,
      {
        type: 'SHIFT_COVER',
        shiftId: coverShift.shift.id,
        targetEmployeeId: recEmp2Id,
        reason: 'Cobertura solicitada por compromiso familiar.',
      },
      meta(),
    );

    await expect(
      reviewShiftRequestUseCase(
        deps,
        mgrRec,
        coverReq.id,
        { decision: 'APPROVE', expectedVersion: coverReq.version, overrideWarnings: true },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });

    // Remove the blocking shift via direct soft delete and approve cover cleanly.
    await withSystemContext(db, (tx) =>
      shiftsRepository.softDelete(tx, blockingShift.shift.id, {
        expectedVersion: blockingShift.shift.version,
        actorId: owner.actor.userId,
        reason: 'Libera horario',
      }),
    );

    const coverApproved = await reviewShiftRequestUseCase(
      deps,
      mgrRec,
      coverReq.id,
      { decision: 'APPROVE', expectedVersion: coverReq.version, overrideWarnings: false },
      meta(),
    );
    expect(coverApproved.request.status).toBe('APPROVED');
    await withSystemContext(db, async (tx) => {
      const updated = await shiftsRepository.findById(tx, coverShift.shift.id);
      expect(updated?.employee.id).toBe(recEmp2Id);
      expect(updated?.shift.status).toBe('COVERED');
    });

    // Kitchen employee creates UNAVAILABILITY request; Reception manager cannot see or approve it.
    const kitchReq = await createShiftRequestUseCase(
      deps,
      kitch,
      {
        type: 'UNAVAILABILITY',
        startDate: '2026-09-25',
        endDate: '2026-09-26',
        reason: 'No disponible por viaje programado.',
      },
      meta(),
    );

    const mgrInbox = await listShiftRequestsUseCase(deps, mgrRec, {
      page: 1,
      pageSize: 20,
      scope: 'inbox',
    });
    expect(mgrInbox.items.some((r) => r.id === kitchReq.id)).toBe(false);

    const rlsMgrRows = await withAuthContext(
      db,
      mgrRec.actor,
      (tx) => tx.select().from(shiftRequests),
      { enforceAppRole: true },
    );
    expect(rlsMgrRows.some((r) => r.id === kitchReq.id)).toBe(false);

    await expect(
      reviewShiftRequestUseCase(
        deps,
        mgrRec,
        kitchReq.id,
        { decision: 'APPROVE', expectedVersion: kitchReq.version, overrideWarnings: false },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.NOT_FOUND });

    // Employee RLS isolation on notifications.
    const kitchNotifsRls = await withAuthContext(
      db,
      kitch.actor,
      (tx) => tx.select().from(notifications),
      { enforceAppRole: true },
    );
    expect(kitchNotifsRls.every((n) => n.recipientId === kitchenEmpId)).toBe(true);

    // Owner approves kitchen UNAVAILABILITY -> Phase 2 roster flags UNAVAILABILITY_CONFLICT.
    await reviewShiftRequestUseCase(
      deps,
      owner,
      kitchReq.id,
      { decision: 'APPROVE', expectedVersion: kitchReq.version, overrideWarnings: false },
      meta(),
    );

    await expect(
      createShiftUseCase(
        deps,
        owner,
        {
          workDate: '2026-09-25',
          startTime: '07:00',
          endTime: '15:00',
          areaId: kitchenAreaId,
          employeeId: kitchenEmpId,
          status: 'SCHEDULED',
          overrideWarnings: false,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION, statusCode: 422 });

    const withOverride = await createShiftUseCase(
      deps,
      owner,
      {
        workDate: '2026-09-25',
        startTime: '07:00',
        endTime: '15:00',
        areaId: kitchenAreaId,
        employeeId: kitchenEmpId,
        status: 'SCHEDULED',
        overrideWarnings: true,
        overrideReason: 'Excepción acordada',
      },
      meta(),
    );
    expect(withOverride.warnings.map((w) => w.code)).toContain('UNAVAILABILITY_CONFLICT');

    // Employee can cancel own PENDING request with OCC verification.
    const pendingLeave = await createShiftRequestUseCase(
      deps,
      kitch,
      {
        type: 'LEAVE',
        startDate: '2026-10-02',
        endDate: '2026-10-03',
        reason: 'Solicitud de licencia cancelable.',
      },
      meta(),
    );
    const cancelled = await cancelShiftRequestUseCase(
      deps,
      kitch,
      pendingLeave.id,
      { expectedVersion: pendingLeave.version },
      meta(),
    );
    expect(cancelled.status).toBe('CANCELLED');
  });
});
