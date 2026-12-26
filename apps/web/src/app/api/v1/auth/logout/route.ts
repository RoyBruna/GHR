import { logoutSessionUseCase } from '@ghr/core';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { clearSessionCookie } from '@/lib/http/cookies';
import { getCoreDeps } from '@/lib/runtime';

export const POST = createApiHandler({ auth: 'required' }, async ({ session, meta, transport }) => {
  if (session) {
    await logoutSessionUseCase(getCoreDeps(), session, meta);
  }

  const response = NextResponse.json({ ok: true }, { status: 200 });
  if (transport === 'COOKIE') {
    clearSessionCookie(response);
  }
  return response;
});
