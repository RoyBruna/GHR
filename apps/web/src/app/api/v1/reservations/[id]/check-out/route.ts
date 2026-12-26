import { checkOutReservationUseCase } from '@ghr/core';
import { transitionReservationSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, transitionReservationSchema);
    const idempotencyKey = request.headers.get('idempotency-key') ?? undefined;
    const reservation = await checkOutReservationUseCase(
      getCoreDeps(),
      session,
      id,
      input,
      meta,
      idempotencyKey,
    );
    return NextResponse.json({ reservation }, { status: 200 });
  },
);
