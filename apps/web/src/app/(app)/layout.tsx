import type { ReactNode } from 'react';
import { AuthenticatedShell } from '@/components/layout/authenticated-shell';
import { requireServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function AuthenticatedAppLayout({ children }: { children: ReactNode }) {
  const { session, csrfToken, hotelSettings } = await requireServerSession();

  return (
    <AuthenticatedShell
      csrfToken={csrfToken}
      hotelName={hotelSettings?.name ?? 'GHR'}
      timezone={hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires'}
      userFullName={session.fullName}
      userRole={session.actor.role}
      isFrontDesk={session.actor.isFrontDesk}
    >
      {children}
    </AuthenticatedShell>
  );
}
