import { deleteShiftUseCase, getShiftByIdUseCase, updateShiftUseCase } from '@ghr/core';
import { deleteShiftSchema, updateShiftSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const shiftId = uuidSchema.parse(params.id);
    const shift = await getShiftByIdUseCase(getCoreDeps(), session, shiftId);
    return NextResponse.json({ shift }, { status: 200 });
  },
);

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const shiftId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateShiftSchema);
    const result = await updateShiftUseCase(getCoreDeps(), session, shiftId, input, meta);
    return NextResponse.json(result, { status: 200 });
  },
);

export const DELETE = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const shiftId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, deleteShiftSchema);
    await deleteShiftUseCase(getCoreDeps(), session, shiftId, input, meta);
    return NextResponse.json({ deleted: true }, { status: 200 });
  },
);
