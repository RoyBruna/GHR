import { getUserByIdUseCase, updateUserUseCase } from '@ghr/core';
import { updateUserSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = uuidSchema.parse(params.id);
    const user = await getUserByIdUseCase(getCoreDeps(), session, userId);
    return NextResponse.json({ user }, { status: 200 });
  },
);

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateUserSchema);
    const user = await updateUserUseCase(getCoreDeps(), session, userId, input, meta);
    return NextResponse.json({ user }, { status: 200 });
  },
);
