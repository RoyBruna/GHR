import { listWorkAreasUseCase } from '@ghr/core';
import { formatHotelDateTime } from '@ghr/shared';
import { Panel, StatusBadge } from '@ghr/ui';
import Link from 'next/link';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const { session, hotelSettings } = await requireServerSession();
  const areas = await listWorkAreasUseCase(getCoreDeps(), session, false);
  const areaById = new Map(areas.map((a) => [a.id, a.name]));
  const tz = hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires';
  const df = hotelSettings?.dateFormat ?? 'dd/MM/yyyy';

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-[20px] font-semibold tracking-tight text-[#111827]">Mi perfil</h1>
        <p className="text-[13px] text-[#4B5563]">
          Datos de tu cuenta, permisos efectivos y sesión activa.
        </p>
      </div>

      <Panel title="Información de cuenta">
        <dl className="grid grid-cols-1 gap-4 text-[13px] sm:grid-cols-2">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Nombre completo
            </dt>
            <dd className="mt-1 font-medium text-[#111827]">{session.fullName}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Correo electrónico
            </dt>
            <dd className="mt-1 font-mono text-[#111827]">{session.email}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Rol asignado
            </dt>
            <dd className="mt-1">
              <StatusBadge tone="info">{session.actor.role}</StatusBadge>
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Área principal
            </dt>
            <dd className="mt-1 text-[#111827]">
              {session.actor.primaryAreaId
                ? (areaById.get(session.actor.primaryAreaId) ?? 'Sin asignar')
                : 'Sin asignar'}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Expiración por inactividad
            </dt>
            <dd className="mt-1 font-mono tabular-nums text-[#374151]">
              {formatHotelDateTime(session.idleExpiresAt, tz, df)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#6B7280]">
              Expiración absoluta de sesión
            </dt>
            <dd className="mt-1 font-mono tabular-nums text-[#374151]">
              {formatHotelDateTime(session.absoluteExpiresAt, tz, df)}
            </dd>
          </div>
        </dl>
      </Panel>

      <footer className="flex items-center gap-3 border-t border-[#E9ECEF] pt-3 text-[12px] text-[#6B7280]">
        <Link href="/legal/terms" className="hover:text-[#111827] hover:underline">
          Términos de uso
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/legal/privacy" className="hover:text-[#111827] hover:underline">
          Privacidad
        </Link>
      </footer>
    </div>
  );
}
