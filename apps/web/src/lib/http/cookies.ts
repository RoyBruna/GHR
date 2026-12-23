import type { NextRequest, NextResponse } from 'next/server';
import { isHttpsOrigin } from '../env';

export function getSessionCookieName(): string {
  return isHttpsOrigin() ? '__Host-ghr_session' : 'ghr_session';
}

export function readSessionTokenFromRequest(request: NextRequest): {
  token: string | null;
  transport: 'COOKIE' | 'BEARER' | null;
} {
  const authHeader = request.headers.get('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer.length > 0) {
      return { token: bearer, transport: 'BEARER' };
    }
  }

  const cookieToken = request.cookies.get(getSessionCookieName())?.value ?? null;
  if (cookieToken) {
    return { token: cookieToken, transport: 'COOKIE' };
  }

  return { token: null, transport: null };
}

export function setSessionCookie(
  response: NextResponse,
  sessionToken: string,
  absoluteExpiresAt: Date,
): void {
  const secure = isHttpsOrigin();
  response.cookies.set(getSessionCookieName(), sessionToken, {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    expires: absoluteExpiresAt,
  });
}

export function clearSessionCookie(response: NextResponse): void {
  const secure = isHttpsOrigin();
  response.cookies.set(getSessionCookieName(), '', {
    httpOnly: true,
    secure,
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
}
