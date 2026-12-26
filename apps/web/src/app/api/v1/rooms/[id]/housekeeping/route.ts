import { updateRoomHousekeepingStatusUseCase } from '@ghr/core';
import { updateRoomHousekeepingSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const PATCH = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const roomId = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, updateRoomHousekeepingSchema);
    const room = await updateRoomHousekeepingStatusUseCase(
      getCoreDeps(),
      session,
      roomId,
      input,
      meta,
    );
    return NextResponse.json({ room }, { status: 200 });
  },
);
