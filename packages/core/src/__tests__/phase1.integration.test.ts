import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import * as schema from '@ghr/db';
import {
  auditLog,
  type GhrDatabase,
  settingsRepository,
  users,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  acceptInvitationUseCase,
  authenticateSessionUseCase,
  changeUserStatusUseCase,
  confirmPasswordResetUseCase,
  type CoreDeps,
  createUserInvitationUseCase,
  elevateSessionUseCase,
  generateOwnerResetLinkUseCase,
  getHotelSettingsUseCase,
  hashPassword,
  listUsersUseCase,
  loginUseCase,
  MemoryRateLimiter,
  refreshDesktopSessionUseCase,
  updateHotelSettingsUseCase,
} from '../index';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(currentDir, '../../../db/migrations');

describe('Phase 1 Integration (PostgreSQL + RLS + Auth + RBAC + Immutability)', () => {
  let pgLite: PGlite;
  let db: GhrDatabase;
  let deps: CoreDeps;
  let receptionAreaId: string;
  let kitchenAreaId: string;
  let ownerEmail: string;
  let ownerPassword: string;

  const meta = () => ({
    requestId: generateUuidV7(),
    ipAddress: '127.0.0.1',
    userAgent: 'vitest-integration',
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

    ownerEmail = 'owner@ghr-test.local';
    ownerPassword = 'OwnerPassword!2026#';
    const ownerHash = await hashPassword(ownerPassword);

    await withSystemContext(db, async (tx) => {
      await settingsRepository.createInitialHotelSettings(tx, {
        name: 'GHR Test Hotel',
        address: 'Calle Test 100',
        maxGuestCapacity: 100,
        totalRooms: 50,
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
        email: ownerEmail,
        fullName: 'Dueño Test',
        role: 'OWNER',
        status: 'ACTIVE',
        passwordHash: ownerHash,
      });
    });
  });

  afterAll(async () => {
    await pgLite.close();
  });

  it('invites employee, activates with single-use token, enforces RBAC and PostgreSQL RLS', async () => {
    const ownerLogin = await loginUseCase(
      deps,
      { email: ownerEmail, password: ownerPassword, clientType: 'WEB' },
      meta(),
    );
    const ownerSession = await authenticateSessionUseCase(deps, ownerLogin.sessionToken);
    expect(ownerSession).not.toBeNull();

    const invited = await createUserInvitationUseCase(
      deps,
      ownerSession!,
      {
        email: 'cocina@ghr-test.local',
        fullName: 'Empleado Cocina',
        role: 'EMPLOYEE',
        primaryAreaId: kitchenAreaId,
      },
      meta(),
    );

    const rawToken = invited.invitationPath.replace('/invite/', '');
    expect(rawToken.length).toBeGreaterThan(20);

    await acceptInvitationUseCase(
      deps,
      { token: rawToken, password: 'TurnoSeguro!2026#Chef' },
      meta(),
    );

    await expect(
      acceptInvitationUseCase(deps, { token: rawToken, password: 'OtraPassword!2026#' }, meta()),
    ).rejects.toMatchObject({ code: ERROR_CODES.TOKEN_INVALID });

    const empLogin = await loginUseCase(
      deps,
      { email: 'cocina@ghr-test.local', password: 'TurnoSeguro!2026#Chef', clientType: 'WEB' },
      meta(),
    );
    const empSession = await authenticateSessionUseCase(deps, empLogin.sessionToken);
    expect(empSession).not.toBeNull();

    await expect(
      listUsersUseCase(deps, empSession!, { page: 1, pageSize: 10 }),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // Non-front-desk employee cannot login to DESKTOP client.
    await expect(
      loginUseCase(
        deps,
        {
          email: 'cocina@ghr-test.local',
          password: 'TurnoSeguro!2026#Chef',
          clientType: 'DESKTOP',
          deviceName: 'PC-Recepcion',
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.FORBIDDEN });

    // PostgreSQL RLS under ghr_app_role restricts EMPLOYEE to seeing only their own user row and 0 audit rows.
    const rlsCheck = await withAuthContext(
      db,
      empSession!.actor,
      async (tx) => {
        const visibleUsers = await tx.select().from(users);
        const visibleAudits = await tx.select().from(auditLog);
        return { visibleUsers, visibleAudits };
      },
      { enforceAppRole: true },
    );
    expect(rlsCheck.visibleUsers).toHaveLength(1);
    expect(rlsCheck.visibleUsers[0]?.id).toBe(empSession!.actor.userId);
    expect(rlsCheck.visibleAudits).toHaveLength(0);
  });

  it('prevents account enumeration, locks account after 5 failed attempts, and keeps audit_log immutable', async () => {
    const unknownPromise = loginUseCase(
      deps,
      { email: 'noexiste@ghr-test.local', password: 'AnyPassword!2026#', clientType: 'WEB' },
      meta(),
    );
    await expect(unknownPromise).rejects.toMatchObject({
      code: ERROR_CODES.INVALID_CREDENTIALS,
      statusCode: 401,
    });

    // Fresh rate limiter so we specifically exercise DB account lockout at attempt 5.
    const lockoutDeps: CoreDeps = { ...deps, rateLimiter: new MemoryRateLimiter() };
    const ownerLogin = await loginUseCase(
      lockoutDeps,
      { email: ownerEmail, password: ownerPassword, clientType: 'WEB' },
      meta(),
    );
    const ownerSession = await authenticateSessionUseCase(lockoutDeps, ownerLogin.sessionToken);

    const invited = await createUserInvitationUseCase(
      lockoutDeps,
      ownerSession!,
      {
        email: 'locktest@ghr-test.local',
        fullName: 'Usuario Lockout',
        role: 'EMPLOYEE',
        primaryAreaId: receptionAreaId,
      },
      meta(),
    );
    const token = invited.invitationPath.replace('/invite/', '');
    await acceptInvitationUseCase(
      lockoutDeps,
      { token, password: 'LockUserPassword!2026#' },
      meta(),
    );

    for (let i = 0; i < 5; i += 1) {
      await expect(
        loginUseCase(
          lockoutDeps,
          { email: 'locktest@ghr-test.local', password: 'WrongPassword!2026#', clientType: 'WEB' },
          { ...meta(), ipAddress: `10.0.0.${i + 1}` },
        ),
      ).rejects.toMatchObject({ code: ERROR_CODES.INVALID_CREDENTIALS });
    }

    // Even the correct password must fail while the account is temporarily locked.
    const freshRateDeps: CoreDeps = { ...deps, rateLimiter: new MemoryRateLimiter() };
    await expect(
      loginUseCase(
        freshRateDeps,
        {
          email: 'locktest@ghr-test.local',
          password: 'LockUserPassword!2026#',
          clientType: 'WEB',
        },
        { ...meta(), ipAddress: '10.0.0.99' },
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.INVALID_CREDENTIALS });

    // audit_log must reject UPDATE and DELETE at PostgreSQL engine level.
    const [sampleAudit] = await withAuthContext(
      db,
      ownerSession!.actor,
      (tx) => tx.select().from(auditLog).limit(1),
      { enforceAppRole: true },
    );
    expect(sampleAudit).toBeDefined();

    await expect(
      withAuthContext(
        db,
        ownerSession!.actor,
        (tx) =>
          tx.update(auditLog).set({ action: 'TAMPERED' }).where(eq(auditLog.id, sampleAudit!.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();

    await expect(
      withAuthContext(
        db,
        ownerSession!.actor,
        (tx) => tx.delete(auditLog).where(eq(auditLog.id, sampleAudit!.id)),
        { enforceAppRole: true },
      ),
    ).rejects.toThrow();
  });

  it('rotates session on step-up, detects desktop refresh reuse, and enforces OCC on settings', async () => {
    const freshDeps: CoreDeps = { ...deps, rateLimiter: new MemoryRateLimiter() };
    const ownerLogin = await loginUseCase(
      freshDeps,
      { email: ownerEmail, password: ownerPassword, clientType: 'WEB' },
      meta(),
    );
    const ownerSession = await authenticateSessionUseCase(freshDeps, ownerLogin.sessionToken);

    // Simulate expired step-up window (> 15 min ago).
    const staleElevatedSession = {
      ...ownerSession!,
      elevatedAt: new Date(Date.now() - 20 * 60 * 1000),
    };

    const currentSettings = await getHotelSettingsUseCase(freshDeps, ownerSession!);

    await expect(
      updateHotelSettingsUseCase(
        freshDeps,
        staleElevatedSession,
        {
          name: currentSettings.name,
          address: currentSettings.address,
          maxGuestCapacity: 110,
          totalRooms: 55,
          timezone: currentSettings.timezone,
          dateFormat: currentSettings.dateFormat,
          currencyCode: currentSettings.currencyCode,
          allowEmployeeAreaRosterView: true,
          maxWeeklyHours: 48,
          minRestHoursBetweenShifts: 12,
          maxConsecutiveWorkDays: 6,
          guestDataRetentionDays: 1825,
          expectedVersion: currentSettings.version,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.STEP_UP_REQUIRED });

    // Elevate session -> old token is invalidated and new token works.
    const rotated = await elevateSessionUseCase(freshDeps, ownerSession!, ownerPassword, meta());
    expect(await authenticateSessionUseCase(freshDeps, ownerLogin.sessionToken)).toBeNull();
    const elevatedSession = await authenticateSessionUseCase(freshDeps, rotated.sessionToken);
    expect(elevatedSession).not.toBeNull();

    const updatedSettings = await updateHotelSettingsUseCase(
      freshDeps,
      elevatedSession!,
      {
        name: 'GHR Updated Hotel',
        address: currentSettings.address,
        maxGuestCapacity: 110,
        totalRooms: 55,
        timezone: currentSettings.timezone,
        dateFormat: currentSettings.dateFormat,
        currencyCode: currentSettings.currencyCode,
        allowEmployeeAreaRosterView: true,
        maxWeeklyHours: 48,
        minRestHoursBetweenShifts: 12,
        maxConsecutiveWorkDays: 6,
        guestDataRetentionDays: 1825,
        expectedVersion: currentSettings.version,
      },
      meta(),
    );
    expect(updatedSettings.version).toBe(currentSettings.version + 1);

    // Stale expectedVersion triggers 409 VERSION_CONFLICT.
    await expect(
      updateHotelSettingsUseCase(
        freshDeps,
        elevatedSession!,
        {
          name: 'Stale Write',
          address: currentSettings.address,
          maxGuestCapacity: 120,
          totalRooms: 60,
          timezone: currentSettings.timezone,
          dateFormat: currentSettings.dateFormat,
          currencyCode: currentSettings.currencyCode,
          allowEmployeeAreaRosterView: false,
          maxWeeklyHours: 48,
          minRestHoursBetweenShifts: 12,
          maxConsecutiveWorkDays: 6,
          guestDataRetentionDays: 1825,
          expectedVersion: currentSettings.version,
        },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.VERSION_CONFLICT, statusCode: 409 });

    // Front-desk employee desktop refresh token rotation + reuse detection.
    const recInvited = await createUserInvitationUseCase(
      freshDeps,
      elevatedSession!,
      {
        email: 'recepcion@ghr-test.local',
        fullName: 'Recepcionista Test',
        role: 'EMPLOYEE',
        primaryAreaId: receptionAreaId,
      },
      meta(),
    );
    await acceptInvitationUseCase(
      freshDeps,
      {
        token: recInvited.invitationPath.replace('/invite/', ''),
        password: 'RecepPassword!2026#',
      },
      meta(),
    );

    const desktopLogin = await loginUseCase(
      freshDeps,
      {
        email: 'recepcion@ghr-test.local',
        password: 'RecepPassword!2026#',
        clientType: 'DESKTOP',
        deviceName: 'Recepcion-PC-1',
      },
      meta(),
    );
    expect(desktopLogin.refreshToken).not.toBeNull();

    const refreshed = await refreshDesktopSessionUseCase(
      freshDeps,
      desktopLogin.refreshToken!,
      meta(),
    );
    expect(await authenticateSessionUseCase(freshDeps, refreshed.sessionToken)).not.toBeNull();

    // Replaying the already-rotated refresh token revokes the entire session family.
    await expect(
      refreshDesktopSessionUseCase(freshDeps, desktopLogin.refreshToken!, meta()),
    ).rejects.toBeInstanceOf(AppError);
    expect(await authenticateSessionUseCase(freshDeps, refreshed.sessionToken)).toBeNull();

    // Owner-generated password reset revokes active sessions upon confirmation.
    const webLogin = await loginUseCase(
      freshDeps,
      { email: 'recepcion@ghr-test.local', password: 'RecepPassword!2026#', clientType: 'WEB' },
      meta(),
    );
    const resetLink = await generateOwnerResetLinkUseCase(
      freshDeps,
      elevatedSession!,
      recInvited.user.id,
      meta(),
    );
    await confirmPasswordResetUseCase(
      freshDeps,
      {
        token: resetLink.resetPath.replace('/reset-password/', ''),
        password: 'NuevaRecepPass!2026#',
      },
      meta(),
    );
    expect(await authenticateSessionUseCase(freshDeps, webLogin.sessionToken)).toBeNull();

    // Prevent disabling self as OWNER.
    await expect(
      changeUserStatusUseCase(
        freshDeps,
        elevatedSession!,
        elevatedSession!.actor.userId,
        { status: 'DISABLED', expectedVersion: 1 },
        meta(),
      ),
    ).rejects.toMatchObject({ code: ERROR_CODES.BUSINESS_RULE_VIOLATION });
  });
});
