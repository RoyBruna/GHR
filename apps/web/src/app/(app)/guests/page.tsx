import { can } from '@ghr/shared';
import { redirect } from 'next/navigation';
import { GuestsOccupancyWorkspace } from '@/components/guests/guests-occupancy-workspace';
import { requireServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function GuestsPage() {
  const { session, hotelSettings } = await requireServerSession();
  if (!can(session.actor, 'guests:operate')) {
    redirect('/dashboard');
  }

  return (
    <GuestsOccupancyWorkspace
      userRole={session.actor.role}
      canRecordPayments={can(session.actor, 'payments:record')}
      canManageRooms={can(session.actor, 'rooms:manage')}
      canAnonymizeGuests={can(session.actor, 'guests:anonymize')}
      canViewRevenue={can(session.actor, 'finance:read')}
      currencyCode={hotelSettings?.currencyCode ?? 'ARS'}
      timezone={hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires'}
    />
  );
}
