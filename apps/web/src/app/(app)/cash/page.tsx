import { redirect } from 'next/navigation';
import { CashRegisterWorkspace } from '@/components/cash/cash-register-workspace';
import { requireServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function CashPage() {
  const { session, hotelSettings } = await requireServerSession();
  const canOperate =
    session.actor.role === 'OWNER' || session.actor.role === 'MANAGER' || session.actor.isFrontDesk;

  if (!canOperate) {
    redirect('/dashboard');
  }

  return (
    <CashRegisterWorkspace
      currencyCode={hotelSettings?.currencyCode ?? 'ARS'}
      timezone={hotelSettings?.timezone ?? 'America/Argentina/Buenos_Aires'}
    />
  );
}
