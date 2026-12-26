import { getHotelSettingsUseCase, listWorkAreasUseCase } from '@ghr/core';
import { redirect } from 'next/navigation';
import { EmailNotificationsPanel } from '@/components/settings/email-notifications-panel';
import { SettingsManagement } from '@/components/settings/settings-management';
import { requireServerSession } from '@/lib/http/server-auth';
import { getCoreDeps } from '@/lib/runtime';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const { session } = await requireServerSession();
  if (session.actor.role !== 'OWNER') {
    redirect('/dashboard');
  }

  const deps = getCoreDeps();
  const [settings, areas] = await Promise.all([
    getHotelSettingsUseCase(deps, session),
    listWorkAreasUseCase(deps, session, true),
  ]);

  return (
    <div className="space-y-5">
      <SettingsManagement initialSettings={settings} initialAreas={areas} />
      <EmailNotificationsPanel timezone={settings.timezone} />
    </div>
  );
}
