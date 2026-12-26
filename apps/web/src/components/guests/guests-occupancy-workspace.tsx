'use client';

import type {
  GuestDto,
  OccupancyDashboardDto,
  PaginatedResult,
  ReservationDto,
  RoomDto,
  RoomStatus,
  UserRole,
} from '@ghr/shared';
import {
  formatMoneyCents,
  getTodayDateOnlyInTimeZone,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RESERVATION_STATUSES,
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
import { AnonymizeGuestModal, GuestFormModal } from './guest-form-modal';
import {
  DOCUMENT_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONES,
  RESERVATION_STATUS_LABELS,
  RESERVATION_STATUS_TONES,
  ROOM_STATUS_LABELS,
  ROOM_STATUS_TONES,
  ROOM_TYPE_LABELS,
} from './guest-labels';
import { ReservationDetailModal } from './reservation-detail-modal';
import { ReservationFormModal } from './reservation-form-modal';
import { RoomFormModal } from './room-form-modal';

interface GuestsOccupancyWorkspaceProps {
  userRole: UserRole;
  canRecordPayments: boolean;
  canManageRooms: boolean;
  canAnonymizeGuests: boolean;
  canViewRevenue: boolean;
  currencyCode: string;
  timezone: string;
}

type TabKey = 'occupancy' | 'reservations' | 'rooms' | 'guests';

export function GuestsOccupancyWorkspace({
  userRole,
  canRecordPayments,
  canManageRooms,
  canAnonymizeGuests,
  canViewRevenue,
  currencyCode,
  timezone,
}: GuestsOccupancyWorkspaceProps) {
  const [tab, setTab] = useState<TabKey>('occupancy');
  const [notice, setNotice] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [dashboard, setDashboard] = useState<OccupancyDashboardDto | null>(null);
  const [rooms, setRooms] = useState<RoomDto[]>([]);
  const [currentGuests, setCurrentGuests] = useState<PaginatedResult<ReservationDto> | null>(null);
  const [reservations, setReservations] = useState<PaginatedResult<ReservationDto> | null>(null);
  const [guestsList, setGuestsList] = useState<PaginatedResult<GuestDto> | null>(null);
  const [loading, setLoading] = useState(true);

  const [occSearch, setOccSearch] = useState('');
  const [occNat, setOccNat] = useState('');
  const [occRoomId, setOccRoomId] = useState('');
  const [occPayStatus, setOccPayStatus] = useState('');
  const [occFrom, setOccFrom] = useState('');
  const [occTo, setOccTo] = useState('');
  const [occPage, setOccPage] = useState(1);

  const [resStatus, setResStatus] = useState('');
  const [resPayStatus, setResPayStatus] = useState('');
  const [resSearch, setResSearch] = useState('');
  const [resPage, setResPage] = useState(1);

  const [guestSearch, setGuestSearch] = useState('');
  const [guestNat, setGuestNat] = useState('');
  const [guestPage, setGuestPage] = useState(1);

  const [showRoomModal, setShowRoomModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomDto | null>(null);
  const [showGuestModal, setShowGuestModal] = useState(false);
  const [editingGuest, setEditingGuest] = useState<GuestDto | null>(null);
  const [anonymizingGuest, setAnonymizingGuest] = useState<GuestDto | null>(null);
  const [showReservationModal, setShowReservationModal] = useState(false);
  const [selectedReservationId, setSelectedReservationId] = useState<string | null>(null);

  const todayDate = dashboard?.date ?? getTodayDateOnlyInTimeZone(timezone);

  const loadRooms = useCallback(async () => {
    const res = await apiRequest<{ items: RoomDto[] }>('/api/v1/rooms');
    setRooms(res.items);
  }, []);

  const loadOccupancy = useCallback(async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      const params = new URLSearchParams({
        currentOnly: 'true',
        page: String(occPage),
        pageSize: '20',
      });
      if (occSearch.trim()) params.set('search', occSearch.trim());
      if (occNat.trim().length === 2) params.set('nationality', occNat.trim().toUpperCase());
      if (occRoomId) params.set('roomId', occRoomId);
      if (occPayStatus) params.set('paymentStatus', occPayStatus);
      if (occFrom) params.set('from', occFrom);
      if (occTo) params.set('to', occTo);

      const [dashRes, curRes, roomsRes] = await Promise.all([
        apiRequest<{ dashboard: OccupancyDashboardDto }>('/api/v1/occupancy/dashboard'),
        apiRequest<PaginatedResult<ReservationDto>>(`/api/v1/reservations?${params.toString()}`),
        apiRequest<{ items: RoomDto[] }>('/api/v1/rooms'),
      ]);
      setDashboard(dashRes.dashboard);
      setCurrentGuests(curRes);
      setRooms(roomsRes.items);
    } catch (err: unknown) {
      setGlobalError(err instanceof ClientApiError ? err.message : 'Error al cargar ocupación.');
    } finally {
      setLoading(false);
    }
  }, [occPage, occSearch, occNat, occRoomId, occPayStatus, occFrom, occTo]);

  const loadReservations = useCallback(async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      const params = new URLSearchParams({ page: String(resPage), pageSize: '20' });
      if (resStatus) params.set('status', resStatus);
      if (resPayStatus) params.set('paymentStatus', resPayStatus);
      if (resSearch.trim()) params.set('search', resSearch.trim());
      const res = await apiRequest<PaginatedResult<ReservationDto>>(
        `/api/v1/reservations?${params.toString()}`,
      );
      setReservations(res);
    } catch (err: unknown) {
      setGlobalError(err instanceof ClientApiError ? err.message : 'Error al cargar reservas.');
    } finally {
      setLoading(false);
    }
  }, [resPage, resStatus, resPayStatus, resSearch]);

  const loadGuests = useCallback(async () => {
    setLoading(true);
    setGlobalError(null);
    try {
      const params = new URLSearchParams({
        page: String(guestPage),
        pageSize: '20',
        includeAnonymized: userRole === 'OWNER' ? 'true' : 'false',
      });
      if (guestSearch.trim()) params.set('search', guestSearch.trim());
      if (guestNat.trim().length === 2) params.set('nationality', guestNat.trim().toUpperCase());
      const res = await apiRequest<PaginatedResult<GuestDto>>(
        `/api/v1/guests?${params.toString()}`,
      );
      setGuestsList(res);
    } catch (err: unknown) {
      setGlobalError(err instanceof ClientApiError ? err.message : 'Error al cargar huéspedes.');
    } finally {
      setLoading(false);
    }
  }, [guestPage, guestSearch, guestNat, userRole]);

  useEffect(() => {
    if (tab === 'occupancy') void loadOccupancy();
    else if (tab === 'reservations') void loadReservations();
    else if (tab === 'rooms') {
      setLoading(true);
      void loadRooms()
        .catch((err: unknown) => {
          setGlobalError(
            err instanceof ClientApiError ? err.message : 'Error al cargar habitaciones.',
          );
        })
        .finally(() => setLoading(false));
    } else void loadGuests();
  }, [tab, loadOccupancy, loadReservations, loadRooms, loadGuests]);

  async function refreshCurrentTab(message?: string) {
    if (message) setNotice(message);
    if (tab === 'occupancy') await loadOccupancy();
    else if (tab === 'reservations') await loadReservations();
    else if (tab === 'rooms') await loadRooms();
    else await loadGuests();
  }

  async function handleQuickRoomStatus(room: RoomDto, nextStatus: RoomStatus) {
    setGlobalError(null);
    try {
      await apiRequest(`/api/v1/rooms/${room.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus, expectedVersion: room.version },
      });
      setNotice(`Habitación ${room.roomNumber} actualizada a ${ROOM_STATUS_LABELS[nextStatus]}.`);
      await loadRooms();
    } catch (err: unknown) {
      setGlobalError(err instanceof ClientApiError ? err.message : 'No se pudo cambiar el estado.');
    }
  }

  const reservationColumns: DataTableColumn<ReservationDto>[] = [
    {
      key: 'code',
      header: 'Código / Hab.',
      render: (row) => (
        <div>
          <p className="font-mono text-[12px] font-medium text-[#111827]">{row.confirmationCode}</p>
          <p className="font-mono text-[11px] text-[#6B7280]">Hab. {row.roomNumber}</p>
        </div>
      ),
    },
    {
      key: 'guest',
      header: 'Huésped',
      render: (row) => (
        <div>
          <p className="font-medium text-[#111827]">{row.guestFullName}</p>
          <p className="font-mono text-[11px] text-[#6B7280]">
            {row.guestNationality} · {row.guestsCount} pers.
          </p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Estadía',
      render: (row) => (
        <span className="font-mono text-[12px] tabular-nums text-[#4B5563]">
          {row.checkInDate} → {row.checkOutDate}
        </span>
      ),
    },
    {
      key: 'payment',
      header: 'Pago',
      render: (row) => (
        <div className="space-y-0.5">
          <StatusBadge tone={PAYMENT_STATUS_TONES[row.paymentStatus]}>
            {PAYMENT_STATUS_LABELS[row.paymentStatus]}
          </StatusBadge>
          <p className="font-mono text-[10px] text-[#6B7280]">
            {PAYMENT_METHOD_LABELS[row.paymentMethod]}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => (
        <StatusBadge tone={RESERVATION_STATUS_TONES[row.status]}>
          {RESERVATION_STATUS_LABELS[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <Button size="sm" variant="secondary" onClick={() => setSelectedReservationId(row.id)}>
          Ver / Gestionar
        </Button>
      ),
    },
  ];

  const roomColumns: DataTableColumn<RoomDto>[] = [
    {
      key: 'number',
      header: 'Habitación',
      render: (row) => (
        <span className="font-mono text-[13px] font-semibold text-[#111827]">{row.roomNumber}</span>
      ),
    },
    { key: 'floor', header: 'Piso / Ala', render: (row) => row.floorOrWing },
    { key: 'type', header: 'Tipo', render: (row) => ROOM_TYPE_LABELS[row.roomType] },
    {
      key: 'capacity',
      header: 'Cap. máx.',
      render: (row) => <span className="font-mono tabular-nums">{row.maxCapacity} pers.</span>,
    },
    {
      key: 'status',
      header: 'Estado',
      render: (row) => (
        <StatusBadge tone={ROOM_STATUS_TONES[row.status]}>
          {ROOM_STATUS_LABELS[row.status]}
        </StatusBadge>
      ),
    },
    {
      key: 'housekeeping',
      header: 'Limpieza',
      render: (row) => {
        const map = {
          DIRTY: { label: 'Sucia', tone: 'danger' as const },
          CLEANING: { label: 'En limpieza', tone: 'warning' as const },
          CLEAN: { label: 'Limpia', tone: 'info' as const },
          INSPECTED: { label: 'Inspeccionada', tone: 'success' as const },
          OUT_OF_ORDER: { label: 'Fuera serv.', tone: 'neutral' as const },
        };
        const info = map[row.housekeepingStatus];
        return <StatusBadge tone={info.tone}>{info.label}</StatusBadge>;
      },
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {row.status === 'AVAILABLE' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleQuickRoomStatus(row, 'MAINTENANCE')}
            >
              A mant.
            </Button>
          )}
          {row.status === 'MAINTENANCE' && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void handleQuickRoomStatus(row, 'AVAILABLE')}
            >
              Habilitar
            </Button>
          )}
          {canManageRooms && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setEditingRoom(row);
                setShowRoomModal(true);
              }}
            >
              Editar
            </Button>
          )}
        </div>
      ),
    },
  ];

  const guestColumns: DataTableColumn<GuestDto>[] = [
    {
      key: 'name',
      header: 'Nombre completo',
      render: (row) => (
        <div>
          <p className="font-medium text-[#111827]">{row.fullName}</p>
          {row.anonymizedAt && <StatusBadge tone="neutral">Anonimizado</StatusBadge>}
        </div>
      ),
    },
    {
      key: 'doc',
      header: 'Documento',
      render: (row) => (
        <span className="font-mono text-[12px] text-[#4B5563]">
          {DOCUMENT_TYPE_LABELS[row.documentType]} {row.documentNumber}
        </span>
      ),
    },
    {
      key: 'nationality',
      header: 'Nac.',
      render: (row) => <span className="font-mono text-[12px]">{row.nationality}</span>,
    },
    {
      key: 'contact',
      header: 'Contacto',
      render: (row) => (
        <span className="text-[12px] text-[#4B5563]">{row.phone ?? row.email ?? '—'}</span>
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          {!row.anonymizedAt && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setEditingGuest(row);
                setShowGuestModal(true);
              }}
            >
              Editar
            </Button>
          )}
          {canAnonymizeGuests && !row.anonymizedAt && (
            <Button size="sm" variant="danger" onClick={() => setAnonymizingGuest(row)}>
              Anonimizar
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Huéspedes y ocupación
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Inventario de habitaciones, reservas sin overbooking, check-in/out e ingresos del día.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setEditingGuest(null);
              setShowGuestModal(true);
            }}
          >
            + Huésped
          </Button>
          {canManageRooms && (
            <Button
              variant="secondary"
              onClick={() => {
                setEditingRoom(null);
                setShowRoomModal(true);
              }}
            >
              + Habitación
            </Button>
          )}
          <Button onClick={() => setShowReservationModal(true)}>+ Nueva reserva</Button>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-[4px] border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-[12px] text-[#166534]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="text-[11px] underline hover:no-underline"
          >
            Ocultar
          </button>
        </div>
      )}

      {globalError && (
        <div
          role="alert"
          className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
        >
          {globalError}
        </div>
      )}

      <div className="flex flex-wrap gap-1 border-b border-[#DEE2E6]">
        {(
          [
            ['occupancy', 'Ocupación'],
            ['reservations', 'Reservas'],
            ['rooms', 'Habitaciones'],
            ['guests', 'Huéspedes'],
          ] as [TabKey, string][]
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={
              tab === key
                ? 'border-b-2 border-[#1E3A5F] px-3 py-2 text-[13px] font-semibold text-[#1E3A5F]'
                : 'border-b-2 border-transparent px-3 py-2 text-[13px] font-medium text-[#4B5563] hover:text-[#111827]'
            }
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'occupancy' && (
        <div className="space-y-4">
          {dashboard && (
            <KpiStrip
              items={[
                {
                  label: 'Ocupación actual',
                  value: `${dashboard.occupancyPercent}%`,
                  sublabel: `${dashboard.presentGuests} / ${dashboard.maxGuestCapacity} huéspedes`,
                },
                {
                  label: 'Habitaciones',
                  value: `${dashboard.rooms.occupied} / ${dashboard.rooms.totalCatalogRooms}`,
                  sublabel: `${dashboard.rooms.available} disp. · ${dashboard.rooms.reserved} res. · ${dashboard.rooms.maintenance} mant.`,
                },
                {
                  label: 'Llegadas / Salidas hoy',
                  value: `${dashboard.today.arrivalsPending} / ${dashboard.today.departuresPending}`,
                  sublabel: `${dashboard.today.checkInsCompleted} in · ${dashboard.today.checkOutsCompleted} out realizados`,
                },
                {
                  label: canViewRevenue ? 'Ingresos del día' : 'Reservas activas',
                  value:
                    canViewRevenue && dashboard.todayRevenue
                      ? formatMoneyCents(dashboard.todayRevenue.totalCents, dashboard.currencyCode)
                      : dashboard.activeReservationsCount,
                  sublabel: canViewRevenue
                    ? `Fecha hotel: ${dashboard.date}`
                    : 'Check-ins en curso',
                },
              ]}
            />
          )}

          {canViewRevenue && dashboard?.todayRevenue && (
            <Panel
              title="Ingresos del día por método de pago"
              description={`Cobros recibidos el ${dashboard.date} (${dashboard.timezone}).`}
            >
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                {PAYMENT_METHODS.map((method) => (
                  <div
                    key={method}
                    className="rounded-[4px] border border-[#DEE2E6] bg-[#F8F9FA] p-2.5"
                  >
                    <p className="text-[11px] font-medium uppercase text-[#6B7280]">
                      {PAYMENT_METHOD_LABELS[method]}
                    </p>
                    <p className="mt-1 font-mono text-[13px] font-semibold tabular-nums text-[#111827]">
                      {formatMoneyCents(
                        dashboard.todayRevenue?.byMethod[method] ?? 0,
                        dashboard.currencyCode,
                      )}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Panel
              title="Movimientos de hoy"
              description="Llegadas pendientes y salidas esperadas."
              bodyClassName="p-0"
            >
              <DataTable
                columns={reservationColumns.slice(0, 5)}
                rows={dashboard?.todayMovements ?? []}
                rowKey={(r) => r.id}
                loading={loading}
                emptyTitle="Sin movimientos pendientes hoy"
                emptyDescription="No hay llegadas ni salidas pendientes para la fecha actual."
              />
            </Panel>

            <Panel
              title="Próximos 7 días"
              description="Reservas confirmadas con check-in próximo."
              bodyClassName="p-0"
            >
              <DataTable
                columns={reservationColumns.slice(0, 5)}
                rows={dashboard?.upcomingNext7Days ?? []}
                rowKey={(r) => r.id}
                loading={loading}
                emptyTitle="Sin reservas próximas"
                emptyDescription="No hay reservas registradas para los próximos 7 días."
              />
            </Panel>
          </div>

          <Panel
            title="Huéspedes actuales"
            description="Listado filtrado de personas con estadía activa (check-in)."
          >
            <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-6">
              <Input
                placeholder="Buscar huésped / hab..."
                value={occSearch}
                onChange={(e) => {
                  setOccSearch(e.target.value);
                  setOccPage(1);
                }}
              />
              <Input
                placeholder="Nac. (ej. AR)"
                maxLength={2}
                value={occNat}
                onChange={(e) => {
                  setOccNat(e.target.value.toUpperCase());
                  setOccPage(1);
                }}
              />
              <Select
                aria-label="Filtrar por habitación"
                value={occRoomId}
                onChange={(e) => {
                  setOccRoomId(e.target.value);
                  setOccPage(1);
                }}
              >
                <option value="">Todas las hab.</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    Hab. {r.roomNumber}
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Filtrar por estado de pago"
                value={occPayStatus}
                onChange={(e) => {
                  setOccPayStatus(e.target.value);
                  setOccPage(1);
                }}
              >
                <option value="">Todo estado pago</option>
                {PAYMENT_STATUSES.map((ps) => (
                  <option key={ps} value={ps}>
                    {PAYMENT_STATUS_LABELS[ps]}
                  </option>
                ))}
              </Select>
              <Input
                type="date"
                aria-label="Desde fecha"
                value={occFrom}
                onChange={(e) => {
                  setOccFrom(e.target.value);
                  setOccPage(1);
                }}
              />
              <Input
                type="date"
                aria-label="Hasta fecha"
                value={occTo}
                onChange={(e) => {
                  setOccTo(e.target.value);
                  setOccPage(1);
                }}
              />
            </div>

            <DataTable
              columns={reservationColumns}
              rows={currentGuests?.items ?? []}
              rowKey={(r) => r.id}
              loading={loading}
              emptyTitle="Sin huéspedes alojados"
              emptyDescription="No hay check-ins activos que coincidan con los filtros."
              pagination={
                currentGuests
                  ? {
                      page: currentGuests.pagination.page,
                      totalPages: currentGuests.pagination.totalPages,
                      totalItems: currentGuests.pagination.totalItems,
                      onPageChange: setOccPage,
                    }
                  : undefined
              }
            />
          </Panel>
        </div>
      )}

      {tab === 'reservations' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <Input
              placeholder="Buscar código, huésped o hab..."
              value={resSearch}
              onChange={(e) => {
                setResSearch(e.target.value);
                setResPage(1);
              }}
            />
            <Select
              aria-label="Filtrar por estado de reserva"
              value={resStatus}
              onChange={(e) => {
                setResStatus(e.target.value);
                setResPage(1);
              }}
            >
              <option value="">Todos los estados</option>
              {RESERVATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {RESERVATION_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
            <Select
              aria-label="Filtrar reservas por estado de pago"
              value={resPayStatus}
              onChange={(e) => {
                setResPayStatus(e.target.value);
                setResPage(1);
              }}
            >
              <option value="">Todos los pagos</option>
              {PAYMENT_STATUSES.map((ps) => (
                <option key={ps} value={ps}>
                  {PAYMENT_STATUS_LABELS[ps]}
                </option>
              ))}
            </Select>
          </div>
          <DataTable
            columns={reservationColumns}
            rows={reservations?.items ?? []}
            rowKey={(r) => r.id}
            loading={loading}
            emptyTitle="Sin reservas"
            pagination={
              reservations
                ? {
                    page: reservations.pagination.page,
                    totalPages: reservations.pagination.totalPages,
                    totalItems: reservations.pagination.totalItems,
                    onPageChange: setResPage,
                  }
                : undefined
            }
          />
        </div>
      )}

      {tab === 'rooms' && (
        <DataTable
          columns={roomColumns}
          rows={rooms}
          rowKey={(r) => r.id}
          loading={loading}
          emptyTitle="Catálogo vacío"
          emptyDescription="Agregá habitaciones desde el botón + Habitación."
        />
      )}

      {tab === 'guests' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Input
              placeholder="Buscar por nombre, documento o email..."
              value={guestSearch}
              onChange={(e) => {
                setGuestSearch(e.target.value);
                setGuestPage(1);
              }}
            />
            <Input
              placeholder="Nacionalidad ISO-2 (ej. AR)"
              maxLength={2}
              value={guestNat}
              onChange={(e) => {
                setGuestNat(e.target.value.toUpperCase());
                setGuestPage(1);
              }}
            />
          </div>
          <DataTable
            columns={guestColumns}
            rows={guestsList?.items ?? []}
            rowKey={(r) => r.id}
            loading={loading}
            emptyTitle="Sin huéspedes registrados"
            pagination={
              guestsList
                ? {
                    page: guestsList.pagination.page,
                    totalPages: guestsList.pagination.totalPages,
                    totalItems: guestsList.pagination.totalItems,
                    onPageChange: setGuestPage,
                  }
                : undefined
            }
          />
        </div>
      )}

      <RoomFormModal
        open={showRoomModal}
        room={editingRoom}
        onClose={() => setShowRoomModal(false)}
        onSaved={(msg) => void refreshCurrentTab(msg)}
      />

      <GuestFormModal
        open={showGuestModal}
        guest={editingGuest}
        onClose={() => setShowGuestModal(false)}
        onSaved={(_guest, msg) => void refreshCurrentTab(msg)}
      />

      <AnonymizeGuestModal
        open={Boolean(anonymizingGuest)}
        guest={anonymizingGuest}
        onClose={() => setAnonymizingGuest(null)}
        onAnonymized={(msg) => void refreshCurrentTab(msg)}
      />

      <ReservationFormModal
        open={showReservationModal}
        rooms={rooms}
        todayDate={todayDate}
        currencyCode={currencyCode}
        canRecordPayments={canRecordPayments}
        onClose={() => setShowReservationModal(false)}
        onCreated={(msg) => void refreshCurrentTab(msg)}
      />

      <ReservationDetailModal
        reservationId={selectedReservationId}
        timezone={timezone}
        canRecordPayments={canRecordPayments}
        onClose={() => setSelectedReservationId(null)}
        onChanged={(msg) => void refreshCurrentTab(msg)}
      />
    </div>
  );
}
