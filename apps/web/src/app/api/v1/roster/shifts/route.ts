import { createShiftUseCase, listShiftsUseCase } from '@ghr/core';
import { createShiftSchema, listShiftsQuerySchema } from '@ghr/shared';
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

  const query = listShiftsQuerySchema.parse({
    from: sp.get('from') ?? '',
    to: sp.get('to') ?? '',
    areaId: nonEmpty('areaId'),
    employeeId: nonEmpty('employeeId'),
    status: nonEmpty('status'),
    includeCarryover: nonEmpty('includeCarryover'),
  });

  const data = await listShiftsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(data, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const input = await parseJsonBody(request, createShiftSchema);
  const result = await createShiftUseCase(getCoreDeps(), session, input, meta);
  return NextResponse.json(result, { status: 201 });
});
