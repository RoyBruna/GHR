'use client';

import type { PaginatedResult, ShiftReportDto, UserRole, WorkAreaDto } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import { Button, DataTable, type DataTableColumn, Input, Select, StatusBadge } from '@ghr/ui';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { ChecklistTemplatesPanel } from './checklist-templates-panel';
import { ReportDetailModal } from './report-detail-modal';
import { SubmitReportForm } from './submit-report-form';

interface ReportsWorkspaceProps {
  userRole: UserRole;
  timezone: string;
  areas: WorkAreaDto[];
}

export function ReportsWorkspace({ userRole, timezone, areas }: ReportsWorkspaceProps) {
  const isOwner = userRole === 'OWNER';
  const [tab, setTab] = useState<'list' | 'submit' | 'templates'>(
    userRole === 'EMPLOYEE' ? 'submit' : 'list',
  );

  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [followUpOnly, setFollowUpOnly] = useState(false);
  const [page, setPage] = useState(1);

  const [data, setData] = useState<PaginatedResult<ShiftReportDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      if (fromFilter) params.set('from', fromFilter);
      if (toFilter) params.set('to', toFilter);
      if (areaFilter && userRole !== 'EMPLOYEE') params.set('areaId', areaFilter);
      if (followUpOnly) params.set('unresolvedOnly', 'true');

      const res = await apiRequest<PaginatedResult<ShiftReportDto>>(
        `/api/v1/reports?${params.toString()}`,
      );
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'Error al cargar reportes.');
    } finally {
      setLoading(false);
    }
  }, [page, fromFilter, toFilter, areaFilter, followUpOnly, userRole]);

  useEffect(() => {
    if (tab === 'list') {
      void loadReports();
    }
  }, [tab, loadReports]);

  const columns: DataTableColumn<ShiftReportDto>[] = [
    {
      key: 'shift',
      header: 'Turno / Enviado',
      render: (row) => (
        <div>
          <p className="font-mono text-[12px] font-medium tabular-nums text-[#111827]">
            {row.workDate} · {row.localStartTime}–{row.localEndTime}
            {row.crossesMidnight ? ' (+1d)' : ''}
          </p>
          <p className="font-mono text-[10px] text-[#6B7280]">
            {formatHotelDateTime(row.submittedAt, timezone, 'dd/MM/yyyy')}
          </p>
        </div>
      ),
    },
    {
      key: 'employee',
      header: 'Empleado / Área',
      render: (row) => (
        <div>
          <p className="font-medium text-[#111827]">{row.employeeName}</p>
          <p className="text-[11px] text-[#6B7280]">{row.areaName}</p>
        </div>
      ),
    },
    {
      key: 'summary',
      header: 'Resumen',
      className: 'max-w-[280px] whitespace-normal',
      render: (row) => (
        <div className="space-y-0.5 text-[12px]">
          <p className="line-clamp-2 text-[#111827]">{row.summary}</p>
          <p className="font-mono text-[10px] text-[#6B7280]">
            Checklist {row.checklistCompletedCount}/{row.checklistTotalCount}
            {row.attachmentCount > 0 ? ` · ${row.attachmentCount} foto(s)` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Seguimiento',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          {row.requiresFollowUp ? (
            row.followUpResolvedAt ? (
              <StatusBadge tone="success">Resuelto</StatusBadge>
            ) : (
              <StatusBadge tone="warning">Requiere seguimiento</StatusBadge>
            )
          ) : (
            <StatusBadge tone="neutral">Cerrado</StatusBadge>
          )}
          {row.isAmended && <StatusBadge tone="info">Enmendado</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Acción',
      align: 'right',
      render: (row) => (
        <Button variant="secondary" size="sm" onClick={() => setSelectedReportId(row.id)}>
          Ver detalle
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Reportes de fin de turno
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Checklists operativos por área, incidencias con seguimiento y fotografías privadas.
          </p>
        </div>

        <div className="inline-flex rounded-[4px] border border-[#CED4DA] bg-[#F8F9FA] p-0.5">
          <button
            type="button"
            onClick={() => setTab('list')}
            className={`rounded-[2px] px-3 py-1 text-[12px] font-medium ${
              tab === 'list' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
            }`}
          >
            Historial y seguimiento
          </button>
          <button
            type="button"
            onClick={() => setTab('submit')}
            className={`rounded-[2px] px-3 py-1 text-[12px] font-medium ${
              tab === 'submit' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
            }`}
          >
            Enviar reporte
          </button>
          {isOwner && (
            <button
              type="button"
              onClick={() => setTab('templates')}
              className={`rounded-[2px] px-3 py-1 text-[12px] font-medium ${
                tab === 'templates' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Checklists
            </button>
          )}
        </div>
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

      {tab === 'submit' ? (
        <SubmitReportForm
          onSubmitted={(msg) => {
            setNotice(msg);
            setTab('list');
            setPage(1);
            void loadReports();
          }}
        />
      ) : tab === 'templates' && isOwner ? (
        <ChecklistTemplatesPanel areas={areas} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-[4px] border border-[#DEE2E6] bg-white p-3">
            <Input
              aria-label="Desde fecha"
              type="date"
              value={fromFilter}
              onChange={(e) => {
                setFromFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-auto text-[12px]"
            />
            <Input
              aria-label="Hasta fecha"
              type="date"
              value={toFilter}
              onChange={(e) => {
                setToFilter(e.target.value);
                setPage(1);
              }}
              className="h-8 w-auto text-[12px]"
            />
            {userRole !== 'EMPLOYEE' && (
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
            <label className="ml-auto flex items-center gap-1.5 text-[12px] font-medium text-[#374151]">
              <input
                type="checkbox"
                checked={followUpOnly}
                onChange={(e) => {
                  setFollowUpOnly(e.target.checked);
                  setPage(1);
                }}
              />
              Solo seguimiento abierto
            </label>
          </div>

          <DataTable
            columns={columns}
            rows={data?.items ?? []}
            rowKey={(r) => r.id}
            loading={loading}
            error={error}
            onRetry={() => {
              void loadReports();
            }}
            emptyTitle="Sin reportes registrados"
            emptyDescription="No hay reportes que coincidan con los filtros seleccionados."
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
        </>
      )}

      <ReportDetailModal
        reportId={selectedReportId}
        userRole={userRole}
        timezone={timezone}
        onClose={() => setSelectedReportId(null)}
        onUpdated={(msg) => {
          setNotice(msg);
          void loadReports();
        }}
      />
    </div>
  );
}
