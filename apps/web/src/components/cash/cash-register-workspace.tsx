'use client';

import type {
  CashMovementDto,
  CashMovementType,
  CashSessionDetailDto,
  CashSessionSummaryDto,
  PaginatedResult,
} from '@ghr/shared';
import { formatHotelDateTime, formatMoneyCents } from '@ghr/shared';
import {
  Button,
  DataTable,
  type DataTableColumn,
  FormField,
  Input,
  KpiStrip,
  Panel,
  Select,
  StatusBadge,
} from '@ghr/ui';
import { type SyntheticEvent, useCallback, useEffect, useState } from 'react';
import { apiRequest } from '@/lib/http/client-api';

interface CashRegisterWorkspaceProps {
  currencyCode: string;
  timezone: string;
}

interface CashWorkspaceResponse {
  openSession: CashSessionDetailDto | null;
  history: PaginatedResult<CashSessionSummaryDto>;
}

const MOVEMENT_TYPE_LABELS: Record<CashMovementType, string> = {
  PETTY_INCOME: 'Ingreso menor',
  PETTY_EXPENSE: 'Egreso caja chica',
  CASH_DROP: 'Retiro a caja fuerte',
};

function parseAmountToCents(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) {
    return NaN;
  }
  return Math.round(num * 100);
}

