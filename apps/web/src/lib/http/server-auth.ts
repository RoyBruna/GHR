import {
  type AuthenticatedSession,
  authenticateSessionUseCase,
  createCsrfToken,
  getHotelSettingsUseCase,
} from '@ghr/core';
import type { HotelSettingsDto } from '@ghr/shared';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { getServerEnv } from '../env';
import { getCoreDeps } from '../runtime';
import { getSessionCookieName } from './cookies';

export interface ServerSessionBundle {
  session: AuthenticatedSession;
  csrfToken: string;
  hotelSettings: HotelSettingsDto | null;
}

const HOTEL_SETTINGS_TTL_MS = 30_000;

interface CachedHotelSettings {
  value: HotelSettingsDto;
  expiresAt: number;
}

const globalForSettingsCache = globalThis as unknown as {
  __ghrHotelSettingsCache?: CachedHotelSettings | null;
};

export function invalidateHotelSettingsCache(): void {
  globalForSettingsCache.__ghrHotelSettingsCache = null;
}

async function getCachedHotelSettings(
  deps: ReturnType<typeof getCoreDeps>,
  session: AuthenticatedSession,
): Promise<HotelSettingsDto | null> {
  const cached = globalForSettingsCache.__ghrHotelSettingsCache;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const settings = await getHotelSettingsUseCase(deps, session);
    globalForSettingsCache.__ghrHotelSettingsCache = {
      value: settings,
      expiresAt: Date.now() + HOTEL_SETTINGS_TTL_MS,
    };
    return settings;
  } catch {
    return null;
  }
}

export const getOptionalServerSession = cache(async (): Promise<ServerSessionBundle | null> => {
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
  const hotelSettings = await getCachedHotelSettings(deps, session);

  return { session, csrfToken, hotelSettings };
});

export async function requireServerSession(): Promise<ServerSessionBundle> {
  const bundle = await getOptionalServerSession();
  if (!bundle) {
    redirect('/login');
  }
  return bundle;
}
