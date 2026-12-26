import { createHousekeepingTaskUseCase } from '@ghr/core';
import { createHousekeepingTaskSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, createHousekeepingTaskSchema);
  const task = await createHousekeepingTaskUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json({ task }, { status: 201 });
});
