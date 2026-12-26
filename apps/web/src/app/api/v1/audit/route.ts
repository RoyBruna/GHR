import { getAuditFilterOptionsUseCase, listAuditLogsUseCase } from '@ghr/core';
import { listAuditLogsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const deps = getCoreDeps();
  const query = listAuditLogsQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const [pageResult, filters] = await Promise.all([
    listAuditLogsUseCase(deps, session, query),
    getAuditFilterOptionsUseCase(deps, session),
  ]);
  return NextResponse.json({ ...pageResult, filters }, { status: 200 });
});
