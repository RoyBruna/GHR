import { refreshDesktopSessionUseCase } from '@ghr/core';
import { refreshTokenSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'none' }, async ({ request, meta }) => {
  const input = await parseJsonBody(request, refreshTokenSchema);
  const rotated = await refreshDesktopSessionUseCase(getCoreDeps(), input.refreshToken, meta);

  return NextResponse.json(
    {
      accessToken: rotated.sessionToken,
      refreshToken: rotated.refreshToken,
      session: {
        id: rotated.sessionId,
        idleExpiresAt: rotated.idleExpiresAt.toISOString(),
        absoluteExpiresAt: rotated.absoluteExpiresAt.toISOString(),
      },
    },
    { status: 200 },
  );
});
