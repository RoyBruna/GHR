import { getEmployeeDashboardUseCase, getOwnerDashboardUseCase } from '@ghr/core';
import type { RequestType } from '@ghr/shared';
import { formatHotelDateTime, formatMoneyCents } from '@ghr/shared';
import { KpiStrip, Panel, StatusBadge } from '@ghr/ui';
import Link from 'next/link';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  SHIFT_SWAP: 'Intercambio de turno',
  SHIFT_COVER: 'Cobertura',
  LEAVE: 'Licencia',
  BIRTHDAY: 'Cumpleaños',
  AVAILABILITY: 'Disponibilidad',
  UNAVAILABILITY: 'No disponibilidad',
  PERSONAL_EVENT: 'Evento personal',
};

function formatCountdown(minutes: number): string {
  if (minutes < 60) return `en ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours < 24) return rem > 0 ? `en ${hours} h ${rem} min` : `en ${hours} h`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH > 0 ? `en ${days} d ${remH} h` : `en ${days} d`;
}

export default async function DashboardPage() {
  const { session } = await requireServerSession();
  const deps = getCoreDeps();
  const isOwnerOrManager = session.actor.role === 'OWNER' || session.actor.role === 'MANAGER';

  if (isOwnerOrManager) {
    const dashboard = await getOwnerDashboardUseCase(deps, session);
    const isOwner = dashboard.role === 'OWNER';

    const kpiItems = [
      {
        label: 'Ocupación actual',
        value: `${dashboard.occupancy.occupancyPercent}%`,
        sublabel: `${dashboard.occupancy.presentGuests} / ${dashboard.occupancy.maxGuestCapacity} huéspedes · ${dashboard.occupancy.roomsOccupied}/${dashboard.occupancy.totalCatalogRooms} hab.`,
      },
      {
        label: 'Movimientos hoy',
        value: `${dashboard.occupancy.arrivalsPending} / ${dashboard.occupancy.departuresPending}`,
        sublabel: 'Llegadas / salidas pendientes',
      },
      {
        label: 'Pendientes operativos',
        value: `${dashboard.operations.pendingRequestsCount} / ${dashboard.operations.openFollowUpReportsCount}`,
        sublabel: 'Solicitudes / reportes en seguimiento',
      },
      {
        label: isOwner ? 'Ingresos hoy' : 'Alertas roster',
        value:
          isOwner && dashboard.occupancy.todayRevenueTotalCents !== null
            ? formatMoneyCents(dashboard.occupancy.todayRevenueTotalCents, dashboard.currencyCode)
            : dashboard.operations.rosterConflictsCount,
        sublabel: isOwner
          ? `${dashboard.operations.rosterConflictsCount} alertas de roster · ${dashboard.operations.activeStaffCount ?? 0} usuarios`
          : 'Conflictos detectados esta semana',
      },
    ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
              Panel principal
            </h1>
            <p className="text-[13px] text-[#4B5563]">
              Bienvenido, {session.fullName}. Resumen ejecutivo al {dashboard.date}.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/guests"
              className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
            >
              Ocupación
            </Link>
            <Link
              href="/roster"
              className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
            >
              Roster
            </Link>
            <Link
              href="/requests"
              className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
            >
              Solicitudes
            </Link>
            <Link
              href="/reports"
              className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
            >
              Reportes
            </Link>
            {isOwner && (
              <>
                <Link
                  href="/audit"
                  className="inline-flex h-8 items-center rounded-[4px] bg-[#1E3A5F] px-3 text-[12px] font-medium text-white hover:bg-[#162C47]"
                >
                  Auditoría y exportaciones
                </Link>
                <Link
                  href="/users"
                  className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
                >
                  Personal
                </Link>
                <Link
                  href="/settings"
                  className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
                >
                  Configuración
                </Link>
              </>
            )}
          </div>
        </div>

        <KpiStrip items={kpiItems} />

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel
            title="Solicitudes pendientes"
            description={`Mostrando hasta 5 de ${dashboard.operations.pendingRequestsCount}.`}
            actions={
              <Link
                href="/requests"
                className="text-[12px] font-medium text-[#1E3A5F] hover:underline"
              >
                Ver todas
              </Link>
            }
            bodyClassName="p-0"
          >
            {dashboard.pendingRequests.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-[#6B7280]">
                Sin solicitudes pendientes de revisión.
              </p>
            ) : (
              <ul className="divide-y divide-[#E9ECEF]">
                {dashboard.pendingRequests.map((req) => (
                  <li
                    key={req.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-[#111827]">
                        {req.requesterName} · {REQUEST_TYPE_LABELS[req.type]}
                      </p>
                      <p className="text-[11px] text-[#6B7280]">
                        {req.areaName ?? 'General'} ·{' '}
                        {formatHotelDateTime(req.createdAt, dashboard.timezone)}
                      </p>
                    </div>
                    <StatusBadge tone="warning">Pendiente</StatusBadge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel
            title="Reportes con seguimiento abierto"
            description={`Mostrando hasta 5 de ${dashboard.operations.openFollowUpReportsCount}.`}
            actions={
              <Link
                href="/reports"
                className="text-[12px] font-medium text-[#1E3A5F] hover:underline"
              >
                Ver todos
              </Link>
            }
            bodyClassName="p-0"
          >
            {dashboard.openFollowUpReports.length === 0 ? (
              <p className="px-4 py-6 text-[13px] text-[#6B7280]">
                Sin incidencias pendientes de seguimiento.
              </p>
            ) : (
              <ul className="divide-y divide-[#E9ECEF]">
                {dashboard.openFollowUpReports.map((rep) => (
                  <li key={rep.id} className="px-4 py-2.5 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate font-medium text-[#111827]">
                        {rep.employeeName} · {rep.areaName}
                      </p>
                      <span className="font-mono text-[11px] text-[#6B7280]">{rep.workDate}</span>
                    </div>
                    <p className="mt-0.5 line-clamp-1 text-[12px] text-[#4B5563]">{rep.summary}</p>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <Panel
          title="Alertas de conflictos de roster (semana actual)"
          description={`Total detectado: ${dashboard.operations.rosterConflictsCount} alerta(s).`}
          actions={
            <Link href="/roster" className="text-[12px] font-medium text-[#1E3A5F] hover:underline">
              Abrir roster
            </Link>
          }
          bodyClassName="p-0"
        >
          {dashboard.rosterConflictAlerts.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-[#6B7280]">
              Sin conflictos ni advertencias laborales en los turnos de esta semana.
            </p>
          ) : (
            <ul className="divide-y divide-[#E9ECEF]">
              {dashboard.rosterConflictAlerts.map((alert, idx) => (
                <li
                  key={`${alert.shiftId}-${alert.conflict.code}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[13px]"
                >
                  <div>
                    <p className="font-medium text-[#111827]">
                      {alert.employeeName} · {alert.areaName}{' '}
                      <span className="font-mono text-[11px] text-[#6B7280]">
                        ({alert.workDate})
                      </span>
                    </p>
                    <p className="text-[12px] text-[#4B5563]">{alert.conflict.message}</p>
                  </div>
                  <StatusBadge tone={alert.conflict.severity === 'BLOCKING' ? 'danger' : 'warning'}>
                    {alert.conflict.severity === 'BLOCKING' ? 'Bloqueante' : 'Advertencia'}
                  </StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    );
  }

  const empDash = await getEmployeeDashboardUseCase(deps, session);

  const empKpis = [
    {
      label: 'Próximo turno',
      value: empDash.nextShift
        ? `${empDash.nextShift.localStartTime}–${empDash.nextShift.localEndTime}`
        : 'Sin turnos',
      sublabel: empDash.nextShift
        ? empDash.nextShift.isActiveNow
          ? `En curso · ${empDash.nextShift.areaName}`
          : `${empDash.nextShift.workDate} (${formatCountdown(empDash.nextShift.startsInMinutes)})`
        : 'Sin asignaciones próximas',
    },
    {
      label: 'Solicitudes pendientes',
      value: empDash.pendingRequestsCount,
      sublabel: 'Aguardando respuesta',
    },
    {
      label: 'Reportes pendientes',
      value: empDash.pendingReportsCount,
      sublabel: 'Turnos últimos 7 días sin cierre',
    },
    {
      label: 'Fechas próximas',
      value: empDash.upcomingDates.length,
      sublabel: 'Próximos 30 días aprobados',
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">
            Panel principal
          </h1>
          <p className="text-[13px] text-[#4B5563]">
            Bienvenido, {session.fullName}. Tu resumen operativo al {empDash.date}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/roster"
            className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
          >
            Mi roster
          </Link>
          <Link
            href="/requests"
            className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
          >
            Mis solicitudes
          </Link>
          <Link
            href="/reports"
            className="inline-flex h-8 items-center rounded-[4px] bg-[#1E3A5F] px-3 text-[12px] font-medium text-white hover:bg-[#162C47]"
          >
            Enviar reporte de turno
          </Link>
        </div>
      </div>

      <KpiStrip items={empKpis} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel
          title="Recordatorio de reportes de fin de turno"
          description="Turnos recientes que aún no tienen cierre enviado."
          actions={
            <Link
              href="/reports"
              className="text-[12px] font-medium text-[#1E3A5F] hover:underline"
            >
              Ir a reportes
            </Link>
          }
          bodyClassName="p-0"
        >
          {empDash.pendingReports.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-[#6B7280]">
              Estás al día con tus reportes de fin de turno.
            </p>
          ) : (
            <ul className="divide-y divide-[#E9ECEF]">
              {empDash.pendingReports.map((shift) => (
                <li
                  key={shift.shiftId}
                  className="flex items-center justify-between px-4 py-2.5 text-[13px]"
                >
                  <div>
                    <p className="font-mono text-[12px] font-medium text-[#111827]">
                      {shift.workDate} · {shift.localStartTime}–{shift.localEndTime}
                    </p>
                    <p className="text-[11px] text-[#6B7280]">{shift.areaName}</p>
                  </div>
                  <StatusBadge tone="warning">Pendiente</StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Mis solicitudes pendientes"
          description="Cambios de turno o licencias en revisión."
          actions={
            <Link
              href="/requests"
              className="text-[12px] font-medium text-[#1E3A5F] hover:underline"
            >
              Ver todas
            </Link>
          }
          bodyClassName="p-0"
        >
          {empDash.pendingRequests.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-[#6B7280]">
              No tenés solicitudes pendientes en este momento.
            </p>
          ) : (
            <ul className="divide-y divide-[#E9ECEF]">
              {empDash.pendingRequests.map((req) => (
                <li
                  key={req.id}
                  className="flex items-center justify-between px-4 py-2.5 text-[13px]"
                >
                  <div>
                    <p className="font-medium text-[#111827]">{REQUEST_TYPE_LABELS[req.type]}</p>
                    <p className="font-mono text-[11px] text-[#6B7280]">
                      {req.startDate ?? formatHotelDateTime(req.createdAt, empDash.timezone)}
                    </p>
                  </div>
                  <StatusBadge tone="warning">Pendiente</StatusBadge>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel
        title="Fechas importantes próximas (30 días)"
        description="Licencias, cumpleaños y disponibilidades aprobadas."
        bodyClassName="p-0"
      >
        {empDash.upcomingDates.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-[#6B7280]">
            Sin fechas importantes registradas para los próximos 30 días.
          </p>
        ) : (
          <ul className="divide-y divide-[#E9ECEF]">
            {empDash.upcomingDates.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[13px]"
              >
                <div>
                  <p className="font-medium text-[#111827]">{REQUEST_TYPE_LABELS[d.type]}</p>
                  <p className="text-[12px] text-[#4B5563]">{d.reason}</p>
                </div>
                <span className="font-mono text-[12px] tabular-nums text-[#4B5563]">
                  {d.startDate === d.endDate ? d.startDate : `${d.startDate} → ${d.endDate}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
