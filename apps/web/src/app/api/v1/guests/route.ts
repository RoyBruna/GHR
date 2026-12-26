import { createGuestUseCase, listGuestsUseCase } from '@ghr/core';
import { createGuestSchema, listGuestsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const query = listGuestsQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const result = await listGuestsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(result, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, createGuestSchema);
  const guest = await createGuestUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json({ guest }, { status: 201 });
});
