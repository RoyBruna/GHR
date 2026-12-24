import {
  exportHistoricalOccupancyCsvUseCase,
  exportHistoricalOccupancyPdfUseCase,
  getHistoricalOccupancyReportUseCase,
} from '@ghr/core';
import { occupancyReportQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const query = occupancyReportQuerySchema.parse(
    Object.fromEntries(request.nextUrl.searchParams.entries()),
  );
  const deps = getCoreDeps();

  if (query.format === 'csv') {
    const csv = await exportHistoricalOccupancyCsvUseCase(
      deps,
      session,
      query.from,
      query.to,
      meta,
    );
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
    const pdf = await exportHistoricalOccupancyPdfUseCase(
      deps,
      session,
      query.from,
      query.to,
      meta,
    );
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

  const report = await getHistoricalOccupancyReportUseCase(deps, session, query.from, query.to);
  return NextResponse.json({ report }, { status: 200 });
});
