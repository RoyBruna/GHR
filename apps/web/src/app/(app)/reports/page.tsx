import { listWorkAreasUseCase } from '@ghr/core';
import { ReportsWorkspace } from '@/components/reports/reports-workspace';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function ReportsPage() {
  const { session, hotelSettings } = await requireServerSession();
  const areas = await listWorkAreasUseCase(getCoreDeps(), session, false);
  const timezone = hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires';

  return <ReportsWorkspace userRole={session.actor.role} timezone={timezone} areas={areas} />;
}
