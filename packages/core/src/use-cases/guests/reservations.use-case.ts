import {
  guestsRepository,
  housekeepingRepository,
  idempotencyRepository,
  notificationsRepository,
  reservationsRepository,
  roomsRepository,
  settingsRepository,
  userAreaAssignments,
  users,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import type {
  CreateReservationInput,
  ListReservationsQuery,
  OccupancyDashboardDto,
  PaginatedResult,
  RecordPaymentInput,
  ReservationDetailDto,
  ReservationDto,
  TransitionReservationInput,
  UpdateReservationInput,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  assertCheckInEligibility,
  assertReservationTransition,
  assertRoomCleanForCheckIn,
  calculateNights,
  can,
  computeOccupancyPercent,
  computePaymentStatus,
  ERROR_CODES,
  getHotelDayUtcBounds,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import { recordAudit } from '../../audit';
import { sha256Hex } from '../../security/tokens';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function stableHash(payload: unknown): string {
  return sha256Hex(JSON.stringify(payload));
}

export async function getOccupancyDashboardUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
): Promise<OccupancyDashboardDto> {
  assertCan(session.actor, 'guests:operate');
  const includeRevenue = can(session.actor, 'finance:read');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const settings = await settingsRepository.getHotelSettings(tx);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const currencyCode = settings?.currencyCode.trim().toUpperCase() ?? 'ARS';
      const maxGuestCapacity = settings?.maxGuestCapacity ?? 0;
      const configuredTotalRooms = settings?.totalRooms ?? 0;

      const todayDate = getTodayDateOnlyInTimeZone(timezone);
      const next7Date = shiftDateOnly(todayDate, 7);
      const { dayStartUtc, dayEndUtc } = getHotelDayUtcBounds(todayDate, timezone);

      const [roomCounts, summary, schedule, revenue] = await Promise.all([
        roomsRepository.countByStatus(tx),
        reservationsRepository.getOccupancyAndTodaySummary(tx, todayDate),
        reservationsRepository.listScheduleForWindow(tx, todayDate, next7Date),
        includeRevenue
          ? reservationsRepository.getTodayRevenueByMethod(tx, dayStartUtc, dayEndUtc)
          : Promise.resolve(null),
      ]);

      return {
        date: todayDate,
        timezone,
        currencyCode,
        maxGuestCapacity,
        configuredTotalRooms,
        presentGuests: summary.presentGuests,
        occupancyPercent: computeOccupancyPercent(summary.presentGuests, maxGuestCapacity),
        activeReservationsCount: summary.activeReservationsCount,
        rooms: {
          totalCatalogRooms: roomCounts.total,
          occupied: roomCounts.OCCUPIED,
          available: roomCounts.AVAILABLE,
          maintenance: roomCounts.MAINTENANCE,
          reserved: roomCounts.RESERVED,
        },
        today: {
          arrivalsPending: summary.arrivalsPending,
          departuresPending: summary.departuresPending,
          checkInsCompleted: summary.checkInsCompleted,
          checkOutsCompleted: summary.checkOutsCompleted,
        },
        todayRevenue: revenue,
        todayMovements: schedule.todayMovements,
        upcomingNext7Days: schedule.upcomingNext7Days,
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function listReservationsUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListReservationsQuery,
): Promise<PaginatedResult<ReservationDto>> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => reservationsRepository.list(tx, query),
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getReservationDetailUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function createReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: CreateReservationInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');
  if (input.initialPaymentCents > 0) {
    assertCan(session.actor, 'payments:record');
  }
  calculateNights(input.checkInDate, input.checkOutDate);

  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash(input);

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (normalizedKey) {
        const cached = await idempotencyRepository.find(tx, session.actor.userId, normalizedKey);
        if (cached) {
          if (cached.requestHash !== requestHash) {
            throw new AppError(
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
              'La clave de idempotencia ya fue utilizada con otros parámetros.',
            );
          }
          return cached.responseBody as unknown as ReservationDetailDto;
        }
      }

      const [settings, guest, room] = await Promise.all([
        settingsRepository.getHotelSettings(tx),
        guestsRepository.findById(tx, input.guestId),
        roomsRepository.findById(tx, input.roomId),
      ]);

      if (!guest) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Huésped no encontrado.');
      }
      if (guest.anonymizedAt) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se puede crear una reserva para un huésped anonimizado.',
        );
      }
      if (!room) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }
      if (room.status === 'MAINTENANCE') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'La habitación seleccionada está en mantenimiento.',
        );
      }
      if (input.guestsCount > room.maxCapacity) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          `La cantidad de personas (${input.guestsCount}) supera la capacidad máxima de la habitación ${room.roomNumber} (${room.maxCapacity}).`,
        );
      }

      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const currencyCode = (input.currencyCode ?? settings?.currencyCode ?? 'ARS')
        .trim()
        .toUpperCase();
      const todayDate = getTodayDateOnlyInTimeZone(timezone);

      const initialPaymentStatus = computePaymentStatus(input.totalAmountCents, 0);

      const created = await reservationsRepository.create(tx, {
        guestId: input.guestId,
        roomId: input.roomId,
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
        guestsCount: input.guestsCount,
        paymentMethod: input.paymentMethod,
        paymentMethodDetail: input.paymentMethodDetail ?? null,
        paymentStatus: initialPaymentStatus,
        totalAmountCents: input.totalAmountCents,
        paidAmountCents: 0,
        currencyCode,
        paymentReference: input.paymentReference ?? null,
        notes: input.notes ?? null,
        createdBy: session.actor.userId,
      });

      if (input.initialPaymentCents > 0) {
        await reservationsRepository.recordPayment(tx, {
          reservationId: created.id,
          amountCents: input.initialPaymentCents,
          currencyCode,
          paymentMethod: input.paymentMethod,
          paymentMethodDetail: input.paymentMethodDetail ?? null,
          reference: input.paymentReference ?? null,
          recordedBy: session.actor.userId,
        });
      }

      if (input.checkInDate === todayDate && room.status === 'AVAILABLE') {
        await roomsRepository.updateStatus(tx, room.id, 'RESERVED');
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_CREATED',
        entityType: 'reservation',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: created.confirmationCode,
          roomNumber: room.roomNumber,
          checkInDate: input.checkInDate,
          checkOutDate: input.checkOutDate,
          guestsCount: input.guestsCount,
          totalAmountCents: input.totalAmountCents,
          initialPaymentCents: input.initialPaymentCents,
          currencyCode,
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, created.id);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva creada.');
      }

      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: 'POST /api/v1/reservations',
          requestHash,
          responseStatus: 201,
          responseBody: detail as unknown as Record<string, unknown>,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function updateReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: UpdateReservationInput,
  meta: RequestMeta,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      if (existing.status !== 'RESERVED' && existing.status !== 'CHECKED_IN') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'Solo se pueden editar reservas activas o en curso.',
        );
      }
      if (
        existing.status === 'CHECKED_IN' &&
        (input.roomId !== undefined ||
          input.checkInDate !== undefined ||
          input.checkOutDate !== undefined ||
          input.guestsCount !== undefined)
      ) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'Una reserva con check-in activo no permite modificar habitación, fechas ni cantidad de personas desde edición rápida.',
        );
      }

      const nextCheckIn = input.checkInDate ?? existing.checkInDate;
      const nextCheckOut = input.checkOutDate ?? existing.checkOutDate;
      calculateNights(nextCheckIn, nextCheckOut);

      const nextRoomId = input.roomId ?? existing.roomId;
      const nextGuestsCount = input.guestsCount ?? existing.guestsCount;
      const room = await roomsRepository.findById(tx, nextRoomId);
      if (!room) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Habitación no encontrada.');
      }
      if (nextRoomId !== existing.roomId && room.status === 'MAINTENANCE') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'La habitación seleccionada está en mantenimiento.',
        );
      }
      if (nextGuestsCount > room.maxCapacity) {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          `La cantidad de personas (${nextGuestsCount}) supera la capacidad máxima de la habitación (${room.maxCapacity}).`,
        );
      }

      const nextTotal = input.totalAmountCents ?? existing.totalAmountCents;
      const nextPaymentStatus = computePaymentStatus(nextTotal, existing.paidAmountCents);

      await reservationsRepository.update(tx, reservationId, {
        roomId: input.roomId,
        checkInDate: input.checkInDate,
        checkOutDate: input.checkOutDate,
        guestsCount: input.guestsCount,
        paymentMethod: input.paymentMethod,
        paymentMethodDetail: input.paymentMethodDetail,
        totalAmountCents: input.totalAmountCents,
        paymentStatus: nextPaymentStatus,
        paymentReference: input.paymentReference,
        notes: input.notes,
        expectedVersion: input.expectedVersion,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_UPDATED',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: existing.confirmationCode,
          updatedFields: Object.keys(input).filter((k) => k !== 'expectedVersion'),
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function checkInReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: TransitionReservationInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');
  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash({ reservationId, ...input });

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (normalizedKey) {
        const cached = await idempotencyRepository.find(tx, session.actor.userId, normalizedKey);
        if (cached) {
          if (cached.requestHash !== requestHash) {
            throw new AppError(
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
              'La clave de idempotencia ya fue utilizada con otros parámetros.',
            );
          }
          return cached.responseBody as unknown as ReservationDetailDto;
        }
      }

      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      assertReservationTransition(existing.status, 'CHECKED_IN');

      const [guest, room] = await Promise.all([
        guestsRepository.findById(tx, existing.guestId),
        roomsRepository.findById(tx, existing.roomId),
      ]);
      if (!guest || !room) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Datos de huésped o habitación incompletos.');
      }

      let activeGuest = guest;
      if (input.documentNumber && !guest.anonymizedAt) {
        activeGuest = await guestsRepository.update(tx, guest.id, {
          documentType: input.documentType ?? guest.documentType,
          documentNumber: input.documentNumber,
        });
      }

      assertCheckInEligibility({
        guestDocumentNumber: activeGuest.documentNumber,
        guestAnonymizedAt: activeGuest.anonymizedAt,
        guestsCount: existing.guestsCount,
        roomMaxCapacity: room.maxCapacity,
        roomStatus: room.status,
      });

      const canOverrideDirty =
        Boolean(input.allowDirtyOverride) &&
        (session.actor.role === 'OWNER' || session.actor.role === 'MANAGER');
      assertRoomCleanForCheckIn(room.housekeepingStatus, canOverrideDirty);

      const now = new Date();
      await reservationsRepository.transitionStatus(tx, reservationId, {
        status: 'CHECKED_IN',
        expectedVersion: input.expectedVersion,
        actualCheckInAt: now,
      });

      await roomsRepository.updateStatus(tx, room.id, 'OCCUPIED');

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_CHECKED_IN',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: existing.confirmationCode,
          roomNumber: room.roomNumber,
          guestsCount: existing.guestsCount,
          ...(canOverrideDirty &&
          (room.housekeepingStatus === 'DIRTY' || room.housekeepingStatus === 'CLEANING')
            ? { dirtyOverride: true }
            : {}),
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva.');
      }

      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: `POST /api/v1/reservations/${reservationId}/check-in`,
          requestHash,
          responseStatus: 200,
          responseBody: detail as unknown as Record<string, unknown>,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function checkOutReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: TransitionReservationInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');
  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash({ reservationId, ...input });

  const hkRecipients = await withSystemContext(
    deps.db,
    async (sysTx) => {
      const hkArea = await settingsRepository.findWorkAreaByCode(sysTx, 'HOUSEKEEPING');
      const areaUserIds = hkArea
        ? (
            await sysTx
              .select({ userId: userAreaAssignments.userId })
              .from(userAreaAssignments)
              .where(eq(userAreaAssignments.areaId, hkArea.id))
          ).map((r) => r.userId)
        : [];

      const filters = [eq(users.role, 'OWNER')];
      if (hkArea) {
        filters.push(eq(users.primaryAreaId, hkArea.id));
      }
      if (areaUserIds.length > 0) {
        filters.push(inArray(users.id, areaUserIds));
      }

      const rows = await sysTx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.status, 'ACTIVE'), isNull(users.deletedAt), or(...filters)));

      return Array.from(new Set(rows.map((r) => r.id)));
    },
    { enforceAppRole: deps.enforceAppRole },
  );

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (normalizedKey) {
        const cached = await idempotencyRepository.find(tx, session.actor.userId, normalizedKey);
        if (cached) {
          if (cached.requestHash !== requestHash) {
            throw new AppError(
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
              'La clave de idempotencia ya fue utilizada con otros parámetros.',
            );
          }
          return cached.responseBody as unknown as ReservationDetailDto;
        }
      }

      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      assertReservationTransition(existing.status, 'CHECKED_OUT');

      const [settings, room] = await Promise.all([
        settingsRepository.getHotelSettings(tx),
        roomsRepository.findById(tx, existing.roomId),
      ]);
      const timezone = settings?.timezone ?? 'America/Argentina/Buenos_Aires';
      const todayDate = getTodayDateOnlyInTimeZone(timezone);

      const now = new Date();
      await reservationsRepository.transitionStatus(tx, reservationId, {
        status: 'CHECKED_OUT',
        expectedVersion: input.expectedVersion,
        actualCheckOutAt: now,
      });

      let createdTaskId: string | null = null;
      if (room && room.status !== 'MAINTENANCE') {
        const hasArrivalToday = await reservationsRepository.hasReservedStartingTodayForRoom(
          tx,
          room.id,
          todayDate,
        );
        await roomsRepository.updateStatus(tx, room.id, hasArrivalToday ? 'RESERVED' : 'AVAILABLE');
        await roomsRepository.updateHousekeepingStatus(tx, room.id, 'DIRTY');

        const existingTask = await housekeepingRepository.findActiveTaskForRoomOnDate(
          tx,
          room.id,
          todayDate,
        );
        if (!existingTask) {
          const createdTask = await housekeepingRepository.createTask(tx, {
            roomId: room.id,
            taskDate: todayDate,
            priority: hasArrivalToday ? 'URGENT' : 'NORMAL',
            notes: hasArrivalToday
              ? 'Check-out realizado con llegada programada hoy.'
              : 'Limpieza post check-out generada automáticamente.',
          });
          createdTaskId = createdTask.id;
        }

        if (hkRecipients.length > 0) {
          await notificationsRepository.createMany(
            tx,
            hkRecipients.map((recipientId) => ({
              recipientId,
              type: 'HOUSEKEEPING_CHECKOUT_DIRTY' as const,
              title: hasArrivalToday
                ? `Limpieza urgente: Hab. ${room.roomNumber}`
                : `Habitación sucia: Hab. ${room.roomNumber}`,
              body: hasArrivalToday
                ? `Check-out completado y hay una llegada esperada hoy en la habitación ${room.roomNumber}.`
                : `Check-out completado en la habitación ${room.roomNumber}. Pendiente de limpieza.`,
              entityType: 'housekeeping_task',
              entityId: createdTaskId ?? existingTask?.id ?? room.id,
            })),
          );
        }
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_CHECKED_OUT',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: existing.confirmationCode,
          roomNumber: room?.roomNumber ?? null,
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva.');
      }

      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: `POST /api/v1/reservations/${reservationId}/check-out`,
          requestHash,
          responseStatus: 200,
          responseBody: detail as unknown as Record<string, unknown>,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

