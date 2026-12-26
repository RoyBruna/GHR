import { createUserInvitationUseCase, listUsersUseCase } from '@ghr/core';
import { createUserSchema, listUsersQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const nonEmpty = (key: string): string | undefined => {
    const val = sp.get(key);
    return val && val.length > 0 ? val : undefined;
  };
  const query = listUsersQuerySchema.parse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    role: nonEmpty('role'),
    status: nonEmpty('status'),
    areaId: nonEmpty('areaId'),
    search: nonEmpty('search'),
  });

  const data = await listUsersUseCase(getCoreDeps(), session, query);
  return NextResponse.json(data, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const input = await parseJsonBody(request, createUserSchema);
  const result = await createUserInvitationUseCase(getCoreDeps(), session, input, meta);
  const origin = new URL(getServerEnv().APP_ORIGIN).origin;

  return NextResponse.json(
    {
      user: result.user,
      invitationUrl: `${origin}${result.invitationPath}`,
      expiresAt: result.expiresAt,
    },
    { status: 201 },
  );
});
