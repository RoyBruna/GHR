import { listWorkAreasUseCase } from '@ghr/core';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';
import { RequestsWorkspace } from '@/components/requests/requests-workspace';

export const dynamic = 'force-dynamic';

export default async function RequestsPage() {
  const { session, hotelSettings } = await requireServerSession();
  const areas = await listWorkAreasUseCase(getCoreDeps(), session, false);
  const timezone = hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires';

  return (
    <RequestsWorkspace
      currentUserId={session.actor.userId}
      userRole={session.actor.role}
      timezone={timezone}
      areas={areas}
    />
  );
}
