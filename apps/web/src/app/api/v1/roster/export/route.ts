import { exportRosterCsvUseCase, exportRosterPdfUseCase } from '@ghr/core';
import { exportRosterQuerySchema } from '@ghr/shared';
import { NextResponse } from 'next/server';
import { createApiHandler } from '@/lib/http/api-handler';
import { getCoreDeps } from '@/lib/runtime';

export const GET = createApiHandler({ auth: 'required' }, async ({ request, session, meta }) => {
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const sp = request.nextUrl.searchParams;
  const nonEmpty = (key: string): string | undefined => {
    const val = sp.get(key);
    return val && val.length > 0 ? val : undefined;
  };

  const query = exportRosterQuerySchema.parse({
    format: sp.get('format') ?? 'csv',
    from: sp.get('from') ?? '',
    to: sp.get('to') ?? '',
    areaId: nonEmpty('areaId'),
    employeeId: nonEmpty('employeeId'),
  });

  if (query.format === 'csv') {
    const csv = await exportRosterCsvUseCase(getCoreDeps(), session, query, meta);
    return new NextResponse(csv.content, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${csv.filename}"`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const pdf = await exportRosterPdfUseCase(getCoreDeps(), session, query, meta);
  return new NextResponse(Buffer.from(pdf.bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${pdf.filename}"`,
      'X-Content-Type-Options': 'nosniff',
    },
  });
});
