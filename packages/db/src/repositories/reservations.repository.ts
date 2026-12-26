import type {
  DailyGuestReportRowDto,
  ListReservationsQuery,
  PaginatedResult,
  PaymentMethod,
  PaymentStatus,
  ReservationDetailDto,
  ReservationDto,
  ReservationPaymentDto,
  ReservationStatus,
} from '@ghr/shared';
import {
  AppError,
  computePaymentStatus,
  ERROR_CODES,
  generateConfirmationCode,
  generateUuidV7,
} from '@ghr/shared';
import { and, asc, count, desc, eq, gt, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { guests, reservationPayments, reservations, rooms, users } from '../schema/tables';

function hasPgErrorCode(error: unknown, code: string): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    const rec = current as { code?: unknown; cause?: unknown };
    if (rec.code === code) {
      return true;
    }
    current = rec.cause;
  }
  return false;
}

export function isReservationExclusionViolation(error: unknown): boolean {
  return hasPgErrorCode(error, '23P01');
}

function isUniqueViolation(error: unknown): boolean {
  return hasPgErrorCode(error, '23505');
}

interface JoinedReservationRow {
  reservation: typeof reservations.$inferSelect;
  guest: typeof guests.$inferSelect;
  room: typeof rooms.$inferSelect;
}

function mapJoinedReservationToDto(row: JoinedReservationRow): ReservationDto {
  const { reservation, guest, room } = row;
  return {
    id: reservation.id,
    confirmationCode: reservation.confirmationCode,
    guestId: guest.id,
    guestFullName: guest.fullName,
    guestNationality: guest.nationality.trim().toUpperCase(),
    guestDocumentType: guest.documentType,
    guestDocumentNumber: guest.documentNumber,
    guestAnonymizedAt: guest.anonymizedAt ? guest.anonymizedAt.toISOString() : null,
    roomId: room.id,
    roomNumber: room.roomNumber,
    roomType: room.roomType,
    roomFloorOrWing: room.floorOrWing,
    roomMaxCapacity: room.maxCapacity,
    roomStatus: room.status,
    checkInDate: reservation.checkInDate,
    checkOutDate: reservation.checkOutDate,
    actualCheckInAt: reservation.actualCheckInAt ? reservation.actualCheckInAt.toISOString() : null,
    actualCheckOutAt: reservation.actualCheckOutAt
      ? reservation.actualCheckOutAt.toISOString()
      : null,
    guestsCount: reservation.guestsCount,
    companionsCount: reservation.companionsCount,
    status: reservation.status,
    paymentMethod: reservation.paymentMethod,
    paymentMethodDetail: reservation.paymentMethodDetail,
    paymentStatus: reservation.paymentStatus,
    totalAmountCents: reservation.totalAmountCents,
    paidAmountCents: reservation.paidAmountCents,
    currencyCode: reservation.currencyCode.trim().toUpperCase(),
    paymentReference: reservation.paymentReference,
    notes: reservation.notes,
    version: reservation.version,
    createdAt: reservation.createdAt.toISOString(),
    updatedAt: reservation.updatedAt.toISOString(),
  };
}

