import { listWorkAreasUseCase } from '@ghr/core';
import { redirect } from 'next/navigation';
import { UsersManagement } from '@/components/users/users-management';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function UsersPage() {
  const { session } = await requireServerSession();
  if (session.actor.role !== 'OWNER') {
    redirect('/dashboard');
  }

  const areas = await listWorkAreasUseCase(getCoreDeps(), session, false);
  return <UsersManagement currentUserId={session.actor.userId} initialAreas={areas} />;
}
