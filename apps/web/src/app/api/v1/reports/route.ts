import { listShiftReportsUseCase, submitShiftReportUseCase } from '@ghr/core';
import { listShiftReportsQuerySchema, submitShiftReportSchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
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
  const query = listShiftReportsQuerySchema.parse({
    page: sp.get('page') ?? undefined,
    pageSize: sp.get('pageSize') ?? undefined,
    from: nonEmpty('from'),
    to: nonEmpty('to'),
    areaId: nonEmpty('areaId'),
    employeeId: nonEmpty('employeeId'),
    requiresFollowUp: nonEmpty('requiresFollowUp'),
    unresolvedOnly: nonEmpty('unresolvedOnly'),
  });
  const data = await listShiftReportsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(data, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, submitShiftReportSchema);
  const idempotencyKey = request.headers.get('idempotency-key');
  const report = await submitShiftReportUseCase(
    getCoreDeps(),
    session,
    input,
    meta,
    idempotencyKey,
  );
  return NextResponse.json({ report }, { status: 201 });
});
