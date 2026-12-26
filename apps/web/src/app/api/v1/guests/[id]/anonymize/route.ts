import { anonymizeGuestUseCase } from '@ghr/core';
import { anonymizeGuestSchema, uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ request, session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const id = uuidSchema.parse(params.id);
    const input = await parseJsonBody(request, anonymizeGuestSchema);
    const guest = await anonymizeGuestUseCase(getCoreDeps(), session, id, input, meta);
    return NextResponse.json({ guest }, { status: 200 });
  },
);
