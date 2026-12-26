import { getHotelSettingsUseCase, sendTestEmailUseCase } from '@ghr/core';
import { sendTestEmailSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, sendTestEmailSchema);
  const deps = getCoreDeps();
  const settings = await getHotelSettingsUseCase(deps, session);
  const delivery = await sendTestEmailUseCase(deps, session, input, settings.name, meta);
  return NextResponse.json({ delivery }, { status: 200 });
});
