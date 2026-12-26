import { getShiftHistoryUseCase } from '@ghr/core';
import { uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const shiftId = uuidSchema.parse(params.id);
    const history = await getShiftHistoryUseCase(getCoreDeps(), session, shiftId);
    return NextResponse.json({ history }, { status: 200 });
  },
);
