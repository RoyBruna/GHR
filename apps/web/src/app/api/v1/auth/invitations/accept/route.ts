import { acceptInvitationUseCase } from '@ghr/core';
import { acceptInvitationSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler(
  { auth: 'none', enforceOriginOnPublicMutation: true },
  async ({ request, meta }) => {
    const input = await parseJsonBody(request, acceptInvitationSchema);
    const result = await acceptInvitationUseCase(getCoreDeps(), input, meta);
    return NextResponse.json({ activated: true, email: result.email }, { status: 200 });
  },
);
