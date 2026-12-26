import type {
  CashMovementDto,
  CashMovementType,
  CashSessionStatus,
  ListCashSessionsQuery,
  PaginatedResult,
  PaymentMethod,
} from '@ghr/shared';
import { AppError, ERROR_CODES, generateUuidV7 } from '@ghr/shared';
import { and, asc, count, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import type { DbExecutor } from '../client';
import { cashMovements, cashSessions, reservationPayments, users } from '../schema/tables';

export interface PaymentMethodSums {
  CASH: number;
  DEBIT: number;
  CREDIT: number;
  TRANSFER: number;
  OTHER: number;
}

export interface MovementSums {
  PETTY_INCOME: number;
  PETTY_EXPENSE: number;
  CASH_DROP: number;
}

function isPgErrorCode(error: unknown, code: string): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const direct = (error as { code?: unknown }).code;
  if (direct === code) {
    return true;
  }
  const cause = (error as { cause?: unknown }).cause;
  return Boolean(cause && typeof cause === 'object' && (cause as { code?: unknown }).code === code);
}

async function resolveUserNames(
  db: DbExecutor,
  ids: (string | null | undefined)[],
): Promise<Map<string, string>> {
  const uniqueIds = Array.from(new Set(ids.filter((id): id is string => Boolean(id))));
  if (uniqueIds.length === 0) {
    return new Map();
  }
  const rows = await db
    .select({ id: users.id, fullName: users.fullName })
    .from(users)
    .where(inArray(users.id, uniqueIds));
  return new Map(rows.map((r) => [r.id, r.fullName]));
}

