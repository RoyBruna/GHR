import { getHotelSettingsUseCase, updateHotelSettingsUseCase } from '@ghr/core';
import { updateHotelSettingsSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { invalidateHotelSettingsCache } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const settings = await getHotelSettingsUseCase(getCoreDeps(), session);
  return NextResponse.json({ settings }, { status: 200 });
});

export const PATCH = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, updateHotelSettingsSchema);
  const settings = await updateHotelSettingsUseCase(getCoreDeps(), session, input, meta);
  invalidateHotelSettingsCache();
  return NextResponse.json({ settings }, { status: 200 });
});
