import { updateHousekeepingTaskUseCase } from '@ghr/core';
import { updateHousekeepingTaskSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const taskId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateHousekeepingTaskSchema);
    const task = await updateHousekeepingTaskUseCase(getCoreDeps(), session, taskId, input, meta);
    return NextResponse.json({ task }, { status: 200 });
  },
);
