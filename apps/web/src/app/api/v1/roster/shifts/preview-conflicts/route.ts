import { previewShiftConflictsUseCase } from '@ghr/core';
import { previewShiftConflictsSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const input = await parseJsonBody(request, previewShiftConflictsSchema);
  const result = await previewShiftConflictsUseCase(getCoreDeps(), session, input);
  return NextResponse.json(result, { status: 200 });
});
