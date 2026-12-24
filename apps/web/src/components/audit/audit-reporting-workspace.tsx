'use client';

import type {
  AuditFilterOptionsDto,
  AuditLogEntryDto,
  DailyGuestReportRowDto,
  DailyGuestsReportDto,
  DailyOccupancyPointDto,
  OccupancyReportDto,
  PaginatedResult,
  WorkAreaDto,
  WorkedHoursReportDto,
  WorkedHoursRowDto,
} from '@ghr/shared';
import {
  formatHotelDateTime,
  formatMoneyCents,
  getTodayDateOnlyInTimeZone,
  shiftDateOnly,
} from '@ghr/shared';
import {
  Button,
  DataTable,
  type DataTableColumn,
  Input,
  KpiStrip,
  Panel,
  Select,
  StatusBadge,
} from '@ghr/ui';
import { useCallback, useEffect, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { AuditDetailModal } from './audit-detail-modal';

interface AuditReportingWorkspaceProps {
  timezone: string;
  currencyCode: string;
  areas: WorkAreaDto[];
}

type AuditResponse = PaginatedResult<AuditLogEntryDto> & {
  filters: AuditFilterOptionsDto;
};

export function AuditReportingWorkspace({
  timezone,
  currencyCode,
  areas,
}: AuditReportingWorkspaceProps) {
  const today = getTodayDateOnlyInTimeZone(timezone);
  const [tab, setTab] = useState<'audit' | 'reports'>('audit');
  const [error, setError] = useState<string | null>(null);

  const [auditData, setAuditData] = useState<AuditResponse | null>(null);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize, setAuditPageSize] = useState('25');
  const [actorId, setActorId] = useState('');
  const [action, setAction] = useState('');
  const [entityType, setEntityType] = useState('');
  const [requestId, setRequestId] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [selectedEntry, setSelectedEntry] = useState<AuditLogEntryDto | null>(null);

  const [dailyDate, setDailyDate] = useState(today);
  const [dailyReport, setDailyReport] = useState<DailyGuestsReportDto | null>(null);
  const [dailyLoading, setDailyLoading] = useState(false);

  const [occFrom, setOccFrom] = useState(shiftDateOnly(today, -6));
  const [occTo, setOccTo] = useState(today);
  const [occReport, setOccReport] = useState<OccupancyReportDto | null>(null);
  const [occLoading, setOccLoading] = useState(false);

  const [hrsFrom, setHrsFrom] = useState(shiftDateOnly(today, -6));
  const [hrsTo, setHrsTo] = useState(today);
  const [hrsAreaId, setHrsAreaId] = useState('');
  const [hrsReport, setHrsReport] = useState<WorkedHoursReportDto | null>(null);
  const [hrsLoading, setHrsLoading] = useState(false);

  const buildAuditFilterParams = useCallback(() => {
    const params = new URLSearchParams();
    if (actorId) params.set('actorId', actorId);
    if (action) params.set('action', action);
    if (entityType) params.set('entityType', entityType);
    if (requestId.trim()) params.set('requestId', requestId.trim());
    if (auditFrom) params.set('from', auditFrom);
    if (auditTo) params.set('to', auditTo);
    if (auditSearch.trim()) params.set('search', auditSearch.trim());
    return params;
  }, [actorId, action, entityType, requestId, auditFrom, auditTo, auditSearch]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setError(null);
    try {
      const params = buildAuditFilterParams();
      params.set('page', String(auditPage));
      params.set('pageSize', auditPageSize);
      const res = await apiRequest<AuditResponse>(`/api/v1/audit?${params.toString()}`);
      setAuditData(res);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'Error al cargar auditoría.');
    } finally {
      setAuditLoading(false);
    }
  }, [buildAuditFilterParams, auditPage, auditPageSize]);

  const loadReports = useCallback(async () => {
    setDailyLoading(true);
    setOccLoading(true);
    setHrsLoading(true);
    setError(null);
    try {
      const hrsParams = new URLSearchParams({ from: hrsFrom, to: hrsTo, format: 'json' });
      if (hrsAreaId) hrsParams.set('areaId', hrsAreaId);

      const [dailyRes, occRes, hrsRes] = await Promise.all([
        apiRequest<{ report: DailyGuestsReportDto }>(
          `/api/v1/analytics/daily-guests?date=${dailyDate}&format=json`,
        ),
        apiRequest<{ report: OccupancyReportDto }>(
          `/api/v1/analytics/occupancy?from=${occFrom}&to=${occTo}&format=json`,
        ),
        apiRequest<{ report: WorkedHoursReportDto }>(
          `/api/v1/analytics/worked-hours?${hrsParams.toString()}`,
        ),
      ]);
      setDailyReport(dailyRes.report);
      setOccReport(occRes.report);
      setHrsReport(hrsRes.report);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'Error al generar reportes.');
    } finally {
      setDailyLoading(false);
      setOccLoading(false);
      setHrsLoading(false);
    }
  }, [dailyDate, occFrom, occTo, hrsFrom, hrsTo, hrsAreaId]);

  useEffect(() => {
    if (tab === 'audit') {
      void loadAudit();
    } else {
      void loadReports();
    }
  }, [tab, loadAudit, loadReports]);

  function triggerDownload(url: string) {
    window.location.assign(url);
  }

  const auditColumns: DataTableColumn<AuditLogEntryDto>[] = [
    {
      key: 'ts',
      header: 'Fecha / Hora',
      render: (row) => (
        <span className="font-mono text-[11px] tabular-nums text-[#4B5563]">
          {formatHotelDateTime(row.createdAt, timezone)}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <div>
          <p className="text-[12px] font-medium text-[#111827]">{row.actorName ?? 'Sistema'}</p>
          <p className="font-mono text-[10px] text-[#6B7280]">{row.actorRole ?? '—'}</p>
        </div>
      ),
    },
    {
      key: 'action',
      header: 'Acción',
      render: (row) => <StatusBadge tone="info">{row.action}</StatusBadge>,
    },
    {
      key: 'entity',
      header: 'Entidad',
      render: (row) => (
        <span className="font-mono text-[12px] text-[#374151]">{row.entityType}</span>
      ),
    },
    {
      key: 'ip',
      header: 'IP',
      render: (row) => (
        <span className="font-mono text-[11px] text-[#6B7280]">{row.ipAddress ?? '—'}</span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedEntry(row)}>
          Inspeccionar
        </Button>
      ),
    },
  ];

  const dailyColumns: DataTableColumn<DailyGuestReportRowDto>[] = [
    {
      key: 'room',
      header: 'Hab.',
      render: (r) => <span className="font-mono font-semibold">{r.roomNumber}</span>,
    },
    { key: 'guest', header: 'Huésped', render: (r) => r.guestFullName },
    {
      key: 'doc',
      header: 'Documento',
      render: (r) => (
        <span className="font-mono text-[12px]">
          {r.documentType} {r.documentNumber}
        </span>
      ),
    },
    {
      key: 'nat',
      header: 'Nac.',
      render: (r) => <span className="font-mono">{r.nationality}</span>,
    },
    {
      key: 'count',
      header: 'Pers.',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{r.guestsCount}</span>,
    },
    {
      key: 'dates',
      header: 'Estadía',
      render: (r) => (
        <span className="font-mono text-[11px] text-[#4B5563]">
          {r.checkInDate} → {r.checkOutDate}
        </span>
      ),
    },
    {
      key: 'pay',
      header: 'Total',
      align: 'right',
      render: (r) => (
        <span className="font-mono tabular-nums">
          {formatMoneyCents(r.totalAmountCents, r.currencyCode || currencyCode)}
        </span>
      ),
    },
  ];

  const occColumns: DataTableColumn<DailyOccupancyPointDto>[] = [
    { key: 'date', header: 'Fecha', render: (d) => <span className="font-mono">{d.date}</span> },
    {
      key: 'rooms',
      header: 'Hab. ocupadas',
      align: 'right',
      render: (d) => (
        <span className="font-mono tabular-nums">
          {d.occupiedRooms} / {d.totalCatalogRooms}
        </span>
      ),
    },
    {
      key: 'guests',
      header: 'Huéspedes',
      align: 'right',
      render: (d) => (
        <span className="font-mono tabular-nums">
          {d.guestsCount} / {d.maxGuestCapacity}
        </span>
      ),
    },
    {
      key: 'pct',
      header: 'Ocupación %',
      align: 'right',
      render: (d) => (
        <span className="font-mono font-semibold tabular-nums">
          {d.occupancyPercent.toFixed(1)}%
        </span>
      ),
    },
    {
      key: 'res',
      header: 'Reservas',
      align: 'right',
      render: (d) => <span className="font-mono tabular-nums">{d.activeReservations}</span>,
    },
  ];

  const hrsColumns: DataTableColumn<WorkedHoursRowDto>[] = [
    { key: 'emp', header: 'Empleado', render: (r) => r.employeeName },
    { key: 'area', header: 'Área', render: (r) => r.areaName },
    {
      key: 'shifts',
      header: 'Turnos',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{r.shiftCount}</span>,
    },
    {
      key: 'day',
      header: 'H. diurnas',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{r.dayHours.toFixed(2)}h</span>,
    },
    {
      key: 'night',
      header: 'H. nocturnas',
      align: 'right',
      render: (r) => <span className="font-mono tabular-nums">{r.nightHours.toFixed(2)}h</span>,
    },
    {
      key: 'total',
      header: 'Total horas',
      align: 'right',
      render: (r) => (
        <span className="font-mono font-semibold tabular-nums">{r.totalHours.toFixed(2)}h</span>
      ),
    },
  ];

  const auditExportUrl = `/api/v1/audit/export?${buildAuditFilterParams().toString()}`;
  const hrsFilterQuery = new URLSearchParams({ from: hrsFrom, to: hrsTo });
  if (hrsAreaId) hrsFilterQuery.set('areaId', hrsAreaId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Auditoría y reportes operativos
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Trazabilidad inmutable del sistema y exportaciones CSV/PDF protegidas (máx. 90 días).
          </p>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {error}
        </div>
      )}

      <div className="flex gap-1 border-b border-[#DEE2E6]">
        <button
          type="button"
          onClick={() => setTab('audit')}
          className={
            tab === 'audit'
              ? 'border-b-2 border-[#1E3A5F] px-3 py-2 text-[13px] font-semibold text-[#1E3A5F]'
              : 'border-b-2 border-transparent px-3 py-2 text-[13px] font-medium text-[#4B5563] hover:text-[#111827]'
          }
        >
          Visor de auditoría
        </button>
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={
            tab === 'reports'
              ? 'border-b-2 border-[#1E3A5F] px-3 py-2 text-[13px] font-semibold text-[#1E3A5F]'
              : 'border-b-2 border-transparent px-3 py-2 text-[13px] font-medium text-[#4B5563] hover:text-[#111827]'
          }
        >
          Reportes y exportaciones (CSV / PDF)
        </button>
      </div>

      {tab === 'audit' && (
        <div className="space-y-3">
          <Panel
            title="Filtros de auditoría"
            actions={
              <Button variant="secondary" size="sm" onClick={() => triggerDownload(auditExportUrl)}>
                Exportar CSV
              </Button>
            }
          >
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
              <Input
                placeholder="Buscar acción, entidad o usuario..."
                value={auditSearch}
                onChange={(e) => {
                  setAuditSearch(e.target.value);
                  setAuditPage(1);
                }}
              />
              <Select
                aria-label="Filtrar por actor"
                value={actorId}
                onChange={(e) => {
                  setActorId(e.target.value);
                  setAuditPage(1);
                }}
              >
                <option value="">Todos los actores</option>
                {(auditData?.filters.actors ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.email})
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filtrar por acción"
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setAuditPage(1);
                }}
              >
                <option value="">Todas las acciones</option>
                {(auditData?.filters.actions ?? []).map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filtrar por entidad"
                value={entityType}
                onChange={(e) => {
                  setEntityType(e.target.value);
                  setAuditPage(1);
                }}
              >
                <option value="">Todas las entidades</option>
                {(auditData?.filters.entityTypes ?? []).map((ent) => (
                  <option key={ent} value={ent}>
                    {ent}
                  </option>
                ))}
              </Select>
              <Input
                type="date"
                aria-label="Desde fecha"
                value={auditFrom}
                onChange={(e) => {
                  setAuditFrom(e.target.value);
                  setAuditPage(1);
                }}
              />
              <Input
                type="date"
                aria-label="Hasta fecha"
                value={auditTo}
                onChange={(e) => {
                  setAuditTo(e.target.value);
                  setAuditPage(1);
                }}
              />
              <Input
                placeholder="Request ID (UUID)"
                value={requestId}
                onChange={(e) => {
                  setRequestId(e.target.value);
                  setAuditPage(1);
                }}
              />
              <Select
                aria-label="Filas por página"
                value={auditPageSize}
                onChange={(e) => {
                  setAuditPageSize(e.target.value);
                  setAuditPage(1);
                }}
              >
                <option value="25">25 por página</option>
                <option value="50">50 por página</option>
                <option value="100">100 por página</option>
              </Select>
            </div>
          </Panel>

          <DataTable
            columns={auditColumns}
            rows={auditData?.items ?? []}
            rowKey={(r) => r.id}
            loading={auditLoading}
            emptyTitle="Sin eventos"
            emptyDescription="No hay registros de auditoría que coincidan con los filtros."
            pagination={
              auditData
                ? {
                    page: auditData.pagination.page,
                    totalPages: auditData.pagination.totalPages,
                    totalItems: auditData.pagination.totalItems,
                    onPageChange: setAuditPage,
                  }
                : undefined
            }
          />
        </div>
      )}

      {tab === 'reports' && (
        <div className="space-y-5">
          <Panel
            title="1. Huéspedes presentes del día"
            description="Planilla operativa de recepción y seguridad."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  aria-label="Fecha huéspedes"
                  className="h-8 w-auto"
                  value={dailyDate}
                  onChange={(e) => setDailyDate(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(`/api/v1/analytics/daily-guests?date=${dailyDate}&format=csv`)
                  }
                >
                  CSV
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(`/api/v1/analytics/daily-guests?date=${dailyDate}&format=pdf`)
                  }
                >
                  PDF
                </Button>
              </div>
            }
            bodyClassName="p-0"
          >
            <DataTable
              columns={dailyColumns}
              rows={dailyReport?.rows ?? []}
              rowKey={(r) => r.confirmationCode}
              loading={dailyLoading}
              emptyTitle="Sin huéspedes registrados para la fecha"
            />
          </Panel>

          <Panel
            title="2. Ocupación histórica"
            description="Serie diaria de habitaciones ocupadas, huéspedes y porcentaje (máx. 90 días)."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  aria-label="Ocupación desde"
                  className="h-8 w-auto"
                  value={occFrom}
                  onChange={(e) => setOccFrom(e.target.value)}
                />
                <Input
                  type="date"
                  aria-label="Ocupación hasta"
                  className="h-8 w-auto"
                  value={occTo}
                  onChange={(e) => setOccTo(e.target.value)}
                />
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(
                      `/api/v1/analytics/occupancy?from=${occFrom}&to=${occTo}&format=csv`,
                    )
                  }
                >
                  CSV
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(
                      `/api/v1/analytics/occupancy?from=${occFrom}&to=${occTo}&format=pdf`,
                    )
                  }
                >
                  PDF
                </Button>
              </div>
            }
          >
            {occReport && (
              <div className="mb-3">
                <KpiStrip
                  items={[
                    {
                      label: 'Promedio del período',
                      value: `${occReport.summary.averageOccupancyPercent.toFixed(1)}%`,
                      sublabel: `${occReport.summary.daysCount} días analizados`,
                    },
                    {
                      label: 'Pico de ocupación',
                      value: `${occReport.summary.peakOccupancyPercent.toFixed(1)}%`,
                      sublabel: occReport.summary.peakDate ?? '—',
                    },
                    {
                      label: 'Noches-habitación',
                      value: occReport.summary.totalRoomNights,
                      sublabel: 'Acumulado período',
                    },
                    {
                      label: 'Noches-huésped',
                      value: occReport.summary.totalGuestNights,
                      sublabel: 'Acumulado período',
                    },
                  ]}
                />
              </div>
            )}
            <DataTable
              columns={occColumns}
              rows={occReport?.days ?? []}
              rowKey={(d) => d.date}
              loading={occLoading}
              emptyTitle="Sin datos de ocupación"
            />
          </Panel>

          <Panel
            title="3. Horas trabajadas por empleado"
            description="Desglose exacto de horas diurnas y nocturnas (22:00–06:00) con recorte por cambio de mes (excluye AUSENTE)."
            actions={
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  type="date"
                  aria-label="Horas desde"
                  className="h-8 w-auto"
                  value={hrsFrom}
                  onChange={(e) => setHrsFrom(e.target.value)}
                />
                <Input
                  type="date"
                  aria-label="Horas hasta"
                  className="h-8 w-auto"
                  value={hrsTo}
                  onChange={(e) => setHrsTo(e.target.value)}
                />
                <Select
                  aria-label="Filtrar por área"
                  className="h-8 w-auto"
                  value={hrsAreaId}
                  onChange={(e) => setHrsAreaId(e.target.value)}
                >
                  <option value="">Todas las áreas</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </Select>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(
                      `/api/v1/analytics/worked-hours?${hrsFilterQuery.toString()}&format=csv`,
                    )
                  }
                >
                  CSV
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    triggerDownload(
                      `/api/v1/analytics/worked-hours?${hrsFilterQuery.toString()}&format=pdf`,
                    )
                  }
                >
                  PDF
                </Button>
              </div>
            }
          >
            {hrsReport && (
              <div className="mb-3">
                <KpiStrip
                  items={[
                    {
                      label: 'Turnos contabilizados',
                      value: hrsReport.totals.totalShifts,
                      sublabel: hrsReport.areaFilterName,
                    },
                    {
                      label: 'Horas diurnas',
                      value: `${hrsReport.totals.dayHours.toFixed(2)}h`,
                      sublabel: '06:00–22:00 hora local',
                    },
                    {
                      label: 'Horas nocturnas',
                      value: `${hrsReport.totals.nightHours.toFixed(2)}h`,
                      sublabel: '22:00–06:00 hora local',
                    },
                    {
                      label: 'Total horas',
                      value: `${hrsReport.totals.totalHours.toFixed(2)}h`,
                      sublabel: `${hrsReport.from} a ${hrsReport.to}`,
                    },
                  ]}
                />
              </div>
            )}
            <DataTable
              columns={hrsColumns}
              rows={hrsReport?.rows ?? []}
              rowKey={(r) => `${r.employeeId}:${r.areaId}`}
              loading={hrsLoading}
              emptyTitle="Sin turnos contabilizados en el período"
            />
          </Panel>
        </div>
      )}

      <AuditDetailModal
        entry={selectedEntry}
        timezone={timezone}
        onClose={() => setSelectedEntry(null)}
      />
    </div>
  );
}
