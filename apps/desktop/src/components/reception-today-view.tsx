import type { AuthUserDto, ReceptionTodayDto, RoomStatus, ShiftStatus } from '@ghr/shared';
import { formatHotelDateTime } from '@ghr/shared';
import { Button, KpiStrip, Panel, StatusBadge, type StatusBadgeProps } from '@ghr/ui';
import { useEffect, useState } from 'react';

interface ReceptionTodayViewProps {
  user: AuthUserDto;
  deviceName: string;
  data: ReceptionTodayDto | null;
  loading: boolean;
  offline: boolean;
  error: string | null;
  updateAvailableVersion: string | null;
  updating: boolean;
  onRefresh: () => void;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
  onLock: () => void;
  onLogout: () => void;
  onCheckIn: (reservationId: string, expectedVersion: number) => Promise<void>;
  onCheckOut: (reservationId: string, expectedVersion: number) => Promise<void>;
  onToggleRoomMaintenance: (
    roomId: string,
    status: RoomStatus,
    expectedVersion: number,
  ) => Promise<void>;
}

const ROOM_STATUS_LABELS: Record<RoomStatus, string> = {
  AVAILABLE: 'Disponible',
  OCCUPIED: 'Ocupada',
  MAINTENANCE: 'Mantenimiento',
  RESERVED: 'Reservada',
};

const ROOM_STATUS_TONES: Record<RoomStatus, NonNullable<StatusBadgeProps['tone']>> = {
  AVAILABLE: 'success',
  OCCUPIED: 'info',
  MAINTENANCE: 'danger',
  RESERVED: 'warning',
};

const SHIFT_STATUS_LABELS: Record<ShiftStatus, string> = {
  SCHEDULED: 'Programado',
  CONFIRMED: 'Confirmado',
  COVERED: 'Cubierto',
  SWAP_PENDING: 'Cambio pend.',
  ABSENT: 'Ausente',
};

const ROLE_LABELS = {
  OWNER: 'Propietario',
  MANAGER: 'Jefe de Turno',
  EMPLOYEE: 'Recepción',
} as const;

