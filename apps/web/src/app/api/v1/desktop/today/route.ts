import { getReceptionTodayUseCase } from '@ghr/core';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const today = await getReceptionTodayUseCase(getCoreDeps(), session);
  return NextResponse.json({ today }, { status: 200 });
});
