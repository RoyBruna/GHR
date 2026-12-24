import { listWorkAreasUseCase } from '@ghr/core';
import { redirect } from 'next/navigation';
import { AuditReportingWorkspace } from '@/components/audit/audit-reporting-workspace';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function AuditPage() {
  const { session, hotelSettings } = await requireServerSession();
  if (session.actor.role !== 'OWNER') {
    redirect('/dashboard');
  }

  const areas = await listWorkAreasUseCase(getCoreDeps(), session, false);

  return (
    <AuditReportingWorkspace
      timezone={hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires'}
      currencyCode={hotelSettings?.currencyCode ?? 'ARS'}
      areas={areas}
    />
  );
}
