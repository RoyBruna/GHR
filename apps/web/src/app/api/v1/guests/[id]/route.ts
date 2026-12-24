import { deleteGuestUseCase, getGuestUseCase, updateGuestUseCase } from '@ghr/core';
import { updateGuestSchema, uuidSchema } from '@ghr/shared';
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
    const guest = await getGuestUseCase(getCoreDeps(), session, id);
    return NextResponse.json({ guest }, { status: 200 });
  },
);

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateGuestSchema);
    const guest = await updateGuestUseCase(getCoreDeps(), session, id, input, meta);
    return NextResponse.json({ guest }, { status: 200 });
  },
);

export const DELETE = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    await deleteGuestUseCase(getCoreDeps(), session, id, meta);
    return NextResponse.json({ deleted: true }, { status: 200 });
  },
);
