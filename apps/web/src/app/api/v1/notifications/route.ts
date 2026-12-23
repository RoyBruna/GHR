import { listNotificationsUseCase } from '@ghr/core';
import { listNotificationsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const query = listNotificationsQuerySchema.parse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    unreadOnly: sp.get('unreadOnly') ?? undefined,
  });

  const data = await listNotificationsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(data, { status: 200 });
});
