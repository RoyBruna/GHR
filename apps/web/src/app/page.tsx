import { redirect } from 'next/navigation';
import { getOptionalServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const bundle = await getOptionalServerSession();
  redirect(bundle ? '/dashboard' : '/login');
}
