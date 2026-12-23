import { changeUserStatusUseCase } from '@ghr/core';
import { changeUserStatusSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, changeUserStatusSchema);
    const user = await changeUserStatusUseCase(getCoreDeps(), session, userId, input, meta);
    return NextResponse.json({ user }, { status: 200 });
  },
);
