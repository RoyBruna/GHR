import { createCsrfToken, isSessionElevated, SESSION_POLICY } from '@ghr/core';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler } from '@/lib/http/api-handler';

export const GET = createApiHandler({ auth: 'required' }, ({ session, transport }) => {
  if (!session) {
    return Promise.resolve(NextResponse.json({ error: 'Unauthorized' }, { status: 401 }));
  }

  const elevated = isSessionElevated(session);
  const elevatedUntil =
    elevated && session.elevatedAt
      ? new Date(session.elevatedAt.getTime() + SESSION_POLICY.stepUpValidMs).toISOString()
      : null;

  return Promise.resolve(
    NextResponse.json(
      {
        user: {
          id: session.actor.userId,
          email: session.email,
          fullName: session.fullName,
          phone: session.phone,
          role: session.actor.role,
          status: session.actor.status,
          primaryAreaId: session.actor.primaryAreaId,
          managedAreaIds: session.actor.managedAreaIds,
          assignedAreaIds: session.actor.assignedAreaIds,
          isFrontDesk: session.actor.isFrontDesk,
        },
        session: {
          id: session.sessionId,
          clientType: session.clientType,
          isElevated: elevated,
          elevatedUntil,
          idleExpiresAt: session.idleExpiresAt.toISOString(),
          absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
        },
        ...(transport === 'COOKIE'
          ? { csrfToken: createCsrfToken(session.sessionId, getServerEnv().AUTH_CSRF_SECRET) }
          : {}),
      },
      { status: 200 },
    ),
  );
});
