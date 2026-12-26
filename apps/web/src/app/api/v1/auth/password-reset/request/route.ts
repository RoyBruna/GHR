import { requestPasswordResetUseCase } from '@ghr/core';
import { requestPasswordResetSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler(
  { auth: 'none', enforceOriginOnPublicMutation: true },
  async ({ request, meta }) => {
    const input = await parseJsonBody(request, requestPasswordResetSchema);
    const result = await requestPasswordResetUseCase(getCoreDeps(), input, meta);
    return NextResponse.json({ message: result.message }, { status: 200 });
  },
);
