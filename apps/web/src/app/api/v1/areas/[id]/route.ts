import { updateWorkAreaUseCase } from '@ghr/core';
import { updateWorkAreaSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const areaId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateWorkAreaSchema);
    const area = await updateWorkAreaUseCase(getCoreDeps(), session, areaId, input, meta);
    return NextResponse.json({ area }, { status: 200 });
  },
);
