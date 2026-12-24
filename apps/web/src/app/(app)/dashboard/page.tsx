import { getOccupancyDashboardUseCase, listUsersUseCase, listWorkAreasUseCase } from '@ghr/core';
import { can } from '@ghr/shared';
import { KpiStrip, Panel, StatusBadge } from '@ghr/ui';
import Link from 'next/link';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const { session, hotelSettings } = await requireServerSession();
  const deps = getCoreDeps();
  const canOperateGuests = can(session.actor, 'guests:operate');

  const [areas, usersSummary, occupancy] = await Promise.all([
    listWorkAreasUseCase(deps, session, false),
    session.actor.role === 'OWNER'
      ? listUsersUseCase(deps, session, { page: 1, pageSize: 1 })
      : Promise.resolve(null),
    canOperateGuests ? getOccupancyDashboardUseCase(deps, session) : Promise.resolve(null),
  ]);

  const kpiItems = occupancy
    ? [
        {
          label: 'Ocupación actual',
          value: `${occupancy.occupancyPercent}%`,
          sublabel: `${occupancy.presentGuests} / ${occupancy.maxGuestCapacity} huéspedes presentes`,
        },
        {
          label: 'Habitaciones',
          value: `${occupancy.rooms.occupied} / ${occupancy.rooms.totalCatalogRooms}`,
          sublabel: `${occupancy.rooms.available} disponibles · ${occupancy.rooms.maintenance} mant.`,
        },
        {
          label: 'Movimientos hoy',
          value: `${occupancy.today.arrivalsPending} / ${occupancy.today.departuresPending}`,
          sublabel: 'Llegadas / salidas pendientes',
        },
        {
          label: session.actor.role === 'OWNER' ? 'Personal registrado' : 'Áreas activas',
          value:
            session.actor.role === 'OWNER'
              ? (usersSummary?.pagination.totalItems ?? 0)
              : areas.length,
          sublabel:
            session.actor.role === 'OWNER'
              ? `${areas.length} áreas operativas`
              : (hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires'),
        },
      ]
    : [
        {
          label: 'Capacidad máxima',
          value: hotelSettings?.maxGuestCapacity ?? '—',
          sublabel: `${hotelSettings?.totalRooms ?? 0} habitaciones configuradas`,
        },
        {
          label: 'Áreas activas',
          value: areas.length,
          sublabel: 'Sectores operativos del hotel',
        },
        {
          label: 'Rol operativo',
          value: session.actor.role,
          sublabel: session.actor.isFrontDesk ? 'Con acceso de mostrador' : 'Acceso estándar',
        },
        {
          label: 'Zona horaria',
          value: hotelSettings?.currencyCode ?? 'ARS',
          sublabel: hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires',
        },
      ];

  const roadmapStatus = [
    { module: 'Autenticación, RBAC, RLS, Usuarios y Configuración', phase: 'Fase 1', active: true },
    {
      module: 'Roster semanal/mensual, turnos nocturnos y conflictos',
      phase: 'Fase 2',
      active: true,
    },
    {
      module: 'Solicitudes de cambio de turno y fechas importantes',
      phase: 'Fase 3',
      active: true,
    },
    {
      module: 'Reportes de fin de turno, checklists y adjuntos R2',
      phase: 'Fase 4',
      active: true,
    },
    { module: 'Habitaciones, huéspedes, reservas y ocupación', phase: 'Fase 5', active: true },
    {
      module: 'Reportería operativa, exportaciones y visor de auditoría',
      phase: 'Fase 6',
      active: false,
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
            Bienvenido, {session.fullName}. Estado operativo del establecimiento.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/roster"
            className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
          >
            Abrir roster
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
          {canOperateGuests && (
            <Link
              href="/guests"
              className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
            >
              Huéspedes y ocupación
            </Link>
          )}
          {session.actor.role === 'OWNER' && (
            <>
              <Link
                href="/users"
                className="inline-flex h-8 items-center rounded-[4px] border border-[#CED4DA] bg-white px-3 text-[12px] font-medium text-[#111827] hover:bg-[#F1F3F5]"
              >
                Gestionar personal
              </Link>
              <Link
                href="/settings"
                className="inline-flex h-8 items-center rounded-[4px] bg-[#1E3A5F] px-3 text-[12px] font-medium text-white hover:bg-[#162C47]"
              >
                Configuración hotel
              </Link>
            </>
          )}
        </div>
      </div>

      <KpiStrip items={kpiItems} />

      <Panel
        title="Estado de módulos de la plataforma"
        description="Habilitación progresiva por fase aprobada."
        bodyClassName="p-0"
      >
        <table className="w-full border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-[#DEE2E6] bg-[#F8F9FA]">
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Módulo
              </th>
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Fase
              </th>
              <th className="px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#4B5563]">
                Estado
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E9ECEF]">
            {roadmapStatus.map((row) => (
              <tr key={row.phase} className="h-[38px]">
                <td className="px-4 py-2 font-medium text-[#111827]">{row.module}</td>
                <td className="px-4 py-2 font-mono text-[12px] text-[#4B5563]">{row.phase}</td>
                <td className="px-4 py-2">
                  <StatusBadge tone={row.active ? 'success' : 'neutral'}>
                    {row.active ? 'Operativo' : 'Planificado'}
                  </StatusBadge>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </div>
  );
}
