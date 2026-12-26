import { getCashWorkspaceUseCase, openCashSessionUseCase } from '@ghr/core';
import { listCashSessionsQuerySchema, openCashSessionSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const sp = request.nextUrl.searchParams;
  const query = listCashSessionsQuerySchema.parse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    status: sp.get('status') ?? undefined,
  });
  const workspace = await getCashWorkspaceUseCase(getCoreDeps(), session, query);
  return NextResponse.json(workspace, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, openCashSessionSchema);
  const idempotencyKey = request.headers.get('idempotency-key') ?? undefined;
  const cashSession = await openCashSessionUseCase(
    getCoreDeps(),
    session,
    input,
    meta,
    idempotencyKey,
  );
  return NextResponse.json({ session: cashSession }, { status: 201 });
});
