import { generateOwnerResetLinkUseCase } from '@ghr/core';
import { uuidSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler<{ id: string }>(
  { auth: 'required' },
  async ({ session, meta }, params) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = uuidSchema.parse(params.id);
    const result = await generateOwnerResetLinkUseCase(getCoreDeps(), session, userId, meta);
    const origin = new URL(getServerEnv().APP_ORIGIN).origin;

    return NextResponse.json(
      {
        resetUrl: `${origin}${result.resetPath}`,
        expiresAt: result.expiresAt,
      },
      { status: 200 },
    );
  },
);
