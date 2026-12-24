import { getEmployeeDashboardUseCase, getOwnerDashboardUseCase } from '@ghr/core';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const deps = getCoreDeps();
  const dashboard =
    session.actor.role === 'OWNER' || session.actor.role === 'MANAGER'
      ? await getOwnerDashboardUseCase(deps, session)
      : await getEmployeeDashboardUseCase(deps, session);
  return NextResponse.json({ dashboard }, { status: 200 });
});
