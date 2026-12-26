import { createReservationUseCase, listReservationsUseCase } from '@ghr/core';
import { createReservationSchema, listReservationsQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler, parseJsonBody } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const query = listReservationsQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const result = await listReservationsUseCase(getCoreDeps(), session, query);
  return NextResponse.json(result, { status: 200 });
});

export const POST = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const input = await parseJsonBody(request, createReservationSchema);
  const idempotencyKey = request.headers.get('idempotency-key') ?? undefined;
  const reservation = await createReservationUseCase(
    getCoreDeps(),
    session,
    input,
    meta,
    idempotencyKey,
  );
  return NextResponse.json({ reservation }, { status: 201 });
});
