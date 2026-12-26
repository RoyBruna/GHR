import { recordCashMovementUseCase } from '@ghr/core';
import { recordCashMovementSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const sessionId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, recordCashMovementSchema);
    const idempotencyKey = request.headers.get('idempotency-key') ?? undefined;
    const cashSession = await recordCashMovementUseCase(
      getCoreDeps(),
      session,
      sessionId,
      input,
      meta,
      idempotencyKey,
    );
    return NextResponse.json({ session: cashSession }, { status: 201 });
  },
);
