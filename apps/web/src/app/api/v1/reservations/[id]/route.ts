import { getReservationDetailUseCase, updateReservationUseCase } from '@ghr/core';
import { updateReservationSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    const reservation = await getReservationDetailUseCase(getCoreDeps(), session, id);
    return NextResponse.json({ reservation }, { status: 200 });
  },
);

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateReservationSchema);
    const reservation = await updateReservationUseCase(getCoreDeps(), session, id, input, meta);
    return NextResponse.json({ reservation }, { status: 200 });
  },
);
