import {
  type AuthenticatedSession,
  authenticateSessionUseCase,
  createCsrfToken,
  getHotelSettingsUseCase,
} from '@ghr/core';
import type { HotelSettingsDto } from '@ghr/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getServerEnv } from '../env';
import { getCoreDeps } from '../runtime';
import { getSessionCookieName } from './cookies';

export interface ServerSessionBundle {
  session: AuthenticatedSession;
  csrfToken: string;
  hotelSettings: HotelSettingsDto | null;
}

export async function getOptionalServerSession(): Promise<ServerSessionBundle | null> {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(getSessionCookieName())?.value;
  if (!rawToken) {
    return null;
  }

  const deps = getCoreDeps();
  const session = await authenticateSessionUseCase(deps, rawToken);
  if (!session) {
    return null;
  }

  const csrfToken = createCsrfToken(session.sessionId, getServerEnv().AUTH_CSRF_SECRET);
  let hotelSettings: HotelSettingsDto | null = null;
  try {
    hotelSettings = await getHotelSettingsUseCase(deps, session);
  } catch {
    hotelSettings = null;
  }

  return { session, csrfToken, hotelSettings };
}

export async function requireServerSession(): Promise<ServerSessionBundle> {
  const bundle = await getOptionalServerSession();
  if (!bundle) {
    redirect('/login');
  }
  return bundle;
}
