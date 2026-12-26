import { listRosterEmployeesUseCase, listWorkAreasUseCase } from '@ghr/core';
import { getTodayDateOnlyInTimeZone } from '@ghr/shared';
import { RosterWorkspace } from '@/components/roster/roster-workspace';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function RosterPage() {
  const { session, hotelSettings } = await requireServerSession();
  const deps = getCoreDeps();

  const [areas, employees] = await Promise.all([
    listWorkAreasUseCase(deps, session, false),
    listRosterEmployeesUseCase(deps, session),
  ]);

  const timezone = hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires';
  const todayDate = getTodayDateOnlyInTimeZone(timezone);

  return (
    <RosterWorkspace
      currentUserId={session.actor.userId}
      userRole={session.actor.role}
      timezone={timezone}
      todayDate={todayDate}
      allowEmployeeAreaRosterView={hotelSettings?.allowEmployeeAreaRosterView ?? false}
      areas={areas}
      employees={employees}
    />
  );
}
