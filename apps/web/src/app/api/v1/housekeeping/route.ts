import { getHousekeepingBoardUseCase } from '@ghr/core';
import { listHousekeepingQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = request.nextUrl.searchParams;
  const query = listHousekeepingQuerySchema.parse({
    date: sp.get('date') ?? undefined,
    status: sp.get('status') ?? undefined,
  });
  const board = await getHousekeepingBoardUseCase(getCoreDeps(), session, query);
  return NextResponse.json(board, { status: 200 });
});
