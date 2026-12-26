'use client';

import type { ShiftDto, ShiftStatus, UserRole, WorkAreaDto } from '@ghr/shared';
import { getIsoWeekRange, getMonthGridRange, parseDateOnly, shiftDateOnly } from '@ghr/shared';
import { Button, Panel, Select, StatusBadge } from '@ghr/ui';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiRequest, ClientApiError } from '@/lib/http/client-api';
import { DuplicateWeekModal } from './duplicate-week-modal';
import { type RosterEmployeeOption, ShiftFormModal } from './shift-form-modal';
import { ShiftHistoryModal } from './shift-history-modal';

interface RosterWorkspaceProps {
  currentUserId: string;
  userRole: UserRole;
  timezone: string;
  todayDate: string;
  allowEmployeeAreaRosterView: boolean;
  areas: WorkAreaDto[];
  employees: RosterEmployeeOption[];
}

const WEEKDAY_SHORT = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

const STATUS_BADGE: Record<
  ShiftStatus,
  { label: string; tone: 'success' | 'info' | 'warning' | 'danger' | 'neutral' }
> = {
  SCHEDULED: { label: 'Programado', tone: 'neutral' },
  CONFIRMED: { label: 'Confirmado', tone: 'success' },
  COVERED: { label: 'Cubierto', tone: 'info' },
  SWAP_PENDING: { label: 'Cambio pend.', tone: 'warning' },
  ABSENT: { label: 'Ausente', tone: 'danger' },
};

function formatDayHeader(dateStr: string): string {
  const { month, day } = parseDateOnly(dateStr);
  return `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}`;
}

function getYearMonth(dateStr: string): string {
  return dateStr.slice(0, 7);
}

