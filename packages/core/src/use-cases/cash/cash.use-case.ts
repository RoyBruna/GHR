import {
  cashRepository,
  idempotencyRepository,
  notificationsRepository,
  settingsRepository,
  usersRepository,
  withAuthContext,
  withSystemContext,
} from '@ghr/db';
import type {
  CashSessionDetailDto,
  CashSessionSummaryDto,
  CloseCashSessionInput,
  ListCashSessionsQuery,
  OpenCashSessionInput,
  PaginatedResult,
  RecordCashMovementInput,
} from '@ghr/shared';
import {
  AppError,
  assertCan,
  assertCashCloseNotesValid,
  calculateCashRegisterTotals,
  classifyCashVariance,
  ERROR_CODES,
} from '@ghr/shared';
import { createHash } from 'node:crypto';
import { recordAudit } from '../../audit';
import type { AuthenticatedSession, CoreDeps, RequestMeta } from '../../types';

const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

function stableHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

function mapClosedRowToSummary(
  row: NonNullable<Awaited<ReturnType<typeof cashRepository.findById>>>,
  names: Map<string, string>,
): CashSessionSummaryDto {
  const totals = calculateCashRegisterTotals({
    openingBalanceCents: row.openingBalanceCents,
    cashPaymentsCents: row.cashPaymentsCents ?? 0,
    debitPaymentsCents: row.debitPaymentsCents ?? 0,
    creditPaymentsCents: row.creditPaymentsCents ?? 0,
    transferPaymentsCents: row.transferPaymentsCents ?? 0,
    otherPaymentsCents: row.otherPaymentsCents ?? 0,
    pettyIncomeCents: row.pettyIncomeCents ?? 0,
    pettyExpenseCents: row.pettyExpenseCents ?? 0,
    cashDropCents: row.cashDropCents ?? 0,
  });

  return {
    id: row.id,
    status: row.status,
    currencyCode: row.currencyCode,
    openedBy: row.openedBy,
    openedByName: row.openedBy ? (names.get(row.openedBy) ?? null) : null,
    openedAt: row.openedAt.toISOString(),
    openingBalanceCents: row.openingBalanceCents,
    openingNotes: row.openingNotes,
    closedBy: row.closedBy,
    closedByName: row.closedBy ? (names.get(row.closedBy) ?? null) : null,
    closedAt: row.closedAt?.toISOString() ?? null,
    closingNotes: row.closingNotes,
    cashPaymentsCents: totals.cashPaymentsCents,
    debitPaymentsCents: totals.debitPaymentsCents,
    creditPaymentsCents: totals.creditPaymentsCents,
    transferPaymentsCents: totals.transferPaymentsCents,
    otherPaymentsCents: totals.otherPaymentsCents,
    nonCashPaymentsCents: totals.nonCashPaymentsCents,
    totalPaymentsCents: totals.totalPaymentsCents,
    pettyIncomeCents: totals.pettyIncomeCents,
    pettyExpenseCents: totals.pettyExpenseCents,
    cashDropCents: totals.cashDropCents,
    expectedCashCents: row.expectedCashCents ?? totals.expectedCashCents,
    declaredCashCents: row.declaredCashCents,
    varianceCashCents: row.varianceCashCents,
    varianceStatus:
      row.varianceCashCents !== null ? classifyCashVariance(row.varianceCashCents) : null,
    version: row.version,
  };
}

async function buildLiveSessionDetail(
  tx: Parameters<Parameters<typeof withAuthContext>[2]>[0],
  row: NonNullable<Awaited<ReturnType<typeof cashRepository.findById>>>,
  referenceNow = new Date(),
): Promise<CashSessionDetailDto> {
  const [names, movements] = await Promise.all([
    cashRepository.loadUserNamesForSessions(tx, [row]),
    cashRepository.listMovements(tx, row.id),
  ]);

  if (row.status === 'CLOSED') {
    return {
      ...mapClosedRowToSummary(row, names),
      movements,
    };
  }

  const [paymentSums, movementSums] = await Promise.all([
    cashRepository.sumReservationPaymentsInWindow(tx, row.openedAt, referenceNow, row.currencyCode),
    cashRepository.sumMovementsByType(tx, row.id),
  ]);

  const totals = calculateCashRegisterTotals({
    openingBalanceCents: row.openingBalanceCents,
    cashPaymentsCents: paymentSums.CASH,
    debitPaymentsCents: paymentSums.DEBIT,
    creditPaymentsCents: paymentSums.CREDIT,
    transferPaymentsCents: paymentSums.TRANSFER,
    otherPaymentsCents: paymentSums.OTHER,
    pettyIncomeCents: movementSums.PETTY_INCOME,
    pettyExpenseCents: movementSums.PETTY_EXPENSE,
    cashDropCents: movementSums.CASH_DROP,
  });

  return {
    id: row.id,
    status: row.status,
    currencyCode: row.currencyCode,
    openedBy: row.openedBy,
    openedByName: row.openedBy ? (names.get(row.openedBy) ?? null) : null,
    openedAt: row.openedAt.toISOString(),
    openingBalanceCents: row.openingBalanceCents,
    openingNotes: row.openingNotes,
    closedBy: null,
    closedByName: null,
    closedAt: null,
    closingNotes: null,
    cashPaymentsCents: totals.cashPaymentsCents,
    debitPaymentsCents: totals.debitPaymentsCents,
    creditPaymentsCents: totals.creditPaymentsCents,
    transferPaymentsCents: totals.transferPaymentsCents,
    otherPaymentsCents: totals.otherPaymentsCents,
    nonCashPaymentsCents: totals.nonCashPaymentsCents,
    totalPaymentsCents: totals.totalPaymentsCents,
    pettyIncomeCents: totals.pettyIncomeCents,
    pettyExpenseCents: totals.pettyExpenseCents,
    cashDropCents: totals.cashDropCents,
    expectedCashCents: totals.expectedCashCents,
    declaredCashCents: null,
    varianceCashCents: null,
    varianceStatus: null,
    version: row.version,
    movements,
  };
}

