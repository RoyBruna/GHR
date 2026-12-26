import { createShiftRequestUseCase, listShiftRequestsUseCase } from '@ghr/core';
import { createShiftRequestSchema, listShiftRequestsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const nonEmpty = (key: string): string | undefined => {
    const val = sp.get(key);
    return val && val.length > 0 ? val : undefined;
  };

  const query = listShiftRequestsQuerySchema.parse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    status: nonEmpty('status'),
    type: nonEmpty('type'),
    areaId: nonEmpty('areaId'),
    requesterId: nonEmpty('requesterId'),
    scope: nonEmpty('scope'),
  });

  const data = await listShiftRequestsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(data, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const input = await parseJsonBody(request, createShiftRequestSchema);
  const created = await createShiftRequestUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json({ request: created }, { status: 201 });
});