function shiftYearMonth(yearMonth: string, deltaMonths: number): string {
  const [yStr, mStr] = yearMonth.split('-');
  const date = new Date(Date.UTC(Number(yStr), Number(mStr) - 1 + deltaMonths, 1, 12, 0, 0));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function RosterWorkspace({
  currentUserId,
  userRole,
  timezone,
  todayDate,
  allowEmployeeAreaRosterView,
  areas,
  employees,
}: RosterWorkspaceProps) {
  const canManage = userRole === 'OWNER';
  const canSeeHistory = userRole === 'OWNER' || userRole === 'MANAGER';

  const [viewMode, setViewMode] = useState<'week' | 'month'>('week');
  const [groupBy, setGroupBy] = useState<'area' | 'employee'>('area');
  const [anchorDate, setAnchorDate] = useState(todayDate);
  const [selectedMonthDay, setSelectedMonthDay] = useState(todayDate);

  const [areaFilter, setAreaFilter] = useState('');
  const [employeeFilter, setEmployeeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [onlyOwnForEmployee, setOnlyOwnForEmployee] = useState(true);

  const [shifts, setShifts] = useState<ShiftDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formInitialDate, setFormInitialDate] = useState(todayDate);
  const [editingShift, setEditingShift] = useState<ShiftDto | null>(null);
  const [historyShift, setHistoryShift] = useState<ShiftDto | null>(null);
  const [duplicateOpen, setDuplicateOpen] = useState(false);

  const weekRange = useMemo(() => getIsoWeekRange(anchorDate), [anchorDate]);
  const monthRange = useMemo(() => getMonthGridRange(getYearMonth(anchorDate)), [anchorDate]);

  const activeRange = useMemo(() => {
    if (viewMode === 'week') {
      return { from: weekRange.startDate, to: weekRange.endDate };
    }
    return { from: monthRange.gridStart, to: monthRange.gridEnd };
  }, [viewMode, weekRange, monthRange]);

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({
        from: activeRange.from,
        to: activeRange.to,
        includeCarryover: 'true',
      });
      if (areaFilter) params.set('areaId', areaFilter);
      if (statusFilter) params.set('status', statusFilter);

      if (userRole === 'EMPLOYEE') {
        if (!allowEmployeeAreaRosterView || onlyOwnForEmployee) {
          params.set('employeeId', currentUserId);
        }
      } else if (employeeFilter) {
        params.set('employeeId', employeeFilter);
      }

      const res = await apiRequest<{ shifts: ShiftDto[] }>(
        `/api/v1/roster/shifts?${params.toString()}`,
      );
      setShifts(res.shifts);
    } catch (err: unknown) {
      setError(err instanceof ClientApiError ? err.message : 'No se pudo cargar el roster.');
    } finally {
      setLoading(false);
    }
  }, [
    activeRange.from,
    activeRange.to,
    areaFilter,
    statusFilter,
    employeeFilter,
    userRole,
    allowEmployeeAreaRosterView,
    onlyOwnForEmployee,
    currentUserId,
  ]);

  useEffect(() => {
    void loadShifts();
  }, [loadShifts]);

  const carryoverShifts = useMemo(() => shifts.filter((s) => s.isCarryover), [shifts]);
  const mainShifts = useMemo(() => shifts.filter((s) => !s.isCarryover), [shifts]);

  const weeklyRows = useMemo(() => {
    const map = new Map<
      string,
      {
        id: string;
        title: string;
        subtitle: string;
        colorHex?: string;
        shifts: ShiftDto[];
        totalMinutes: number;
      }
    >();

    for (const shift of mainShifts) {
      const key = groupBy === 'area' ? shift.areaId : shift.employeeId;
      const existing = map.get(key);
      if (existing) {
        existing.shifts.push(shift);
        existing.totalMinutes += shift.durationMinutes;
      } else {
        map.set(key, {
          id: key,
          title: groupBy === 'area' ? shift.areaName : shift.employeeName,
          subtitle: groupBy === 'area' ? shift.areaCode : shift.areaName,
          colorHex: groupBy === 'area' ? shift.areaColorHex : undefined,
          shifts: [shift],
          totalMinutes: shift.durationMinutes,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => a.title.localeCompare(b.title, 'es'));
  }, [mainShifts, groupBy]);

  const shiftsByDay = useMemo(() => {
    const grouped = new Map<string, ShiftDto[]>();
    for (const shift of mainShifts) {
      const list = grouped.get(shift.workDate) ?? [];
      list.push(shift);
      grouped.set(shift.workDate, list);
    }
    return grouped;
  }, [mainShifts]);

  const periodLabel = useMemo(() => {
    if (viewMode === 'week') {
      return `Semana ${formatDayHeader(weekRange.startDate)} – ${formatDayHeader(weekRange.endDate)}`;
    }
    const { year, month } = parseDateOnly(monthRange.monthStart);
    return `${MONTH_NAMES[month - 1] ?? ''} ${year}`;
  }, [viewMode, weekRange, monthRange]);

  function navigatePeriod(direction: -1 | 1) {
    if (viewMode === 'week') {
      setAnchorDate(shiftDateOnly(anchorDate, direction * 7));
    } else {
      const nextYm = shiftYearMonth(getYearMonth(anchorDate), direction);
      const nextDate = `${nextYm}-01`;
      setAnchorDate(nextDate);
      setSelectedMonthDay(nextDate);
    }
  }

  function buildExportUrl(format: 'csv' | 'pdf'): string {
    const from = viewMode === 'week' ? weekRange.startDate : monthRange.monthStart;
    const to = viewMode === 'week' ? weekRange.endDate : monthRange.monthEnd;
    const params = new URLSearchParams({ format, from, to });
    if (areaFilter) params.set('areaId', areaFilter);
    if (userRole === 'EMPLOYEE') {
      if (!allowEmployeeAreaRosterView || onlyOwnForEmployee) {
        params.set('employeeId', currentUserId);
      }
    } else if (employeeFilter) {
      params.set('employeeId', employeeFilter);
    }
    return `/api/v1/roster/export?${params.toString()}`;
  }

  function openNewShift(dateStr: string) {
    setEditingShift(null);
    setFormInitialDate(dateStr);
    setFormOpen(true);
  }

  const selectedDayShifts = shiftsByDay.get(selectedMonthDay) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Roster de personal
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Horarios 24/7 en zona horaria <span className="font-mono">{timezone}</span>. Turnos
            nocturnos marcados con <span className="font-mono">+1d</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <a
            href={buildExportUrl('csv')}
            className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
          >
            Exportar CSV
          </a>
          <a
            href={buildExportUrl('pdf')}
            className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-2.5 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
          >
            Exportar PDF
          </a>
          {canManage && (
            <>
              {viewMode === 'week' && (
                <Button variant="secondary" size="sm" onClick={() => setDuplicateOpen(true)}>
                  Duplicar semana
                </Button>
              )}
              <Button size="sm" onClick={() => openNewShift(anchorDate)}>
                Nuevo turno
              </Button>
            </>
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

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-[#DEE2E6] bg-white p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[4px] border border-[#CED4DA] bg-[#F8F9FA] p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`rounded-[2px] px-2.5 py-1 text-[12px] font-medium ${
                viewMode === 'week' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Semana
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`rounded-[2px] px-2.5 py-1 text-[12px] font-medium ${
                viewMode === 'month' ? 'bg-[#1E3A5F] text-white' : 'text-[#374151] hover:bg-white'
              }`}
            >
              Mes
            </button>
          </div>

          <div className="flex items-center gap-1">
            <Button variant="secondary" size="sm" onClick={() => navigatePeriod(-1)}>
              Anterior
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setAnchorDate(todayDate);
                setSelectedMonthDay(todayDate);
              }}
            >
              Hoy
            </Button>
            <Button variant="secondary" size="sm" onClick={() => navigatePeriod(1)}>
              Siguiente
            </Button>
          </div>

          <span className="ml-1 font-mono text-[13px] font-semibold tabular-nums text-[#111827]">
            {periodLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === 'week' && userRole !== 'EMPLOYEE' && (
            <Select
              aria-label="Agrupar filas"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as 'area' | 'employee')}
              className="h-8 w-auto text-[12px]"
            >
              <option value="area">Agrupar por área</option>
              <option value="employee">Agrupar por empleado</option>
            </Select>
          )}

          {userRole !== 'EMPLOYEE' && (
            <>
              <Select
                aria-label="Filtrar por área"
                value={areaFilter}
                onChange={(e) => setAreaFilter(e.target.value)}
                className="h-8 w-auto text-[12px]"
              >
                <option value="">Todas las áreas</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="Filtrar por empleado"
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
                className="h-8 w-auto text-[12px]"
              >
                <option value="">Todo el personal</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName}
                  </option>
                ))}
              </Select>
            </>
          )}

          {userRole === 'EMPLOYEE' && allowEmployeeAreaRosterView && (
            <label className="flex items-center gap-1.5 text-[12px] text-[#374151]">
              <input
                type="checkbox"
                checked={!onlyOwnForEmployee}
                onChange={(e) => setOnlyOwnForEmployee(!e.target.checked)}
                className="h-3.5 w-3.5 rounded-[2px] border-[#CED4DA]"
              />
              Ver turnos de mi área
            </label>
          )}

          <Select
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-8 w-auto text-[12px]"
          >
            <option value="">Todos los estados</option>
            <option value="SCHEDULED">Programado</option>
            <option value="CONFIRMED">Confirmado</option>
            <option value="COVERED">Cubierto</option>
            <option value="SWAP_PENDING">Cambio pendiente</option>
            <option value="ABSENT">Ausente</option>
          </Select>
        </div>
      </div>

      {carryoverShifts.length > 0 && (
        <div className="rounded-[4px] border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[12px] text-[#1E3A5F]">
          <span className="font-semibold">Turnos nocturnos provenientes del día anterior: </span>
          {carryoverShifts.map((s) => (
            <span key={s.id} className="mr-3 font-mono tabular-nums">
              {s.employeeName} ({s.areaName} · {s.workDate} {s.localStartTime}–{s.localEndTime})
            </span>
          ))}
        </div>
      )}

      {error ? (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] p-4 text-[13px] text-[#991B1B]"
        >
          <p className="font-medium">No se pudo cargar el roster</p>
          <p className="mt-1 text-[12px]">{error}</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-3"
            onClick={() => {
              void loadShifts();
            }}
          >
            Reintentar
          </Button>
        </div>
      ) : loading ? (
        <div className="rounded-[4px] border border-[#DEE2E6] bg-white p-6 text-center text-[13px] text-[#6B7280]">
          Cargando grilla de turnos...
        </div>
      ) : viewMode === 'week' ? (
        <div className="overflow-hidden rounded-[4px] border border-[#DEE2E6] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA]">
                  <th className="w-[180px] border-r border-[#DEE2E6] px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                    {groupBy === 'area' ? 'Área' : 'Empleado'}
                  </th>
                  {weekRange.days.map((dayStr, idx) => {
                    const isToday = dayStr === todayDate;
                    return (
                      <th
                        key={dayStr}
                        className={`border-r border-[#DEE2E6] px-2.5 py-2 last:border-r-0 ${
                          isToday ? 'bg-[#EBF1F6]' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[#111827]">
                            {WEEKDAY_SHORT[idx]}{' '}
                            <span className="font-mono tabular-nums">
                              {formatDayHeader(dayStr)}
                            </span>
                          </span>
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => openNewShift(dayStr)}
                              aria-label={`Nuevo turno el ${dayStr}`}
                              className="rounded-[2px] border border-transparent px-1 font-mono text-[12px] text-[#4B5563] hover:border-[#CED4DA] hover:bg-white hover:text-[#111827]"
                            >
                              +
                            </button>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DEE2E6]">
                {weeklyRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center">
                      <p className="text-[13px] font-medium text-[#111827]">
                        Sin turnos asignados en esta semana
                      </p>
                      <p className="mt-1 text-[12px] text-[#6B7280]">
                        {canManage
                          ? 'Creá un turno nuevo o duplicá una semana anterior.'
                          : 'No tenés turnos programados para este período.'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  weeklyRows.map((row) => (
                    <tr key={row.id} className="align-top">
                      <td className="border-r border-[#DEE2E6] bg-[#F8F9FA]/50 px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          {row.colorHex && (
                            <span
                              aria-hidden="true"
                              className="h-2.5 w-2.5 shrink-0 rounded-[2px]"
                              style={{ backgroundColor: row.colorHex }}
                            />
                          )}
                          <span className="font-semibold text-[#111827]">{row.title}</span>
                        </div>
                        <p className="mt-0.5 font-mono text-[11px] tabular-nums text-[#6B7280]">
                          {row.subtitle} · {(row.totalMinutes / 60).toFixed(1)} h
                        </p>
                      </td>
                      {weekRange.days.map((dayStr) => {
                        const cellShifts = row.shifts.filter((s) => s.workDate === dayStr);
                        const isToday = dayStr === todayDate;
                        return (
                          <td
                            key={dayStr}
                            className={`border-r border-[#DEE2E6] p-1.5 last:border-r-0 ${
                              isToday ? 'bg-[#EBF1F6]/30' : ''
                            }`}
                          >
                            <div className="space-y-1.5">
                              {cellShifts.map((shift) => {
                                const badge = STATUS_BADGE[shift.status];
                                return (
                                  <div
                                    key={shift.id}
                                    className="rounded-[2px] border border-[#DEE2E6] bg-white p-1.5"
                                    style={{ borderLeft: `3px solid ${shift.areaColorHex}` }}
                                  >
                                    <div className="flex items-center justify-between gap-1">
                                      <span className="font-mono text-[11px] font-semibold tabular-nums text-[#111827]">
                                        {shift.localStartTime}–{shift.localEndTime}
                                        {shift.crossesMidnight && (
                                          <span className="ml-1 text-[#1D4ED8]">+1d</span>
                                        )}
                                      </span>
                                      <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                                    </div>
                                    <p className="mt-1 truncate text-[12px] font-medium text-[#111827]">
                                      {groupBy === 'area' ? shift.employeeName : shift.areaName}
                                    </p>
                                    {shift.notes && (
                                      <p className="mt-0.5 truncate text-[11px] text-[#6B7280]">
                                        {shift.notes}
                                      </p>
                                    )}
                                    {(canManage || canSeeHistory) && (
                                      <div className="mt-1.5 flex items-center gap-2 border-t border-[#F1F3F5] pt-1 text-[11px]">
                                        {canManage && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              setEditingShift(shift);
                                              setFormOpen(true);
                                            }}
                                            className="font-medium text-[#1E3A5F] hover:underline"
                                          >
                                            Editar
                                          </button>
                                        )}
                                        {canSeeHistory && (
                                          <button
                                            type="button"
                                            onClick={() => setHistoryShift(shift)}
                                            className="text-[#4B5563] hover:underline"
                                          >
                                            Historial
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="overflow-hidden rounded-[4px] border border-[#DEE2E6] bg-white xl:col-span-2">
            <div className="grid grid-cols-7 border-b border-[#DEE2E6] bg-[#F8F9FA]">
              {WEEKDAY_SHORT.map((label) => (
                <div
                  key={label}
                  className="border-r border-[#DEE2E6] px-2 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563] last:border-r-0"
                >
                  {label}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 divide-x divide-y divide-[#DEE2E6]">
              {monthRange.days.map((dayStr) => {
                const inMonth = dayStr >= monthRange.monthStart && dayStr <= monthRange.monthEnd;
                const dayShifts = shiftsByDay.get(dayStr) ?? [];
                const isSelected = dayStr === selectedMonthDay;
                const isToday = dayStr === todayDate;
                return (
                  <button
                    key={dayStr}
                    type="button"
                    onClick={() => setSelectedMonthDay(dayStr)}
                    className={`min-h-[86px] p-1.5 text-left align-top transition-colors ${
                      !inMonth ? 'bg-[#F8F9FA] text-[#9CA3AF]' : 'bg-white hover:bg-[#F8F9FA]'
                    } ${isSelected ? 'ring-2 ring-inset ring-[#1E3A5F]' : ''}`}
                  >
                    <div className="flex items-center justify-between">
                      <span
                        className={`font-mono text-[11px] tabular-nums ${
                          isToday ? 'font-bold text-[#1D4ED8]' : 'font-medium'
                        }`}
                      >
                        {dayStr.slice(8, 10)}
                      </span>
                      {dayShifts.length > 0 && (
                        <span className="rounded-[2px] bg-[#EBF1F6] px-1 font-mono text-[10px] font-semibold text-[#1E3A5F]">
                          {dayShifts.length}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 space-y-0.5">
                      {dayShifts.slice(0, 2).map((s) => (
                        <div
                          key={s.id}
                          className="truncate rounded-[2px] border border-[#E9ECEF] bg-[#F8F9FA] px-1 py-0.5 font-mono text-[10px] text-[#111827]"
                          style={{ borderLeft: `2px solid ${s.areaColorHex}` }}
                        >
                          {s.localStartTime} {s.employeeName.split(' ')[0]}
                        </div>
                      ))}
                      {dayShifts.length > 2 && (
                        <p className="text-[10px] text-[#6B7280]">+{dayShifts.length - 2} más</p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <Panel
            title={`Detalle jornada ${selectedMonthDay}`}
            description={`${selectedDayShifts.length} turno(s) asignado(s)`}
            actions={
              canManage ? (
                <Button size="sm" onClick={() => openNewShift(selectedMonthDay)}>
                  Agregar
                </Button>
              ) : undefined
            }
          >
            {selectedDayShifts.length === 0 ? (
              <p className="py-4 text-[12px] text-[#6B7280]">
                Sin turnos programados para esta fecha.
              </p>
            ) : (
              <ul className="divide-y divide-[#E9ECEF]">
                {selectedDayShifts.map((shift) => {
                  const badge = STATUS_BADGE[shift.status];
                  return (
                    <li key={shift.id} className="space-y-1 py-2.5 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold tabular-nums text-[#111827]">
                          {shift.localStartTime}–{shift.localEndTime}
                          {shift.crossesMidnight ? ' (+1d)' : ''}
                        </span>
                        <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>
                      </div>
                      <p className="font-medium text-[#111827]">{shift.employeeName}</p>
                      <p className="text-[#4B5563]">{shift.areaName}</p>
                      {shift.notes && <p className="text-[11px] text-[#6B7280]">{shift.notes}</p>}
                      {(canManage || canSeeHistory) && (
                        <div className="flex items-center gap-3 pt-1 text-[11px]">
                          {canManage && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingShift(shift);
                                setFormOpen(true);
                              }}
                              className="font-medium text-[#1E3A5F] hover:underline"
                            >
                              Editar / Reasignar
                            </button>
                          )}
                          {canSeeHistory && (
                            <button
                              type="button"
                              onClick={() => setHistoryShift(shift)}
                              className="text-[#4B5563] hover:underline"
                            >
                              Ver historial
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {canManage && (
        <>
          <ShiftFormModal
            open={formOpen}
            initialDate={formInitialDate}
            editingShift={editingShift}
            areas={areas}
            employees={employees}
            onClose={() => setFormOpen(false)}
            onSaved={() => {
              setNotice('Roster actualizado correctamente.');
              void loadShifts();
            }}
            onOpenHistory={(shift) => {
              setFormOpen(false);
              setHistoryShift(shift);
            }}
          />

          <DuplicateWeekModal
            open={duplicateOpen}
            sourceWeekStart={weekRange.startDate}
            areas={areas}
            defaultAreaId={areaFilter}
            onClose={() => setDuplicateOpen(false)}
            onDuplicated={(count, targetWeek) => {
              setNotice(`Se duplicaron ${count} turnos en la semana del ${targetWeek}.`);
              setAnchorDate(targetWeek);
              void loadShifts();
            }}
          />
        </>
      )}

      <ShiftHistoryModal
        shift={historyShift}
        timezone={timezone}
        onClose={() => setHistoryShift(null)}
      />
    </div>
  );
}
