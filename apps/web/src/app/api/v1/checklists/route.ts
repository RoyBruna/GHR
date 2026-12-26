import { listChecklistTemplatesUseCase } from '@ghr/core';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const includeInactive = request.nextUrl.searchParams.get('includeInactive') === 'true';
  const templates = await listChecklistTemplatesUseCase(getCoreDeps(), session, includeInactive);
  return NextResponse.json({ templates }, { status: 200 });
});
