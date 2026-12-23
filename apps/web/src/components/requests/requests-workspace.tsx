'use client';

import type {
  PaginatedResult,
  RequestStatus,
  RequestType,
  ShiftRequestDto,
  UserRole,
  WorkAreaDto,
} from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import {
  Button,
  ConfirmDialog,
  DataTable,
  type DataTableColumn,
  Select,
  StatusBadge,
} from '@ghr/ui';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { CreateRequestModal } from './create-request-modal';
import { ReviewRequestModal } from './review-request-modal';

interface RequestsWorkspaceProps {
  currentUserId: string;
  userRole: UserRole;
  timezone: string;
  areas: WorkAreaDto[];
}

const TYPE_LABELS: Record<RequestType, string> = {
  SHIFT_SWAP: 'Intercambio',
  SHIFT_COVER: 'Cobertura',
  LEAVE: 'Licencia',
  BIRTHDAY: 'Cumpleaños',
  AVAILABILITY: 'Disponibilidad',
  UNAVAILABILITY: 'No disponibilidad',
  PERSONAL_EVENT: 'Evento personal',
};

const STATUS_BADGE: Record<
  RequestStatus,
  { label: string; tone: 'warning' | 'success' | 'danger' | 'neutral' }
> = {
  PENDING: { label: 'Pendiente', tone: 'warning' },
  APPROVED: { label: 'Aprobada', tone: 'success' },
  REJECTED: { label: 'Rechazada', tone: 'danger' },
  CANCELLED: { label: 'Cancelada', tone: 'neutral' },
};

