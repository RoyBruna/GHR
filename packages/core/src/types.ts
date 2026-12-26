import type { GhrDatabase } from '@ghr/db';
import type { AuthActor, ClientType } from '@ghr/shared';
import { AppError, ERROR_CODES } from '@ghr/shared';
import type { EmailProvider } from './security/email';
import type { RateLimiter } from './security/rate-limiter';
import type { StorageProvider } from './security/storage';

export const SESSION_POLICY = {
  webIdleMs: 8 * 60 * 60 * 1000,
  webOwnerIdleMs: 2 * 60 * 60 * 1000,
  webAbsoluteMs: 24 * 60 * 60 * 1000,
  desktopAccessIdleMs: 30 * 60 * 1000,
  desktopAbsoluteMs: 12 * 60 * 60 * 1000,
  activityThrottleMs: 5 * 60 * 1000,
  stepUpValidMs: 15 * 60 * 1000,
  invitationTtlMs: 48 * 60 * 60 * 1000,
  passwordResetTtlMs: 60 * 60 * 1000,
} as const;

export interface RequestMeta {
  requestId: string;
  ipAddress: string | null;
  userAgent: string | null;
}

export interface AuthenticatedSession {
  sessionId: string;
  tokenFamilyId: string;
  clientType: ClientType;
  elevatedAt: Date | null;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
  actor: AuthActor;
  email: string;
  fullName: string;
  phone: string | null;
}

export interface CoreDeps {
  db: GhrDatabase;
  rateLimiter: RateLimiter;
  storage?: StorageProvider;
  email?: EmailProvider;
  appOrigin?: string;
  enforceAppRole?: boolean;
}

export function isSessionElevated(session: AuthenticatedSession, now = new Date()): boolean {
  if (!session.elevatedAt) {
    return false;
  }
  return now.getTime() - session.elevatedAt.getTime() <= SESSION_POLICY.stepUpValidMs;
}

export function assertStepUp(session: AuthenticatedSession, now = new Date()): void {
  if (!isSessionElevated(session, now)) {
    throw new AppError(
      ERROR_CODES.STEP_UP_REQUIRED,
      'Esta acción requiere confirmar nuevamente tu contraseña actual.',
    );
  }
}
