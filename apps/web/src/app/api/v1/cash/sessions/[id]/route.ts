import { getCashSessionDetailUseCase } from '@ghr/core';
import { uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const sessionId = uuidSchema.parse(params.id);
    const cashSession = await getCashSessionDetailUseCase(getCoreDeps(), session, sessionId);
    return NextResponse.json({ session: cashSession }, { status: 200 });
  },
);
