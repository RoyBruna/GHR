import { createCsrfToken, elevateSessionUseCase, SESSION_POLICY } from '@ghr/core';
import { stepUpSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { setSessionCookie } from '@/lib/http/cookies';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler(
  { auth: 'required' },
  async ({ request, session, meta, transport }) => {
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const input = await parseJsonBody(request, stepUpSchema);
    const rotated = await elevateSessionUseCase(getCoreDeps(), session, input.password, meta);
    const elevatedUntil = rotated.elevatedAt
      ? new Date(rotated.elevatedAt.getTime() + SESSION_POLICY.stepUpValidMs).toISOString()
      : null;

    if (transport === 'BEARER') {
      return NextResponse.json(
        {
          accessToken: rotated.sessionToken,
          refreshToken: rotated.refreshToken,
          elevatedUntil,
        },
        { status: 200 },
      );
    }

    const csrfToken = createCsrfToken(rotated.sessionId, getServerEnv().AUTH_CSRF_SECRET);
    const response = NextResponse.json(
      {
        csrfToken,
        elevatedUntil,
      },
      { status: 200 },
    );

    setSessionCookie(response, rotated.sessionToken, rotated.absoluteExpiresAt);
    return response;
  },
);
