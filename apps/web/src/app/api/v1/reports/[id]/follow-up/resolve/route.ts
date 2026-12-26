import { resolveReportFollowUpUseCase } from '@ghr/core';
import { resolveReportFollowUpSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const reportId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, resolveReportFollowUpSchema);
    const report = await resolveReportFollowUpUseCase(
      getCoreDeps(),
      session,
      reportId,
      input,
      meta,
    );
    return NextResponse.json({ report }, { status: 200 });
  },
);