export function CashRegisterWorkspace({ currencyCode, timezone }: CashRegisterWorkspaceProps) {
  const [data, setData] = useState<CashWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [openingAmount, setOpeningAmount] = useState('0');
  const [openingNotes, setOpeningNotes] = useState('');
  const [opening, setOpening] = useState(false);

  const [movType, setMovType] = useState<CashMovementType>('PETTY_EXPENSE');
  const [movAmount, setMovAmount] = useState('');
  const [movDescription, setMovDescription] = useState('');
  const [movReference, setMovReference] = useState('');
  const [savingMov, setSavingMov] = useState(false);

  const [declaredAmount, setDeclaredAmount] = useState('');
  const [closingNotes, setClosingNotes] = useState('');
  const [closing, setClosing] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<CashWorkspaceResponse>(
        `/api/v1/cash/sessions?page=${page}&pageSize=10`,
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el estado de caja.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  async function handleOpenSession(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    const openingBalanceCents = parseAmountToCents(openingAmount);
    if (!Number.isFinite(openingBalanceCents)) {
      setError('Ingresá un monto inicial válido.');
      return;
    }
    setOpening(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/v1/cash/sessions', {
        method: 'POST',
        body: {
          openingBalanceCents,
          currencyCode,
          openingNotes: openingNotes.trim() || null,
        },
        idempotencyKey: crypto.randomUUID(),
      });
      setOpeningAmount('0');
      setOpeningNotes('');
      setNotice('Caja abierta correctamente.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la caja.');
    } finally {
      setOpening(false);
    }
  }

  async function handleAddMovement(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data?.openSession) {
      return;
    }
    const amountCents = parseAmountToCents(movAmount);
    if (!Number.isFinite(amountCents) || amountCents <= 0) {
      setError('Ingresá un monto mayor a cero para el movimiento.');
      return;
    }
    setSavingMov(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/v1/cash/sessions/${data.openSession.id}/movements`, {
        method: 'POST',
        body: {
          type: movType,
          amountCents,
          description: movDescription.trim(),
          reference: movReference.trim() || null,
        },
        idempotencyKey: crypto.randomUUID(),
      });
      setMovAmount('');
      setMovDescription('');
      setMovReference('');
      setNotice('Movimiento registrado.');
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el movimiento.');
    } finally {
      setSavingMov(false);
    }
  }

  async function handleCloseSession(e: SyntheticEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!data?.openSession) {
      return;
    }
    const declaredCashCents = parseAmountToCents(declaredAmount);
    if (!Number.isFinite(declaredCashCents)) {
      setError('Ingresá el efectivo contado en caja.');
      return;
    }
    setClosing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ session: CashSessionDetailDto }>(
        `/api/v1/cash/sessions/${data.openSession.id}/close`,
        {
          method: 'POST',
          body: {
            declaredCashCents,
            closingNotes: closingNotes.trim() || null,
            expectedVersion: data.openSession.version,
          },
          idempotencyKey: crypto.randomUUID(),
        },
      );
      setDeclaredAmount('');
      setClosingNotes('');
      const variance = res.session.varianceCashCents ?? 0;
      setNotice(
        variance === 0
          ? 'Caja cerrada sin diferencias (arqueo exacto).'
          : `Caja cerrada con diferencia de ${formatMoneyCents(variance, res.session.currencyCode)}.`,
      );
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cerrar la caja.');
    } finally {
      setClosing(false);
    }
  }

  const openSession = data?.openSession ?? null;
  const parsedDeclared = declaredAmount.trim() ? parseAmountToCents(declaredAmount) : null;
  const previewVariance =
    openSession && parsedDeclared !== null && Number.isFinite(parsedDeclared)
      ? parsedDeclared - openSession.expectedCashCents
      : null;

  const movementColumns: DataTableColumn<CashMovementDto>[] = [
    {
      key: 'ts',
      header: 'Hora',
      render: (row) => (
        <span className="font-mono text-[11px] tabular-nums text-[#4B5563]">
          {formatHotelDateTime(row.createdAt, timezone)}
        </span>
      ),
    },
    {
      key: 'type',
      header: 'Tipo',
      render: (row) => (
        <StatusBadge tone={row.type === 'PETTY_INCOME' ? 'success' : 'warning'}>
          {MOVEMENT_TYPE_LABELS[row.type]}
        </StatusBadge>
      ),
    },
    { key: 'desc', header: 'Descripción', render: (row) => row.description },
    {
      key: 'by',
      header: 'Usuario',
      render: (row) => row.recordedByName ?? '—',
    },
    {
      key: 'amount',
      header: 'Monto',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums font-medium">
          {row.type === 'PETTY_INCOME' ? '+' : '−'}
          {formatMoneyCents(row.amountCents, row.currencyCode)}
        </span>
      ),
    },
  ];

  const historyColumns: DataTableColumn<CashSessionSummaryDto>[] = [
    {
      key: 'opened',
      header: 'Apertura',
      render: (row) => (
        <div>
          <p className="font-mono text-[11px] tabular-nums">
            {formatHotelDateTime(row.openedAt, timezone)}
          </p>
          <p className="text-[11px] text-[#6B7280]">{row.openedByName ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'closed',
      header: 'Cierre',
      render: (row) => (
        <div>
          <p className="font-mono text-[11px] tabular-nums">
            {row.closedAt ? formatHotelDateTime(row.closedAt, timezone) : '—'}
          </p>
          <p className="text-[11px] text-[#6B7280]">{row.closedByName ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'expected',
      header: 'Esperado',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums">
          {formatMoneyCents(row.expectedCashCents, row.currencyCode)}
        </span>
      ),
    },
    {
      key: 'declared',
      header: 'Declarado',
      align: 'right',
      render: (row) => (
        <span className="font-mono tabular-nums">
          {row.declaredCashCents !== null
            ? formatMoneyCents(row.declaredCashCents, row.currencyCode)
            : '—'}
        </span>
      ),
    },
    {
      key: 'variance',
      header: 'Diferencia',
      align: 'right',
      render: (row) => {
        const diff = row.varianceCashCents ?? 0;
        const tone = diff === 0 ? 'success' : diff > 0 ? 'info' : 'danger';
        const label = diff === 0 ? 'Exacto' : diff > 0 ? 'Sobrante' : 'Faltante';
        return (
          <StatusBadge tone={tone}>
            {label} {diff !== 0 ? formatMoneyCents(Math.abs(diff), row.currencyCode) : ''}
          </StatusBadge>
        );
      },
    },
    {
      key: 'notes',
      header: 'Observaciones',
      render: (row) => (
        <span className="text-[12px] text-[#4B5563]">{row.closingNotes ?? '—'}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
          Caja y arqueo por turno
        </h1>
        <p className="text-[13px] text-[#4B5563]">
          Control inmutable de apertura, movimientos de caja chica, cobros de reservas y cierre con
          detección de sobrantes/faltantes.
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]"
        >
          {notice}
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {error}
        </div>
      )}

      {!openSession && !loading && (
        <Panel title="Abrir nueva caja de turno">
          <form
            onSubmit={(e) => {
              void handleOpenSession(e);
            }}
            className="grid grid-cols-1 gap-3 sm:grid-cols-4 sm:items-end"
          >
            <FormField id="cash-open-amount" label={`Saldo inicial (${currencyCode})`} required>
              <Input
                id="cash-open-amount"
                type="number"
                step="0.01"
                min="0"
                value={openingAmount}
                onChange={(e) => setOpeningAmount(e.target.value)}
                required
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField id="cash-open-notes" label="Notas de apertura">
                <Input
                  id="cash-open-notes"
                  value={openingNotes}
                  onChange={(e) => setOpeningNotes(e.target.value)}
                  placeholder="Ej: Fondo fijo entregado por turno noche"
                />
              </FormField>
            </div>
            <Button type="submit" loading={opening}>
              Abrir caja
            </Button>
          </form>
        </Panel>
      )}

      {openSession && (
        <div className="space-y-4">
          <KpiStrip
            items={[
              {
                label: 'Saldo inicial',
                value: formatMoneyCents(openSession.openingBalanceCents, openSession.currencyCode),
                sublabel: `Abierta por ${openSession.openedByName ?? '—'}`,
              },
              {
                label: 'Cobros efectivo',
                value: formatMoneyCents(openSession.cashPaymentsCents, openSession.currencyCode),
                sublabel: `Otros medios: ${formatMoneyCents(openSession.nonCashPaymentsCents, openSession.currencyCode)}`,
              },
              {
                label: 'Movimientos netos',
                value: formatMoneyCents(
                  openSession.pettyIncomeCents -
                    openSession.pettyExpenseCents -
                    openSession.cashDropCents,
                  openSession.currencyCode,
                ),
                sublabel: `Ing. ${formatMoneyCents(openSession.pettyIncomeCents, openSession.currencyCode)} · Ret. ${formatMoneyCents(openSession.cashDropCents, openSession.currencyCode)}`,
              },
              {
                label: 'Efectivo esperado',
                value: formatMoneyCents(openSession.expectedCashCents, openSession.currencyCode),
                sublabel: 'Calculado en tiempo real',
              },
            ]}
          />

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel title="Registrar movimiento de caja">
              <form
                onSubmit={(e) => {
                  void handleAddMovement(e);
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <FormField id="mov-type" label="Tipo de movimiento" required>
                    <Select
                      id="mov-type"
                      value={movType}
                      onChange={(e) => setMovType(e.target.value as CashMovementType)}
                    >
                      <option value="PETTY_EXPENSE">Egreso caja chica</option>
                      <option value="PETTY_INCOME">Ingreso menor</option>
                      <option value="CASH_DROP">Retiro a caja fuerte</option>
                    </Select>
                  </FormField>
                  <FormField id="mov-amount" label={`Monto (${openSession.currencyCode})`} required>
                    <Input
                      id="mov-amount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={movAmount}
                      onChange={(e) => setMovAmount(e.target.value)}
                      required
                    />
                  </FormField>
                </div>
                <FormField id="mov-desc" label="Descripción" required>
                  <Input
                    id="mov-desc"
                    value={movDescription}
                    onChange={(e) => setMovDescription(e.target.value)}
                    placeholder="Ej: Pago de flete / Compra insumos desayuno"
                    required
                  />
                </FormField>
                <FormField id="mov-ref" label="Comprobante / Referencia (opcional)">
                  <Input
                    id="mov-ref"
                    value={movReference}
                    onChange={(e) => setMovReference(e.target.value)}
                    placeholder="Ej: Ticket 0042"
                  />
                </FormField>
                <Button type="submit" loading={savingMov}>
                  Registrar movimiento
                </Button>
              </form>
            </Panel>

            <Panel title="Arqueo y cierre de turno">
              <form
                onSubmit={(e) => {
                  void handleCloseSession(e);
                }}
                className="space-y-3"
              >
                <FormField
                  id="cash-declared"
                  label={`Efectivo físico contado (${openSession.currencyCode})`}
                  required
                >
                  <Input
                    id="cash-declared"
                    type="number"
                    step="0.01"
                    min="0"
                    value={declaredAmount}
                    onChange={(e) => setDeclaredAmount(e.target.value)}
                    required
                  />
                </FormField>

                {previewVariance !== null && (
                  <div className="flex items-center justify-between rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] px-3 py-2 text-[12px]">
                    <span className="text-[#4B5563]">Diferencia estimada:</span>
                    <StatusBadge
                      tone={
                        previewVariance === 0 ? 'success' : previewVariance > 0 ? 'info' : 'danger'
                      }
                    >
                      {previewVariance === 0
                        ? 'Arqueo exacto'
                        : `${previewVariance > 0 ? 'Sobrante' : 'Faltante'} ${formatMoneyCents(Math.abs(previewVariance), openSession.currencyCode)}`}
                    </StatusBadge>
                  </div>
                )}

                <FormField
                  id="cash-close-notes"
                  label="Observación de cierre (obligatoria si hay diferencia)"
                >
                  <Input
                    id="cash-close-notes"
                    value={closingNotes}
                    onChange={(e) => setClosingNotes(e.target.value)}
                    placeholder="Explicá el motivo en caso de sobrante o faltante"
                  />
                </FormField>
                <Button type="submit" variant="primary" loading={closing}>
                  Cerrar caja definitivamente
                </Button>
              </form>
            </Panel>
          </div>

          <Panel
            title="Movimientos de la caja abierta"
            description="Registros inmutables (solo inserción)."
            bodyClassName="p-0"
          >
            <DataTable
              columns={movementColumns}
              rows={openSession.movements}
              rowKey={(row) => row.id}
              loading={loading}
              emptyTitle="Sin movimientos registrados"
              emptyDescription="Los cobros de reservas en efectivo se suman automáticamente al arqueo."
            />
          </Panel>
        </div>
      )}

      <Panel
        title="Historial de cierres de caja"
        description="Auditoría inmutable de arqueos anteriores."
        bodyClassName="p-0"
      >
        <DataTable
          columns={historyColumns}
          rows={data?.history.items ?? []}
          rowKey={(row) => row.id}
          loading={loading}
          emptyTitle="Sin cierres previos"
          emptyDescription="Cuando se cierre una sesión de caja aparecerá registrada aquí."
          pagination={
            data
              ? {
                  page: data.history.pagination.page,
                  totalPages: data.history.pagination.totalPages,
                  totalItems: data.history.pagination.totalItems,
                  onPageChange: setPage,
                }
              : undefined
          }
        />
      </Panel>
    </div>
  );
}