export const reservationsRepository = {
  async findById(db: DbExecutor, id: string): Promise<typeof reservations.$inferSelect | null> {
    const [row] = await db.select().from(reservations).where(eq(reservations.id, id)).limit(1);
    return row ?? null;
  },

  async findDetailById(db: DbExecutor, id: string): Promise<ReservationDetailDto | null> {
    const [row] = await db
      .select({
        reservation: reservations,
        guest: guests,
        room: rooms,
      })
      .from(reservations)
      .innerJoin(guests, eq(reservations.guestId, guests.id))
      .innerJoin(rooms, eq(reservations.roomId, rooms.id))
      .where(eq(reservations.id, id))
      .limit(1);

    if (!row) {
      return null;
    }

    const paymentRows = await db
      .select({
        payment: reservationPayments,
        recorderName: users.fullName,
      })
      .from(reservationPayments)
      .leftJoin(users, eq(reservationPayments.recordedBy, users.id))
      .where(eq(reservationPayments.reservationId, id))
      .orderBy(desc(reservationPayments.receivedAt));

    const payments: ReservationPaymentDto[] = paymentRows.map(({ payment, recorderName }) => ({
      id: payment.id,
      reservationId: payment.reservationId,
      amountCents: payment.amountCents,
      currencyCode: payment.currencyCode.trim().toUpperCase(),
      paymentMethod: payment.paymentMethod,
      paymentMethodDetail: payment.paymentMethodDetail,
      reference: payment.reference,
      receivedAt: payment.receivedAt.toISOString(),
      recordedBy: payment.recordedBy,
      recordedByName: recorderName ?? null,
    }));

    return {
      ...mapJoinedReservationToDto(row),
      payments,
    };
  },

  async list(
    db: DbExecutor,
    query: ListReservationsQuery,
  ): Promise<PaginatedResult<ReservationDto>> {
    const conditions = [];

    if (query.currentOnly) {
      conditions.push(eq(reservations.status, 'CHECKED_IN'));
    } else if (query.status) {
      conditions.push(eq(reservations.status, query.status));
    }

    if (query.paymentStatus) {
      conditions.push(eq(reservations.paymentStatus, query.paymentStatus));
    }
    if (query.roomId) {
      conditions.push(eq(reservations.roomId, query.roomId));
    }
    if (query.nationality) {
      conditions.push(eq(guests.nationality, query.nationality.toUpperCase()));
    }
    if (query.from) {
      conditions.push(gte(reservations.checkOutDate, query.from));
    }
    if (query.to) {
      conditions.push(lte(reservations.checkInDate, query.to));
    }
    if (query.search) {
      const pattern = `%${query.search}%`;
      const cond = or(
        ilike(guests.fullName, pattern),
        ilike(guests.documentNumber, pattern),
        ilike(rooms.roomNumber, pattern),
        ilike(reservations.confirmationCode, pattern),
      );
      if (cond) {
        conditions.push(cond);
      }
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [totalRow] = await db
      .select({ value: count() })
      .from(reservations)
      .innerJoin(guests, eq(reservations.guestId, guests.id))
      .innerJoin(rooms, eq(reservations.roomId, rooms.id))
      .where(whereClause);

    const totalItems = totalRow?.value ?? 0;
    const offset = (query.page - 1) * query.pageSize;

    const rows = await db
      .select({
        reservation: reservations,
        guest: guests,
        room: rooms,
      })
      .from(reservations)
      .innerJoin(guests, eq(reservations.guestId, guests.id))
      .innerJoin(rooms, eq(reservations.roomId, rooms.id))
      .where(whereClause)
      .orderBy(desc(reservations.checkInDate), asc(rooms.roomNumber))
      .limit(query.pageSize)
      .offset(offset);

    return {
      items: rows.map(mapJoinedReservationToDto),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.pageSize)),
      },
    };
  },

  async create(
    db: DbExecutor,
    input: {
      guestId: string;
      roomId: string;
      checkInDate: string;
      checkOutDate: string;
      guestsCount: number;
      paymentMethod: PaymentMethod;
      paymentMethodDetail?: string | null;
      paymentStatus: PaymentStatus;
      totalAmountCents: number;
      paidAmountCents: number;
      currencyCode: string;
      paymentReference?: string | null;
      notes?: string | null;
      createdBy: string;
    },
  ): Promise<typeof reservations.$inferSelect> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const confirmationCode = generateConfirmationCode();
      try {
        const [created] = await db
          .insert(reservations)
          .values({
            id: generateUuidV7(),
            confirmationCode,
            guestId: input.guestId,
            roomId: input.roomId,
            checkInDate: input.checkInDate,
            checkOutDate: input.checkOutDate,
            guestsCount: input.guestsCount,
            companionsCount: input.guestsCount - 1,
            status: 'RESERVED',
            paymentMethod: input.paymentMethod,
            paymentMethodDetail: input.paymentMethodDetail ?? null,
            paymentStatus: input.paymentStatus,
            totalAmountCents: input.totalAmountCents,
            paidAmountCents: input.paidAmountCents,
            currencyCode: input.currencyCode.trim().toUpperCase(),
            paymentReference: input.paymentReference ?? null,
            notes: input.notes ?? null,
            createdBy: input.createdBy,
          })
          .returning();

        if (!created) {
          throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo crear la reserva.');
        }
        return created;
      } catch (err: unknown) {
        if (isReservationExclusionViolation(err)) {
          throw new AppError(
            ERROR_CODES.ROOM_UNAVAILABLE,
            'La habitación ya está reservada u ocupada en ese rango de fechas.',
          );
        }
        if (isUniqueViolation(err) && attempt < 2) {
          continue;
        }
        throw err;
      }
    }

    throw new AppError(
      ERROR_CODES.CONFLICT,
      'No se pudo generar un código de confirmación único. Reintentá.',
    );
  },

  async update(
    db: DbExecutor,
    id: string,
    input: {
      roomId?: string;
      checkInDate?: string;
      checkOutDate?: string;
      guestsCount?: number;
      paymentMethod?: PaymentMethod;
      paymentMethodDetail?: string | null;
      totalAmountCents?: number;
      paymentStatus?: PaymentStatus;
      paymentReference?: string | null;
      notes?: string | null;
      expectedVersion: number;
    },
  ): Promise<typeof reservations.$inferSelect> {
    try {
      const [updated] = await db
        .update(reservations)
        .set({
          ...(input.roomId !== undefined ? { roomId: input.roomId } : {}),
          ...(input.checkInDate !== undefined ? { checkInDate: input.checkInDate } : {}),
          ...(input.checkOutDate !== undefined ? { checkOutDate: input.checkOutDate } : {}),
          ...(input.guestsCount !== undefined
            ? { guestsCount: input.guestsCount, companionsCount: input.guestsCount - 1 }
            : {}),
          ...(input.paymentMethod !== undefined ? { paymentMethod: input.paymentMethod } : {}),
          ...(input.paymentMethodDetail !== undefined
            ? { paymentMethodDetail: input.paymentMethodDetail }
            : {}),
          ...(input.totalAmountCents !== undefined
            ? { totalAmountCents: input.totalAmountCents }
            : {}),
          ...(input.paymentStatus !== undefined ? { paymentStatus: input.paymentStatus } : {}),
          ...(input.paymentReference !== undefined
            ? { paymentReference: input.paymentReference }
            : {}),
          ...(input.notes !== undefined ? { notes: input.notes } : {}),
          version: sql`${reservations.version} + 1`,
          updatedAt: new Date(),
        })
        .where(and(eq(reservations.id, id), eq(reservations.version, input.expectedVersion)))
        .returning();

      if (!updated) {
        const existing = await this.findById(db, id);
        if (!existing) {
          throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
        }
        throw new AppError(
          ERROR_CODES.VERSION_CONFLICT,
          'La reserva fue modificada por otra operación. Recargá los datos.',
          { currentVersion: existing.version },
        );
      }

      return updated;
    } catch (err: unknown) {
      if (isReservationExclusionViolation(err)) {
        throw new AppError(
          ERROR_CODES.ROOM_UNAVAILABLE,
          'La habitación ya está reservada u ocupada en ese rango de fechas.',
        );
      }
      throw err;
    }
  },

  async transitionStatus(
    db: DbExecutor,
    id: string,
    input: {
      status: ReservationStatus;
      expectedVersion: number;
      actualCheckInAt?: Date;
      actualCheckOutAt?: Date;
      notes?: string | null;
    },
  ): Promise<typeof reservations.$inferSelect> {
    const [updated] = await db
      .update(reservations)
      .set({
        status: input.status,
        ...(input.actualCheckInAt ? { actualCheckInAt: input.actualCheckInAt } : {}),
        ...(input.actualCheckOutAt ? { actualCheckOutAt: input.actualCheckOutAt } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
        version: sql`${reservations.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(reservations.id, id), eq(reservations.version, input.expectedVersion)))
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La reserva fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async hasActiveCheckedInForRoom(db: DbExecutor, roomId: string): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(reservations)
      .where(and(eq(reservations.roomId, roomId), eq(reservations.status, 'CHECKED_IN')));
    return (row?.value ?? 0) > 0;
  },

  async hasActiveForRoom(db: DbExecutor, roomId: string): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.roomId, roomId),
          inArray(reservations.status, ['RESERVED', 'CHECKED_IN']),
        ),
      );
    return (row?.value ?? 0) > 0;
  },

  async hasActiveCheckedInForGuest(db: DbExecutor, guestId: string): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(reservations)
      .where(and(eq(reservations.guestId, guestId), eq(reservations.status, 'CHECKED_IN')));
    return (row?.value ?? 0) > 0;
  },

  async hasActiveForGuest(db: DbExecutor, guestId: string): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.guestId, guestId),
          inArray(reservations.status, ['RESERVED', 'CHECKED_IN']),
        ),
      );
    return (row?.value ?? 0) > 0;
  },

  async hasReservedStartingTodayForRoom(
    db: DbExecutor,
    roomId: string,
    todayDate: string,
  ): Promise<boolean> {
    const [row] = await db
      .select({ value: count() })
      .from(reservations)
      .where(
        and(
          eq(reservations.roomId, roomId),
          eq(reservations.status, 'RESERVED'),
          eq(reservations.checkInDate, todayDate),
        ),
      );
    return (row?.value ?? 0) > 0;
  },

  async recordPayment(
    db: DbExecutor,
    input: {
      reservationId: string;
      amountCents: number;
      currencyCode: string;
      paymentMethod: PaymentMethod;
      paymentMethodDetail?: string | null;
      reference?: string | null;
      recordedBy: string;
      receivedAt?: Date;
    },
  ): Promise<{
    payment: typeof reservationPayments.$inferSelect;
    paidAmountCents: number;
    paymentStatus: PaymentStatus;
  }> {
    const [existing] = await db
      .select()
      .from(reservations)
      .where(eq(reservations.id, input.reservationId))
      .limit(1);

    if (!existing) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Reserva no encontrada.');
    }

    const [payment] = await db
      .insert(reservationPayments)
      .values({
        id: generateUuidV7(),
        reservationId: input.reservationId,
        amountCents: input.amountCents,
        currencyCode: input.currencyCode.trim().toUpperCase(),
        paymentMethod: input.paymentMethod,
        paymentMethodDetail: input.paymentMethodDetail ?? null,
        reference: input.reference ?? null,
        receivedAt: input.receivedAt ?? new Date(),
        recordedBy: input.recordedBy,
      })
      .returning();

    if (!payment) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar el pago.');
    }

    const [sumRow] = await db
      .select({
        total: sql<string>`coalesce(sum(${reservationPayments.amountCents}), 0)::bigint`,
      })
      .from(reservationPayments)
      .where(eq(reservationPayments.reservationId, input.reservationId));

    const paidAmountCents = Number(sumRow?.total ?? '0');
    const paymentStatus = computePaymentStatus(existing.totalAmountCents, paidAmountCents);

    await db
      .update(reservations)
      .set({
        paidAmountCents,
        paymentStatus,
        paymentMethod: input.paymentMethod,
        paymentMethodDetail: input.paymentMethodDetail ?? existing.paymentMethodDetail,
        paymentReference: input.reference ?? existing.paymentReference,
        version: sql`${reservations.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(reservations.id, input.reservationId));

    return { payment, paidAmountCents, paymentStatus };
  },

  async getOccupancyAndTodaySummary(
    db: DbExecutor,
    todayDate: string,
  ): Promise<{
    presentGuests: number;
    activeReservationsCount: number;
    arrivalsPending: number;
    departuresPending: number;
    checkInsCompleted: number;
    checkOutsCompleted: number;
  }> {
    const [row] = await db
      .select({
        presentGuests: sql<number>`coalesce(sum(${reservations.guestsCount}) filter (where ${reservations.status} = 'CHECKED_IN'), 0)::int`,
        activeReservationsCount: sql<number>`count(*) filter (where ${reservations.status} = 'CHECKED_IN')::int`,
        arrivalsPending: sql<number>`count(*) filter (where ${reservations.status} = 'RESERVED' and ${reservations.checkInDate} = ${todayDate})::int`,
        departuresPending: sql<number>`count(*) filter (where ${reservations.status} = 'CHECKED_IN' and ${reservations.checkOutDate} <= ${todayDate})::int`,
        checkInsCompleted: sql<number>`count(*) filter (where ${reservations.status} = 'CHECKED_IN' and ${reservations.checkInDate} = ${todayDate})::int`,
        checkOutsCompleted: sql<number>`count(*) filter (where ${reservations.status} = 'CHECKED_OUT' and ${reservations.checkOutDate} = ${todayDate})::int`,
      })
      .from(reservations);

    return {
      presentGuests: row?.presentGuests ?? 0,
      activeReservationsCount: row?.activeReservationsCount ?? 0,
      arrivalsPending: row?.arrivalsPending ?? 0,
      departuresPending: row?.departuresPending ?? 0,
      checkInsCompleted: row?.checkInsCompleted ?? 0,
      checkOutsCompleted: row?.checkOutsCompleted ?? 0,
    };
  },

  async getTodayRevenueByMethod(
    db: DbExecutor,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<{ totalCents: number; byMethod: Record<PaymentMethod, number> }> {
    const rows = await db
      .select({
        paymentMethod: reservationPayments.paymentMethod,
        total: sql<string>`coalesce(sum(${reservationPayments.amountCents}), 0)::bigint`,
      })
      .from(reservationPayments)
      .where(
        and(
          gte(reservationPayments.receivedAt, dayStartUtc),
          sql`${reservationPayments.receivedAt} < ${dayEndUtc}`,
        ),
      )
      .groupBy(reservationPayments.paymentMethod);

    const byMethod: Record<PaymentMethod, number> = {
      CASH: 0,
      DEBIT: 0,
      CREDIT: 0,
      TRANSFER: 0,
      OTHER: 0,
    };
    let totalCents = 0;

    for (const row of rows) {
      const val = Number(row.total);
      byMethod[row.paymentMethod] = val;
      totalCents += val;
    }

    return { totalCents, byMethod };
  },

  async listScheduleForWindow(
    db: DbExecutor,
    todayDate: string,
    endDate: string,
  ): Promise<{ todayMovements: ReservationDto[]; upcomingNext7Days: ReservationDto[] }> {
    const rows = await db
      .select({
        reservation: reservations,
        guest: guests,
        room: rooms,
      })
      .from(reservations)
      .innerJoin(guests, eq(reservations.guestId, guests.id))
      .innerJoin(rooms, eq(reservations.roomId, rooms.id))
      .where(
        and(
          inArray(reservations.status, ['RESERVED', 'CHECKED_IN']),
          or(
            and(gte(reservations.checkInDate, todayDate), lte(reservations.checkInDate, endDate)),
            and(eq(reservations.status, 'CHECKED_IN'), lte(reservations.checkOutDate, todayDate)),
          ),
        ),
      )
      .orderBy(asc(reservations.checkInDate), asc(rooms.roomNumber))
      .limit(100);

    const todayMovements: ReservationDto[] = [];
    const upcomingNext7Days: ReservationDto[] = [];

    for (const row of rows) {
      const dto = mapJoinedReservationToDto(row);
      const isTodayArrival = dto.checkInDate === todayDate && dto.status === 'RESERVED';
      const isTodayDeparture = dto.status === 'CHECKED_IN' && dto.checkOutDate <= todayDate;
      if (isTodayArrival || isTodayDeparture) {
        todayMovements.push(dto);
      } else if (dto.status === 'RESERVED' && dto.checkInDate > todayDate) {
        upcomingNext7Days.push(dto);
      }
    }

    return { todayMovements, upcomingNext7Days };
  },

  async listForOccupancyRange(
    db: DbExecutor,
    fromDate: string,
    toDate: string,
  ): Promise<
    {
      id: string;
      roomId: string;
      checkInDate: string;
      checkOutDate: string;
      guestsCount: number;
      status: ReservationStatus;
    }[]
  > {
    return db
      .select({
        id: reservations.id,
        roomId: reservations.roomId,
        checkInDate: reservations.checkInDate,
        checkOutDate: reservations.checkOutDate,
        guestsCount: reservations.guestsCount,
        status: reservations.status,
      })
      .from(reservations)
      .where(
        and(
          inArray(reservations.status, ['RESERVED', 'CHECKED_IN', 'CHECKED_OUT']),
          lte(reservations.checkInDate, toDate),
          gt(reservations.checkOutDate, fromDate),
        ),
      );
  },

  async listGuestsPresentOnDate(
    db: DbExecutor,
    targetDate: string,
    isToday: boolean,
  ): Promise<DailyGuestReportRowDto[]> {
    const whereClause = isToday
      ? eq(reservations.status, 'CHECKED_IN')
      : and(
          inArray(reservations.status, ['CHECKED_IN', 'CHECKED_OUT']),
          lte(reservations.checkInDate, targetDate),
          gt(reservations.checkOutDate, targetDate),
        );

    const rows = await db
      .select({
        reservation: reservations,
        guest: guests,
        room: rooms,
      })
      .from(reservations)
      .innerJoin(guests, eq(reservations.guestId, guests.id))
      .innerJoin(rooms, eq(reservations.roomId, rooms.id))
      .where(whereClause)
      .orderBy(asc(rooms.roomNumber), asc(guests.fullName));

    return rows.map(({ reservation, guest, room }) => ({
      confirmationCode: reservation.confirmationCode,
      roomNumber: room.roomNumber,
      floorOrWing: room.floorOrWing,
      guestFullName: guest.fullName,
      documentType: guest.documentType,
      documentNumber: guest.documentNumber,
      nationality: guest.nationality.trim().toUpperCase(),
      guestsCount: reservation.guestsCount,
      companionsCount: reservation.companionsCount,
      checkInDate: reservation.checkInDate,
      checkOutDate: reservation.checkOutDate,
      status: reservation.status,
      paymentMethod: reservation.paymentMethod,
      paymentStatus: reservation.paymentStatus,
      totalAmountCents: reservation.totalAmountCents,
      paidAmountCents: reservation.paidAmountCents,
      currencyCode: reservation.currencyCode.trim().toUpperCase(),
    }));
  },
};
