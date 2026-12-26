import { createWorkAreaUseCase, listWorkAreasUseCase } from '@ghr/core';
import { createWorkAreaSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const includeInactive = request.nextUrl.searchParams.get('includeInactive') === 'true';
  const areas = await listWorkAreasUseCase(getCoreDeps(), session, includeInactive);
  return NextResponse.json({ areas }, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, createWorkAreaSchema);
  const area = await createWorkAreaUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json({ area }, { status: 201 });
});
