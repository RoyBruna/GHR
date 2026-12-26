import { cancelShiftRequestUseCase } from '@ghr/core';
import { cancelShiftRequestSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const requestId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, cancelShiftRequestSchema);
    const updated = await cancelShiftRequestUseCase(getCoreDeps(), session, requestId, input, meta);
    return NextResponse.json({ request: updated }, { status: 200 });
  },
);
