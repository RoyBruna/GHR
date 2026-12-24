import { createRoomUseCase, listRoomsUseCase } from '@ghr/core';
import { createRoomSchema, listRoomsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const query = listRoomsQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const items = await listRoomsUseCase(getCoreDeps(), session, query);
  return NextResponse.json({ items }, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, createRoomSchema);
  const room = await createRoomUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json({ room }, { status: 201 });
});