export function RequestsWorkspace({
  currentUserId,
  userRole,
  timezone,
  areas,
}: RequestsWorkspaceProps) {
  const canReview = userRole === 'OWNER' || userRole === 'MANAGER';

  const [scope, setScope] = useState<'inbox' | 'mine'>(canReview ? 'inbox' : 'mine');
  const [statusFilter, setStatusFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [page, setPage] = useState(1);

  const [data, setData] = useState<PaginatedResult<ShiftRequestDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<ShiftRequestDto | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ShiftRequestDto | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '20',
        scope: canReview ? scope : 'mine',
      });
      if (statusFilter) params.set('status', statusFilter);
      if (typeFilter) params.set('type', typeFilter);
      if (areaFilter && scope === 'inbox') params.set('areaId', areaFilter);

      const res = await apiRequest<PaginatedResult<ShiftRequestDto>>(
        `/api/v1/requests?${params.toString()}`,
      );
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'Error al cargar solicitudes.');
    } finally {
      setLoading(false);
    }
  }, [page, canReview, scope, statusFilter, typeFilter, areaFilter]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  async function confirmCancel() {
    if (!cancelTarget) return;
    setCancelling(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/requests/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { expectedVersion: cancelTarget.version },
      });
      setCancelTarget(null);
      setNotice('Solicitud cancelada correctamente.');
      await loadRequests();
    } catch (err: unknown) {
      setCancelTarget(null);
      setError(err instanceof ClientApiError ? err.message : 'No se pudo cancelar la solicitud.');
    } finally {
      setCancelling(false);
    }
  }

  const columns: DataTableColumn<ShiftRequestDto>[] = [
    {
      key: 'type',
      header: 'Tipo',
      render: (row) => (
        <div>
          <p className="font-medium text-[#111827]">{TYPE_LABELS[row.type]}</p>
          <p className="font-mono text-[11px] text-[#6B7280]">
            {formatHotelDateTime(row.createdAt, timezone, 'dd/MM/yyyy')}
          </p>
        </div>
      ),
    },
    {
      key: 'requester',
      header: 'Solicitante',
      render: (row) => (
        <div>
          <p className="font-medium text-[#111827]">{row.requesterName}</p>
          <p className="text-[11px] text-[#6B7280]">{row.areaName ?? 'Sin área'}</p>
        </div>
      ),
    },
    {
      key: 'detail',
      header: 'Detalle / Fechas',
      className: 'max-w-[300px] whitespace-normal',
      render: (row) => (
        <div className="space-y-0.5 text-[12px]">
          {row.shiftSummary && (
            <p className="font-mono tabular-nums text-[#111827]">
              {row.shiftSummary.workDate} · {row.shiftSummary.localStartTime}–
              {row.shiftSummary.localEndTime}
            </p>
          )}
          {row.targetEmployeeName && (
            <p className="text-[#4B5563]">
              Colega: <strong>{row.targetEmployeeName}</strong>
              {row.targetShiftSummary
                ? ` (${row.targetShiftSummary.workDate} ${row.targetShiftSummary.localStartTime}–${row.targetShiftSummary.localEndTime})`
                : ''}
            </p>
          )}
          {row.startDate && (
            <p className="font-mono tabular-nums text-[#111827]">
              {row.startDate}
              {row.endDate && row.endDate !== row.startDate ? ` a ${row.endDate}` : ''}
            </p>
          )}
          <p className="text-[11px] text-[#6B7280]">{row.reason}</p>
          {row.reviewComment && (
            <p className="text-[11px] italic text-[#374151]">Resp.: {row.reviewComment}</p>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => {
        const badge = STATUS_BADGE[row.status];
        return (
          <div className="space-y-0.5">
            <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
            {row.reviewedByName && (
              <p className="text-[10px] text-[#6B7280]">por {row.reviewedByName}</p>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Acciones',
      align: 'right',
      render: (row) => {
        const isOwn = row.requesterId === currentUserId;
        const canApproveRow =
          canReview &&
          row.status === 'PENDING' &&
          (userRole === 'OWNER' || row.requesterId !== currentUserId);

        return (
          <div className="flex items-center justify-end gap-1.5">
            {canApproveRow && scope === 'inbox' && (
              <Button size="sm" onClick={() => setReviewTarget(row)}>
                Revisar
              </Button>
            )}
            {isOwn && row.status === 'PENDING' && (
              <Button variant="secondary" size="sm" onClick={() => setCancelTarget(row)}>
                Cancelar
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Solicitudes y fechas importantes
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Intercambios de turno, coberturas, licencias y disponibilidad con aprobación auditada.
          </p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          Nueva solicitud
        </Button>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#15803D]"
        >
          <span>{notice}</span>
          <Button variant="ghost" size="sm" onClick={() => setNotice(null)}>
            Cerrar
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#DEE2E6] bg-white p-3">
        {canReview ? (
          <div className="inline-flex rounded-[4px] border border-[#CED4DA] bg-[#F8F9FA] p-0.5">
            <button
              type="button"
              onClick={() => {
                setScope('inbox');
                setPage(1);
              }}
              className={`rounded-[2px] px-3 py-1 text-[12px] font-medium ${
                scope === 'inbox' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Bandeja de aprobación
            </button>
            <button
              type="button"
              onClick={() => {
                setScope('mine');
                setPage(1);
              }}
              className={`rounded-[2px] px-3 py-1 text-[12px] font-medium ${
                scope === 'mine' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Mis solicitudes
            </button>
          </div>
        ) : (
          <span className="text-[12px] font-medium text-[#374151]">
            Historial personal e intercambios recibidos
          </span>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 w-auto text-[12px]"
          >
            <option value="">Todos los estados</option>
            <option value="PENDING">Pendientes</option>
            <option value="APPROVED">Aprobadas</option>
            <option value="REJECTED">Rechazadas</option>
            <option value="CANCELLED">Canceladas</option>
          </Select>

          <Select
            aria-label="Filtrar por tipo"
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="h-8 w-auto text-[12px]"
          >
            <option value="">Todos los tipos</option>
            <option value="SHIFT_SWAP">Intercambio de turno</option>
            <option value="SHIFT_COVER">Cobertura de turno</option>
            <option value="LEAVE">Licencia</option>
            <option value="UNAVAILABILITY">No disponibilidad</option>
            <option value="AVAILABILITY">Disponibilidad</option>
            <option value="BIRTHDAY">Cumpleaños</option>
            <option value="PERSONAL_EVENT">Evento personal</option>
          </Select>

          {canReview && scope === 'inbox' && (
            <Select
              aria-label="Filtrar por área"
              value={areaFilter}
              onChange={(e) => {
                setAreaFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-auto text-[12px]"
            >
              <option value="">Todas las áreas</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        rowKey={(r) => r.id}
        loading={loading}
        error={error}
        onRetry={() => {
          void loadRequests();
        }}
        emptyTitle="Sin solicitudes registradas"
        emptyDescription="No hay solicitudes para los filtros seleccionados."
        pagination={
          data
            ? {
                page: data.pagination.page,
                totalPages: data.pagination.totalPages,
                totalItems: data.pagination.totalItems,
                onPageChange: setPage,
              }
            : undefined
        }
      />

      <CreateRequestModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={() => {
          setNotice('Solicitud enviada correctamente.');
          void loadRequests();
        }}
      />

      <ReviewRequestModal
        request={reviewTarget}
        typeLabel={reviewTarget ? TYPE_LABELS[reviewTarget.type] : ''}
        onClose={() => setReviewTarget(null)}
        onReviewed={(msg) => {
          setNotice(msg);
          void loadRequests();
        }}
      />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancelar solicitud"
        description="¿Confirmás cancelar esta solicitud pendiente? Esta acción no se puede deshacer."
        confirmLabel="Cancelar solicitud"
        destructive
        loading={cancelling}
        onCancel={() => setCancelTarget(null)}
        onConfirm={() => {
          void confirmCancel();
        }}
      />
    </div>
  );
}
