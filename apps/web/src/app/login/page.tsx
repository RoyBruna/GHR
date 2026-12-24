import Link from 'next/link';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth/login-form';
import { getOptionalServerSession } from '@/lib/http/server-auth';

export const dynamic = 'force-dynamic';

export default async function LoginPage() {
  const existing = await getOptionalServerSession();
  if (existing) {
    redirect('/dashboard');
  }

  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-[#F8F9FA] px-4 py-10">
      <div className="w-full max-w-[380px] rounded-[4px] border border-[#DEE2E6] bg-white p-6">
        <div className="mb-5 border-b border-[#E9ECEF] pb-4">
          <p className="font-mono text-[12px] font-bold tracking-wider text-[#1E3A5F]">GHR</p>
          <h1 className="mt-1 text-[18px] font-semibold text-[#111827]">
            Sistema de Gestión Hotelera
          </h1>
          <p className="mt-0.5 text-[12px] text-[#6B7280]">
            Ingresá con tus credenciales internas.
          </p>
        </div>
        <LoginForm />
      </div>
      <footer className="mt-4 flex items-center gap-3 text-[11px] text-[#6B7280]">
        <Link href="/legal/terms" className="hover:text-[#111827] hover:underline">
          Términos de uso
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/legal/privacy" className="hover:text-[#111827] hover:underline">
          Privacidad
        </Link>
      </footer>
    </main>
  );
}
