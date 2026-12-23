import { createCsrfToken, loginUseCase, SESSION_POLICY } from '@ghr/core';
import { loginSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { setSessionCookie } from '@/lib/http/cookies';
import { assertValidOrigin } from '@/lib/http/csrf';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'none' }, async ({ request, meta }) => {
  const input = await parseJsonBody(request, loginSchema);

  if (input.clientType === 'WEB') {
    assertValidOrigin(request);
  }

  const result = await loginUseCase(getCoreDeps(), input, meta);

  if (input.clientType === 'DESKTOP') {
    return NextResponse.json(
      {
        user: result.user,
        accessToken: result.sessionToken,
        refreshToken: result.refreshToken,
        session: {
          id: result.sessionId,
          clientType: 'DESKTOP',
          idleExpiresAt: result.idleExpiresAt.toISOString(),
          absoluteExpiresAt: result.absoluteExpiresAt.toISOString(),
        },
      },
      { status: 200 },
    );
  }

  const csrfToken = createCsrfToken(result.sessionId, getServerEnv().AUTH_CSRF_SECRET);
  const response = NextResponse.json(
    {
      user: result.user,
      csrfToken,
      session: {
        id: result.sessionId,
        clientType: 'WEB',
        isElevated: true,
        elevatedUntil: new Date(
          result.elevatedAt.getTime() + SESSION_POLICY.stepUpValidMs,
        ).toISOString(),
        idleExpiresAt: result.idleExpiresAt.toISOString(),
        absoluteExpiresAt: result.absoluteExpiresAt.toISOString(),
      },
    },
    { status: 200 },
  );

  setSessionCookie(response, result.sessionToken, result.absoluteExpiresAt);
  return response;
});