export interface CashWorkspaceDto {
  openSession: CashSessionDetailDto | null;
  history: PaginatedResult<CashSessionSummaryDto>;
}

export async function getCashWorkspaceUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  query: ListCashSessionsQuery,
): Promise<CashWorkspaceDto> {
  assertCan(session.actor, 'cash:operate');
  const canReadAll = session.actor.role === 'OWNER' || session.actor.role === 'MANAGER';

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const openRow = await cashRepository.findOpen(tx);
      const openSession = openRow ? await buildLiveSessionDetail(tx, openRow) : null;

      const historyPage = await cashRepository.listPaginated(
        tx,
        { ...query, status: query.status ?? 'CLOSED' },
        canReadAll ? undefined : { restrictToUserId: session.actor.userId },
      );

      const names = await cashRepository.loadUserNamesForSessions(tx, historyPage.items);
      const items = await Promise.all(
        historyPage.items.map(async (row) => {
          if (row.status === 'OPEN') {
            const detail = await buildLiveSessionDetail(tx, row);
            const { movements: _unused, ...summary } = detail;
            return summary;
          }
          return mapClosedRowToSummary(row, names);
        }),
      );

      return {
        openSession,
        history: {
          items,
          pagination: historyPage.pagination,
        },
      };
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function getCashSessionDetailUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  sessionId: string,
): Promise<CashSessionDetailDto> {
  assertCan(session.actor, 'cash:operate');
  const canReadAll = session.actor.role === 'OWNER' || session.actor.role === 'MANAGER';

  return withAuthContext(
    deps.db,
    session.actor,
    async (tx) => {
      const row = await cashRepository.findById(tx, sessionId);
      if (!row) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Sesión de caja no encontrada.');
      }
      if (!canReadAll && row.status === 'CLOSED' && row.openedBy !== session.actor.userId) {
        throw new AppError(ERROR_CODES.FORBIDDEN, 'No tenés permisos para ver esta caja cerrada.');
      }
      return buildLiveSessionDetail(tx, row);
    },
    { enforceAppRole: deps.enforceAppRole },
  );
}

export async function openCashSessionUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  input: OpenCashSessionInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<CashSessionDetailDto> {
  assertCan(session.actor, 'cash:operate');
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
          return cached.responseBody as unknown as CashSessionDetailDto;
        }
      }

      const settings = await settingsRepository.getHotelSettings(tx);
      const currencyCode = (input.currencyCode ?? settings?.currencyCode ?? 'ARS')
        .trim()
        .toUpperCase();

      const created = await cashRepository.createSession(tx, {
        openingBalanceCents: input.openingBalanceCents,
        currencyCode,
        openingNotes: input.openingNotes ?? null,
        openedBy: session.actor.userId,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'CASH_SESSION_OPENED',
        entityType: 'cash_session',
        entityId: created.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          openingBalanceCents: created.openingBalanceCents,
          currencyCode: created.currencyCode,
        },
      });

      const detail = await buildLiveSessionDetail(tx, created);
      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: 'POST /api/v1/cash/sessions',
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

export async function recordCashMovementUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  cashSessionId: string,
  input: RecordCashMovementInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<CashSessionDetailDto> {
  assertCan(session.actor, 'cash:operate');
  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash({ cashSessionId, ...input });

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
          return cached.responseBody as unknown as CashSessionDetailDto;
        }
      }

      const existing = await cashRepository.findById(tx, cashSessionId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Sesión de caja no encontrada.');
      }
      if (existing.status !== 'OPEN') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'No se pueden registrar movimientos en una caja cerrada.',
        );
      }

      const movement = await cashRepository.createMovement(tx, {
        cashSessionId: existing.id,
        type: input.type,
        amountCents: input.amountCents,
        currencyCode: existing.currencyCode,
        description: input.description,
        reference: input.reference ?? null,
        recordedBy: session.actor.userId,
      });

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'CASH_MOVEMENT_RECORDED',
        entityType: 'cash_movement',
        entityId: movement.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          cashSessionId: existing.id,
          type: movement.type,
          amountCents: movement.amountCents,
          description: movement.description,
        },
      });

      const detail = await buildLiveSessionDetail(tx, existing);
      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: `POST /api/v1/cash/sessions/${cashSessionId}/movements`,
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