export const cashRepository = {
  async findOpen(db: DbExecutor): Promise<typeof cashSessions.$inferSelect | null> {
    const [row] = await db
      .select()
      .from(cashSessions)
      .where(eq(cashSessions.status, 'OPEN'))
      .limit(1);
    return row ?? null;
  },

  async findById(db: DbExecutor, id: string): Promise<typeof cashSessions.$inferSelect | null> {
    const [row] = await db.select().from(cashSessions).where(eq(cashSessions.id, id)).limit(1);
    return row ?? null;
  },

  async listPaginated(
    db: DbExecutor,
    query: ListCashSessionsQuery,
    options?: { restrictToUserId?: string },
  ): Promise<PaginatedResult<typeof cashSessions.$inferSelect>> {
    const conditions = [];
    if (query.status) {
      conditions.push(eq(cashSessions.status, query.status));
    }
    if (options?.restrictToUserId) {
      conditions.push(eq(cashSessions.openedBy, options.restrictToUserId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [items, totalRows] = await Promise.all([
      db
        .select()
        .from(cashSessions)
        .where(whereClause)
        .orderBy(desc(cashSessions.openedAt))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(cashSessions).where(whereClause),
    ]);

    const totalItems = totalRows[0]?.value ?? 0;
    const totalPages = Math.max(1, Math.ceil(totalItems / query.pageSize));

    return {
      items,
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        totalItems,
        totalPages,
      },
    };
  },

  async loadUserNamesForSessions(
    db: DbExecutor,
    rows: (typeof cashSessions.$inferSelect)[],
  ): Promise<Map<string, string>> {
    const ids: (string | null)[] = [];
    for (const row of rows) {
      ids.push(row.openedBy, row.closedBy);
    }
    return resolveUserNames(db, ids);
  },

  async createSession(
    db: DbExecutor,
    input: {
      openingBalanceCents: number;
      currencyCode: string;
      openingNotes?: string | null;
      openedBy: string;
    },
  ): Promise<typeof cashSessions.$inferSelect> {
    try {
      const [created] = await db
        .insert(cashSessions)
        .values({
          id: generateUuidV7(),
          status: 'OPEN',
          currencyCode: input.currencyCode,
          openedBy: input.openedBy,
          openingBalanceCents: input.openingBalanceCents,
          openingNotes: input.openingNotes ?? null,
        })
        .returning();

      if (!created) {
        throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo abrir la caja.');
      }
      return created;
    } catch (error) {
      if (isPgErrorCode(error, '23505')) {
        throw new AppError(
          ERROR_CODES.CONFLICT,
          'Ya existe una sesión de caja abierta. Cerrá la caja actual antes de abrir una nueva.',
        );
      }
      throw error;
    }
  },

  async closeSessionWithOcc(
    db: DbExecutor,
    id: string,
    input: {
      closedBy: string;
      closedAt: Date;
      closingNotes: string | null;
      expectedCashCents: number;
      cashPaymentsCents: number;
      debitPaymentsCents: number;
      creditPaymentsCents: number;
      transferPaymentsCents: number;
      otherPaymentsCents: number;
      pettyIncomeCents: number;
      pettyExpenseCents: number;
      cashDropCents: number;
      declaredCashCents: number;
      varianceCashCents: number;
      expectedVersion: number;
    },
  ): Promise<typeof cashSessions.$inferSelect> {
    const [updated] = await db
      .update(cashSessions)
      .set({
        status: 'CLOSED' satisfies CashSessionStatus,
        closedBy: input.closedBy,
        closedAt: input.closedAt,
        closingNotes: input.closingNotes,
        expectedCashCents: input.expectedCashCents,
        cashPaymentsCents: input.cashPaymentsCents,
        debitPaymentsCents: input.debitPaymentsCents,
        creditPaymentsCents: input.creditPaymentsCents,
        transferPaymentsCents: input.transferPaymentsCents,
        otherPaymentsCents: input.otherPaymentsCents,
        pettyIncomeCents: input.pettyIncomeCents,
        pettyExpenseCents: input.pettyExpenseCents,
        cashDropCents: input.cashDropCents,
        declaredCashCents: input.declaredCashCents,
        varianceCashCents: input.varianceCashCents,
        version: sql`${cashSessions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(cashSessions.id, id),
          eq(cashSessions.status, 'OPEN'),
          eq(cashSessions.version, input.expectedVersion),
        ),
      )
      .returning();

    if (!updated) {
      const existing = await this.findById(db, id);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Sesión de caja no encontrada.');
      }
      if (existing.status === 'CLOSED') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'La sesión de caja ya está cerrada.',
        );
      }
      throw new AppError(
        ERROR_CODES.VERSION_CONFLICT,
        'La caja fue modificada por otra operación. Recargá los datos.',
        { currentVersion: existing.version },
      );
    }

    return updated;
  },

  async listMovements(db: DbExecutor, cashSessionId: string): Promise<CashMovementDto[]> {
    const rows = await db
      .select()
      .from(cashMovements)
      .where(eq(cashMovements.cashSessionId, cashSessionId))
      .orderBy(asc(cashMovements.createdAt));

    const names = await resolveUserNames(
      db,
      rows.map((r) => r.recordedBy),
    );

    return rows.map((row) => ({
      id: row.id,
      cashSessionId: row.cashSessionId,
      type: row.type,
      amountCents: row.amountCents,
      currencyCode: row.currencyCode,
      description: row.description,
      reference: row.reference,
      recordedBy: row.recordedBy,
      recordedByName: row.recordedBy ? (names.get(row.recordedBy) ?? null) : null,
      createdAt: row.createdAt.toISOString(),
    }));
  },

  async createMovement(
    db: DbExecutor,
    input: {
      cashSessionId: string;
      type: CashMovementType;
      amountCents: number;
      currencyCode: string;
      description: string;
      reference?: string | null;
      recordedBy: string;
    },
  ): Promise<typeof cashMovements.$inferSelect> {
    const [created] = await db
      .insert(cashMovements)
      .values({
        id: generateUuidV7(),
        cashSessionId: input.cashSessionId,
        type: input.type,
        amountCents: input.amountCents,
        currencyCode: input.currencyCode,
        description: input.description.trim(),
        reference: input.reference ?? null,
        recordedBy: input.recordedBy,
      })
      .returning();

    if (!created) {
      throw new AppError(ERROR_CODES.INTERNAL_ERROR, 'No se pudo registrar el movimiento.');
    }
    return created;
  },

  async sumMovementsByType(db: DbExecutor, cashSessionId: string): Promise<MovementSums> {
    const rows = await db
      .select({
        type: cashMovements.type,
        total: sql<string>`COALESCE(SUM(${cashMovements.amountCents}), 0)::text`,
      })
      .from(cashMovements)
      .where(eq(cashMovements.cashSessionId, cashSessionId))
      .groupBy(cashMovements.type);

    const sums: MovementSums = {
      PETTY_INCOME: 0,
      PETTY_EXPENSE: 0,
      CASH_DROP: 0,
    };

    for (const row of rows) {
      sums[row.type] = Number(row.total);
    }
    return sums;
  },

  async sumReservationPaymentsInWindow(
    db: DbExecutor,
    from: Date,
    to: Date,
    currencyCode: string,
  ): Promise<PaymentMethodSums> {
    const rows = await db
      .select({
        method: reservationPayments.paymentMethod,
        total: sql<string>`COALESCE(SUM(${reservationPayments.amountCents}), 0)::text`,
      })
      .from(reservationPayments)
      .where(
        and(
          gte(reservationPayments.receivedAt, from),
          lte(reservationPayments.receivedAt, to),
          eq(reservationPayments.currencyCode, currencyCode),
        ),
      )
      .groupBy(reservationPayments.paymentMethod);

    const sums: PaymentMethodSums = {
      CASH: 0,
      DEBIT: 0,
      CREDIT: 0,
      TRANSFER: 0,
      OTHER: 0,
    };

    for (const row of rows) {
      const key: PaymentMethod = row.method;
      sums[key] = Number(row.total);
    }
    return sums;
  },
};
