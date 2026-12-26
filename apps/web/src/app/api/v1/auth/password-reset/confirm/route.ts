import { confirmPasswordResetUseCase } from '@ghr/core';
import { confirmPasswordResetSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler(
  { auth: 'none', enforceOriginOnPublicMutation: true },
  async ({ request, meta }) => {
    const input = await parseJsonBody(request, confirmPasswordResetSchema);
    await confirmPasswordResetUseCase(getCoreDeps(), input, meta);
    return NextResponse.json({ ok: true }, { status: 200 });
  },
);
