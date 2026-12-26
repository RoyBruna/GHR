import { HousekeepingWorkspace } from '@/components/housekeeping/housekeeping-workspace';
import { requireServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function HousekeepingPage() {
  const { session } = await requireServerSession();
  const canManage = session.actor.role === 'OWNER' || session.actor.role === 'MANAGER';

  return <HousekeepingWorkspace canManage={canManage} />;
}