export async function closeCashSessionUseCase(
  deps: CoreDeps,
  session: AuthenticatedSession,
  cashSessionId: string,
  input: CloseCashSessionInput,
  meta: RequestMeta,
  idempotencyKey?: string,
): Promise<CashSessionDetailDto> {
  assertCan(session.actor, 'cash:operate');
  const normalizedKey = idempotencyKey?.trim();
  const requestHash = stableHash({ cashSessionId, ...input });

  const ownerIds = await withSystemContext(
    deps.db,
    async (tx) => {
      const owners = await usersRepository.list(tx, {
        page: 1,
        pageSize: 50,
        role: 'OWNER',
        status: 'ACTIVE',
      });
      return owners.items.map((u) => u.id);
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
          return cached.responseBody as unknown as CashSessionDetailDto;
        }
      }

      const existing = await cashRepository.findById(tx, cashSessionId);
      if (!existing) {
        throw new AppError(ERROR_CODES.NOT_FOUND, 'Sesión de caja no encontrada.');
      }
      if (existing.status !== 'OPEN') {
        throw new AppError(
          ERROR_CODES.BUSINESS_RULE_VIOLATION,
          'La sesión de caja ya se encuentra cerrada.',
        );
      }

      const closedAt = new Date();
      const [paymentSums, movementSums] = await Promise.all([
        cashRepository.sumReservationPaymentsInWindow(
          tx,
          existing.openedAt,
          closedAt,
          existing.currencyCode,
        ),
        cashRepository.sumMovementsByType(tx, existing.id),
      ]);

      const totals = calculateCashRegisterTotals({
        openingBalanceCents: existing.openingBalanceCents,
        cashPaymentsCents: paymentSums.CASH,
        debitPaymentsCents: paymentSums.DEBIT,
        creditPaymentsCents: paymentSums.CREDIT,
        transferPaymentsCents: paymentSums.TRANSFER,
        otherPaymentsCents: paymentSums.OTHER,
        pettyIncomeCents: movementSums.PETTY_INCOME,
        pettyExpenseCents: movementSums.PETTY_EXPENSE,
        cashDropCents: movementSums.CASH_DROP,
      });

      const varianceCashCents = input.declaredCashCents - totals.expectedCashCents;
      assertCashCloseNotesValid(varianceCashCents, input.closingNotes);

      const closed = await cashRepository.closeSessionWithOcc(tx, existing.id, {
        closedBy: session.actor.userId,
        closedAt,
        closingNotes: input.closingNotes?.trim() ? input.closingNotes.trim() : null,
        expectedCashCents: totals.expectedCashCents,
        cashPaymentsCents: totals.cashPaymentsCents,
        debitPaymentsCents: totals.debitPaymentsCents,
        creditPaymentsCents: totals.creditPaymentsCents,
        transferPaymentsCents: totals.transferPaymentsCents,
        otherPaymentsCents: totals.otherPaymentsCents,
        pettyIncomeCents: totals.pettyIncomeCents,
        pettyExpenseCents: totals.pettyExpenseCents,
        cashDropCents: totals.cashDropCents,
        declaredCashCents: input.declaredCashCents,
        varianceCashCents,
        expectedVersion: input.expectedVersion,
      });

      if (varianceCashCents !== 0 && ownerIds.length > 0) {
        const label = varianceCashCents > 0 ? 'Sobrante' : 'Faltante';
        const diffFormatted = (Math.abs(varianceCashCents) / 100).toFixed(2);
        await notificationsRepository.createMany(
          tx,
          ownerIds.map((recipientId) => ({
            recipientId,
            type: 'CASH_VARIANCE' as const,
            title: `${label} en cierre de caja`,
            body: `${session.fullName} cerró caja con ${label.toLowerCase()} de ${closed.currencyCode} ${diffFormatted}.`,
            entityType: 'cash_session',
            entityId: closed.id,
          })),
        );
      }

      await recordAudit(tx, {
        actorId: session.actor.userId,
        actorRole: session.actor.role,
        action: 'CASH_SESSION_CLOSED',
        entityType: 'cash_session',
        entityId: closed.id,
        requestId: meta.requestId,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        metadata: {
          expectedCashCents: totals.expectedCashCents,
          declaredCashCents: input.declaredCashCents,
          varianceCashCents,
          varianceStatus: classifyCashVariance(varianceCashCents),
        },
      });

      const detail = await buildLiveSessionDetail(tx, closed);
      if (normalizedKey) {
        await idempotencyRepository.save(tx, {
          actorId: session.actor.userId,
          key: normalizedKey,
          endpoint: `POST /api/v1/cash/sessions/${cashSessionId}/close`,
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
