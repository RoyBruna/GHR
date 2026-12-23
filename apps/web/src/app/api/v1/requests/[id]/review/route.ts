import { reviewShiftRequestUseCase } from '@ghr/core';
import { reviewShiftRequestSchema, uuidSchema } from '@ghr/shared';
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
    const input = await parseJsonBody(request, reviewShiftRequestSchema);
    const idempotencyKey = request.headers.get('idempotency-key');

    const result = await reviewShiftRequestUseCase(
      getCoreDeps(),
      session,
      requestId,
      input,
      meta,
      idempotencyKey,
    );
    return NextResponse.json(result, { status: 200 });
  },
);