async function releaseReservedRoomIfIdle(
  tx: Parameters<Parameters<typeof withAuthContext>[2]>[0],
  roomId: string,
  todayDate: string,
): Promise<void> {
  const room = await roomsRepository.findById(tx, roomId);
  if (room?.status !== 'RESERVED') {
    return;
  }
  const hasOther = await reservationsRepository.hasReservedStartingTodayForRoom(
    tx,
    roomId,
    todayDate,
  );
  if (!hasOther) {
    await roomsRepository.updateStatus(tx, roomId, 'AVAILABLE');
  }
}

export async function cancelReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: TransitionReservationInput,
  meta: RequestMeta,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      assertReservationTransition(existing.status, 'CANCELLED');

      const settings = await settingsRepository.getHotelSettings(tx);
      const todayDate = getTodayDateOnlyInTimeZone(
        settings?.timezone ?? 'America/Argentina/Buenos_Aires',
      );

      await reservationsRepository.transitionStatus(tx, reservationId, {
        status: 'CANCELLED',
        expectedVersion: input.expectedVersion,
        notes: input.reason
          ? [existing.notes, `Cancelada: ${input.reason}`].filter(Boolean).join('\n')
          : existing.notes,
      });

      await releaseReservedRoomIfIdle(tx, existing.roomId, todayDate);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_CANCELLED',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: existing.confirmationCode,
          reason: input.reason ?? null,
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function markNoShowReservationUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: TransitionReservationInput,
  meta: RequestMeta,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'guests:operate');

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      assertReservationTransition(existing.status, 'NO_SHOW');

      const settings = await settingsRepository.getHotelSettings(tx);
      const todayDate = getTodayDateOnlyInTimeZone(
        settings?.timezone ?? 'America/Argentina/Buenos_Aires',
      );

      await reservationsRepository.transitionStatus(tx, reservationId, {
        status: 'NO_SHOW',
        expectedVersion: input.expectedVersion,
        notes: input.reason
          ? [existing.notes, `No-show: ${input.reason}`].filter(Boolean).join('\n')
          : existing.notes,
      });

      await releaseReservedRoomIfIdle(tx, existing.roomId, todayDate);

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_NO_SHOW',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          confirmationCode: existing.confirmationCode,
          reason: input.reason ?? null,
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva.');
      }
      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function recordReservationPaymentUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  reservationId: string,
  input: RecordPaymentInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<ReservationDetailDto> {
  assertCan(session.actor, 'payments:record');
  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash({ reservationId, ...input });

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      if (normalizedKey) {
        const cached = await idempotencyRepository.find(tx, session.actor.userId, normalizedKey);
        if (cached) {
          if (cached.requestHash !== requestHash) {
            throw new AppError(
              ERROR_CODES.IDEMPOTENCY_CONFLICT,
              'La clave de idempotencia ya fue utilizada con otros parámetros.',
            );
          }
          return cached.responseBody as unknown as ReservationDetailDto;
        }
      }

      const existing = await reservationsRepository.findById(tx, reservationId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      if (existing.status === 'CANCELLED' || existing.status === 'NO_SHOW') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se pueden registrar pagos en una reserva cancelada o no-show.',
        );
      }

      const currencyCode = (input.currencyCode ?? existing.currencyCode).trim().toUpperCase();
      const recorded = await reservationsRepository.recordPayment(tx, {
        reservationId,
        amountCents: input.amountCents,
        currencyCode,
        paymentMethod: input.paymentMethod,
        paymentMethodDetail: input.paymentMethodDetail ?? null,
        reference: input.reference ?? null,
        recordedBy: session.actor.userId,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'RESERVATION_PAYMENT_RECORDED',
        entityType: 'reservation',
        entityId: reservationId,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          paymentId: recorded.payment.id,
          confirmationCode: existing.confirmationCode,
          amountCents: input.amountCents,
          currencyCode,
          paymentMethod: input.paymentMethod,
          paymentStatus: recorded.paymentStatus,
        },
      });

      const detail = await reservationsRepository.findDetailById(tx, reservationId);
      if (!detail) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'Error al cargar la reserva.');
      }

      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: `POST /api/v1/reservations/${reservationId}/payments`,
          requestHash,
          responseStatus: 201,
          responseBody: detail as unknown as Record<string, unknown>,
          expiresAt: new Date(Date.now() + IDEMPOTENCY_TTL_MS),
        });
      }

      return detail;
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}
