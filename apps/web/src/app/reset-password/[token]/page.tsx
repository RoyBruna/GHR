import { PasswordSetupForm } from '@/components/auth/password-setup-form';

export default async function ConfirmPasswordResetPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F8F9FA] px-4 py-10">
      <div className="w-full max-w-[420px] rounded-[4px] border border-[#DEE2E6] bg-white p-6">
        <div className="mb-5 border-b border-[#E9ECEF] pb-4">
          <p className="font-mono text-[12px] font-bold tracking-wider text-[#1E3A5F]">GHR</p>
          <h1 className="mt-1 text-[18px] font-semibold text-[#111827]">
            Definir nueva contraseña
          </h1>
          <p className="mt-0.5 text-[12px] text-[#6B7280]">
            Al guardar, todas las sesiones activas se cerrarán automáticamente.
          </p>
        </div>
        <PasswordSetupForm token={token} mode="reset" />
      </div>
    </main>
  );
}
