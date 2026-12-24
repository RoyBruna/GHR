import {
  exportWorkedHoursCsvUseCase,
  exportWorkedHoursPdfUseCase,
  getWorkedHoursReportUseCase,
} from '@ghr/core';
import { workedHoursReportQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const query = workedHoursReportQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const deps = getCoreDeps();
  const filter = {
    from: query.from,
    to: query.to,
    areaId: query.areaId,
    employeeId: query.employeeId,
  };

  if (query.format === 'csv') {
    const csv = await exportWorkedHoursCsvUseCase(deps, session, filter, meta);
    return new NextResponse(csv.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${csv.filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  if (query.format === 'pdf') {
    const pdf = await exportWorkedHoursPdfUseCase(deps, session, filter, meta);
    return new NextResponse(Buffer.from(pdf.bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${pdf.filename}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store',
      },
    });
  }

  const report = await getWorkedHoursReportUseCase(deps, session, filter);
  return NextResponse.json({ report }, { status: 200 });
});
