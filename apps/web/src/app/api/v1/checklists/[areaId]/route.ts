import { upsertChecklistTemplateUseCase } from '@ghr/core';
import { upsertChecklistTemplateSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const PUT = createApiHandler<{ areaId: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const areaId = uuidSchema.parse(params.areaId);
    const input = await parseJsonBody(request, upsertChecklistTemplateSchema);
    const template = await upsertChecklistTemplateUseCase(
      getCoreDeps(),
      session,
      areaId,
      input,
      meta,
    );
    return NextResponse.json({ template }, { status: 200 });
  },
);