export function ReceptionTodayView({
  user,
  deviceName,
  data,
  loading,
  offline,
  error,
  updateAvailableVersion,
  updating,
  onRefresh,
  onCheckUpdate,
  onInstallUpdate,
  onLock,
  onLogout,
  onCheckIn,
  onCheckOut,
  onToggleRoomMaintenance,
}: ReceptionTodayViewProps) {
  const [clock, setClock] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [roomFilter, setRoomFilter] = useState<'ALL' | RoomStatus>('ALL');

  const tz = data?.timezone ?? 'America/Argentina/Buenos_Aires';

  useEffect(() => {
    const updateClock = () => {
      try {
        setClock(
          new Intl.DateTimeFormat('es-AR', {
            timeZone: tz,
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
          }).format(new Date()),
        );
      } catch {
        setClock(new Date().toTimeString().slice(0, 8));
      }
    };
    updateClock();
    const timer = window.setInterval(updateClock, 1000);
    return () => window.clearInterval(timer);
  }, [tz]);

  async function runAction(id: string, fn: () => Promise<void>) {
    setBusyId(id);
    try {
      await fn();
    } finally {
      setBusyId(null);
    }
  }

  const filteredRooms = (data?.rooms ?? []).filter((r) =>
    roomFilter === 'ALL' ? true : r.status === roomFilter,
  );

  return (
    <div className="min-h-screen bg-[#F8F9FA]">
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between gap-3 border-b border-[#DEE2E6] bg-white px-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="truncate text-[14px] font-semibold tracking-tight text-[#1E3A5F]">
            {data?.hotelName ?? 'GHR'}
          </span>
          <span className="hidden rounded-[2px] border border-[#DEE2E6] bg-[#F8F9FA] px-1.5 py-0.5 font-mono text-[10px] text-[#4B5563] sm:inline">
            {deviceName}
          </span>
          <StatusBadge tone={offline ? 'danger' : 'success'}>
            {offline ? 'Sin conexión' : 'En línea'}
          </StatusBadge>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden font-mono text-[12px] tabular-nums text-[#374151] md:inline">
            {clock}
          </span>
          <span className="hidden h-4 w-[1px] bg-[#DEE2E6] md:inline" />
          <div className="hidden text-right lg:block">
            <p className="text-[12px] font-medium leading-tight text-[#111827]">{user.fullName}</p>
            <p className="text-[10px] leading-tight text-[#6B7280]">{ROLE_LABELS[user.role]}</p>
          </div>
          {updateAvailableVersion ? (
            <Button size="sm" onClick={onInstallUpdate} loading={updating}>
              Actualizar v{updateAvailableVersion}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={onCheckUpdate} disabled={updating}>
              Buscar update
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={onRefresh} disabled={loading}>
            Actualizar
          </Button>
          <Button size="sm" variant="secondary" onClick={onLock}>
            Bloquear (Ctrl+L)
          </Button>
          <Button size="sm" variant="ghost" onClick={onLogout}>
            Salir
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-[1440px] space-y-4 p-4">
        {offline && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-[12px] text-[#92400E]"
          >
            <span>
              Sin conexión con la API de GHR. Mostrando el último estado recibido — reintentando
              automáticamente.
            </span>
            <Button size="sm" variant="secondary" onClick={onRefresh}>
              Reintentar ahora
            </Button>
          </div>
        )}

        {error && !offline && (
          <div
            role="alert"
            className="rounded-[4px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-[12px] text-[#991B1B]"
          >
            {error}
          </div>
        )}

        {data && (
          <>
            <KpiStrip
              items={[
                {
                  label: 'Ocupación actual',
                  value: `${data.occupancy.occupancyPercent}%`,
                  sublabel: `${data.occupancy.presentGuests} / ${data.occupancy.maxGuestCapacity} huéspedes presentes`,
                },
                {
                  label: 'Habitaciones',
                  value: `${data.occupancy.roomsOccupied} / ${data.occupancy.totalCatalogRooms}`,
                  sublabel: `${data.occupancy.roomsAvailable} disp. · ${data.occupancy.roomsReserved} res. · ${data.occupancy.roomsMaintenance} mant.`,
                },
                {
                  label: 'Movimientos hoy',
                  value: `${data.occupancy.arrivalsPending} / ${data.occupancy.departuresPending}`,
                  sublabel: `${data.occupancy.checkInsCompleted} check-in · ${data.occupancy.checkOutsCompleted} check-out`,
                },
                {
                  label: 'Personal en turno',
                  value: data.staffOnDutyNow.length,
                  sublabel: data.nextHandoverShift
                    ? `Próx. relevo: ${data.nextHandoverShift.localStartTime} (${data.nextHandoverShift.employeeName})`
                    : 'Sin relevo pendiente hoy',
                },
              ]}
            />

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Panel
                title="Personal en turno y relevos de hoy"
                description={`Jornada ${data.date} (${data.timezone}).`}
                bodyClassName="p-0"
              >
                {data.todayShifts.length === 0 ? (
                  <p className="px-4 py-6 text-[13px] text-[#6B7280]">
                    Sin turnos registrados para la fecha actual.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E9ECEF]">
                    {data.todayShifts.map((shift) => (
                      <li
                        key={shift.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12px]"
                      >
                        <div>
                          <p className="font-medium text-[#111827]">
                            {shift.employeeName}{' '}
                            <span className="font-normal text-[#6B7280]">· {shift.areaName}</span>
                          </p>
                          <p className="font-mono text-[11px] tabular-nums text-[#4B5563]">
                            {shift.localStartTime}–{shift.localEndTime}
                            {shift.crossesMidnight ? ' (+1d)' : ''} ·{' '}
                            {SHIFT_STATUS_LABELS[shift.status]}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {shift.isCarryover && (
                            <StatusBadge tone="warning">Turno nocturno en curso</StatusBadge>
                          )}
                          {shift.isActiveNow && <StatusBadge tone="success">En turno</StatusBadge>}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel
                title="Movimientos de hoy (Check-in / Check-out rápido)"
                description="Llegadas pendientes y salidas esperadas."
                bodyClassName="p-0"
              >
                {data.todayMovements.length === 0 ? (
                  <p className="px-4 py-6 text-[13px] text-[#6B7280]">
                    Sin llegadas ni salidas pendientes para hoy.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E9ECEF]">
                    {data.todayMovements.map((res) => (
                      <li
                        key={res.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12px]"
                      >
                        <div>
                          <p className="font-medium text-[#111827]">
                            Hab. <span className="font-mono">{res.roomNumber}</span> ·{' '}
                            {res.guestFullName}
                          </p>
                          <p className="font-mono text-[11px] text-[#6B7280]">
                            {res.confirmationCode} · {res.guestsCount} pers. · {res.checkInDate} →{' '}
                            {res.checkOutDate}
                          </p>
                        </div>
                        <div>
                          {res.status === 'RESERVED' ? (
                            <Button
                              size="sm"
                              loading={busyId === res.id}
                              onClick={() =>
                                void runAction(res.id, () => onCheckIn(res.id, res.version))
                              }
                            >
                              Check-in
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              variant="secondary"
                              loading={busyId === res.id}
                              onClick={() =>
                                void runAction(res.id, () => onCheckOut(res.id, res.version))
                              }
                            >
                              Check-out
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Panel
                title="Estado rápido de habitaciones"
                description="Control operativo de disponibilidad."
                className="lg:col-span-2"
                actions={
                  <div className="flex flex-wrap gap-1">
                    {(['ALL', 'AVAILABLE', 'OCCUPIED', 'RESERVED', 'MAINTENANCE'] as const).map(
                      (status) => (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setRoomFilter(status)}
                          className={
                            roomFilter === status
                              ? 'rounded-[2px] border border-[#1E3A5F] bg-[#EBF1F6] px-2 py-0.5 text-[11px] font-medium text-[#1E3A5F]'
                              : 'rounded-[2px] border border-[#DEE2E6] bg-white px-2 py-0.5 text-[11px] text-[#4B5563] hover:bg-[#F8F9FA]'
                          }
                        >
                          {status === 'ALL' ? 'Todas' : ROOM_STATUS_LABELS[status]}
                        </button>
                      ),
                    )}
                  </div>
                }
                bodyClassName="p-0"
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-[12px]">
                    <thead>
                      <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA] text-[10px] font-semibold uppercase text-[#4B5563]">
                        <th className="px-3 py-2">Hab.</th>
                        <th className="px-3 py-2">Piso</th>
                        <th className="px-3 py-2">Cap.</th>
                        <th className="px-3 py-2">Estado</th>
                        <th className="px-3 py-2 text-right">Acción</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E9ECEF]">
                      {filteredRooms.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="px-3 py-6 text-center text-[#6B7280]">
                            Sin habitaciones para el filtro seleccionado.
                          </td>
                        </tr>
                      ) : (
                        filteredRooms.map((room) => (
                          <tr key={room.id} className="h-[36px] hover:bg-[#F8F9FA]">
                            <td className="px-3 py-1.5 font-mono font-semibold text-[#111827]">
                              {room.roomNumber}
                            </td>
                            <td className="px-3 py-1.5 text-[#4B5563]">{room.floorOrWing}</td>
                            <td className="px-3 py-1.5 font-mono tabular-nums text-[#4B5563]">
                              {room.maxCapacity}
                            </td>
                            <td className="px-3 py-1.5">
                              <StatusBadge tone={ROOM_STATUS_TONES[room.status]}>
                                {ROOM_STATUS_LABELS[room.status]}
                              </StatusBadge>
                            </td>
                            <td className="px-3 py-1.5 text-right">
                              {room.status === 'AVAILABLE' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={busyId === room.id}
                                  onClick={() =>
                                    void runAction(room.id, () =>
                                      onToggleRoomMaintenance(room.id, 'MAINTENANCE', room.version),
                                    )
                                  }
                                >
                                  A mant.
                                </Button>
                              )}
                              {room.status === 'MAINTENANCE' && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  loading={busyId === room.id}
                                  onClick={() =>
                                    void runAction(room.id, () =>
                                      onToggleRoomMaintenance(room.id, 'AVAILABLE', room.version),
                                    )
                                  }
                                >
                                  Habilitar
                                </Button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </Panel>

              <Panel
                title="Reportes con seguimiento"
                description="Novedades abiertas de fin de turno."
                bodyClassName="p-0"
              >
                {data.openFollowUps.length === 0 ? (
                  <p className="px-4 py-6 text-[12px] text-[#6B7280]">
                    Sin novedades abiertas pendientes de seguimiento.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E9ECEF]">
                    {data.openFollowUps.map((item) => (
                      <li key={item.id} className="px-4 py-2.5 text-[12px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[#111827]">{item.areaName}</span>
                          <span className="font-mono text-[10px] text-[#6B7280]">
                            {item.workDate}
                          </span>
                        </div>
                        <p className="mt-0.5 line-clamp-2 text-[#4B5563]">{item.summary}</p>
                        <p className="mt-1 font-mono text-[10px] text-[#6B7280]">
                          {item.employeeName} · {formatHotelDateTime(item.submittedAt, tz)}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
